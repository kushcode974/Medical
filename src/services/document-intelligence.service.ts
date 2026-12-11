import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { mapDatabaseError } from "@/lib/db/errors";
import { getDocumentIntelligenceConfig } from "@/lib/document-intelligence/config";
import {
  confirmSandboxCandidate,
  createSandboxJob,
  dismissSandboxCandidate,
  listSandboxCandidates,
  listSandboxJobs,
  saveSandboxCandidatesIdempotent,
  updateSandboxJob,
} from "@/lib/document-intelligence/local-sandbox.store";
import {
  resolveDocumentIntelligenceProviders,
  type DocumentIntelligenceProviderBundle,
} from "@/lib/document-intelligence/provider-registry";
import {
  getOcrPersistenceConfig,
  resolveScopedOcrWorkerGateway,
  type ScopedOcrWorkerGateway,
} from "@/lib/document-intelligence/worker-client";
import type { DocumentIntelligenceSafeStatus } from "@/lib/document-intelligence/types";
import {
  MAX_DOCUMENT_FILE_SIZE_BYTES,
  MEDICAL_DOCUMENT_BUCKET,
  SUPPORTED_DOCUMENT_MIME_TYPES,
} from "@/lib/validations/documents";
import { validateExtractionBatchResponse } from "@/lib/validations/document-intelligence";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import { getPatientProfileByUserId } from "@/services/patient-profile.service";
import type {
  Database,
  DocumentCategory,
  DocumentExtractionCandidateRow,
  DocumentMimeType,
  DocumentProcessingJobRow,
  ExtractionReviewStatus,
  ExtractionTargetTable,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

const uuidSchema = z.string().uuid("Invalid identifier format.");

export type DocumentIntelligenceErrorCode =
  | "authentication_failure"
  | "patient_profile_not_found"
  | "ownership_failure"
  | "invalid_request"
  | "invalid_file"
  | "file_too_large"
  | "unsupported_file_format"
  | "schema_not_migrated"
  | "worker_credentials_missing"
  | "worker_permission_denied"
  | "retry_backoff_active"
  | "retry_limit_exceeded"
  | "processing_timeout"
  | "processing_failure"
  | "confirmation_rejected";

export interface DocumentIntelligenceError {
  code: DocumentIntelligenceErrorCode;
  message: string;
}

export type DocumentIntelligenceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DocumentIntelligenceError };

export type DocumentIntelligenceStorageMode =
  | "migration_0012"
  | "local_sandbox_migration_0012_pending";

export interface DocumentIntelligenceOverviewData {
  storageMode: DocumentIntelligenceStorageMode;
  providerStatus: DocumentIntelligenceSafeStatus;
  jobs: DocumentProcessingJobRow[];
  candidates: DocumentExtractionCandidateRow[];
}

export interface ProcessDocumentOutcome {
  storageMode: DocumentIntelligenceStorageMode;
  job: DocumentProcessingJobRow;
  candidates: DocumentExtractionCandidateRow[];
  classifiedCategory: DocumentCategory | null;
  classificationConfidence: number | null;
  providerStatus: DocumentIntelligenceSafeStatus;
  warnings: string[];
}

export interface ConfirmCandidateOutcome {
  storageMode: DocumentIntelligenceStorageMode;
  candidateId: string;
  reviewStatus: ExtractionReviewStatus;
  targetTable: ExtractionTargetTable;
  targetRecordId: string;
  persistedToClinicalTable: boolean;
  notice: string;
}

export interface DismissCandidateOutcome {
  storageMode: DocumentIntelligenceStorageMode;
  candidateId: string;
  reviewStatus: "rejected" | "duplicate_skipped";
}

function isMissingMigration0012Error(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const pgErr = err as { code?: string; message?: string };
  return (
    pgErr.code === "42P01" ||
    pgErr.code === "PGRST205" ||
    pgErr.code === "PGRST202" ||
    Boolean(
      pgErr.message?.includes("document_processing_jobs") &&
        pgErr.message?.includes("does not exist")
    ) ||
    Boolean(
      pgErr.message?.includes("confirm_document_extraction_candidate") &&
        pgErr.message?.includes("Could not find")
    )
  );
}

function isPrivilegedWriteBlockedError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const pgErr = err as { code?: string; message?: string };
  return (
    pgErr.code === "42501" ||
    Boolean(pgErr.message?.toLowerCase().includes("permission denied"))
  );
}

function computeSha256Hex(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function buildJobIdempotencyKey(input: {
  documentId: string;
  documentVersionId?: string | null;
  pipelineVersion: string;
}): string {
  return `doc:${input.documentId}:ver:${input.documentVersionId ?? "initial"}:pipe:${input.pipelineVersion}`;
}

function sanitizeWorkerErrorMessage(err: unknown): {
  errorCode: string;
  errorMessage: string;
} {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return {
        errorCode: "processing_timeout",
        errorMessage: "Document processing timed out. You can retry safely.",
      };
    }
    const scrubbed = err.message
      .replace(/[\r\n]+/g, " ")
      .replace(
        /(secret|token|password|passwd|api[_-]?key|client_secret|private_key|authorization|bearer)\s*[:=]?\s*\S+/gi,
        "[redacted]"
      )
      .replace(/https?:\/\/[^\s]+/gi, "[external-endpoint]")
      .trim();
    return {
      errorCode: "processing_failure",
      errorMessage:
        scrubbed.slice(0, 280) || "Unable to extract text from this document.",
    };
  }
  return {
    errorCode: "processing_failure",
    errorMessage: "Unexpected processing error. Please retry or enter manually.",
  };
}

/**
 * Exponential backoff window between failed retry attempts (0s, 5s, 20s).
 */
export function calculateRetryBackoffMs(attemptCount: number): number {
  if (attemptCount <= 0) return 0;
  return Math.min(60_000, 5_000 * Math.pow(4, attemptCount - 1));
}

async function resolveVerifiedPatient(
  supabase: TypedSupabaseClient,
  expectedUserId?: string
): Promise<
  DocumentIntelligenceResult<{ userId: string; patientId: string }>
> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || !user.email_confirmed_at) {
    return {
      ok: false,
      error: {
        code: "authentication_failure",
        message: "Verified patient session is required for document intelligence.",
      },
    };
  }

  if (expectedUserId && user.id !== expectedUserId) {
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Authenticated session does not match the expected patient.",
      },
    };
  }

  const profileRes = await getPatientProfileByUserId(supabase, user.id);
  if (!profileRes.ok) {
    return {
      ok: false,
      error: {
        code: "patient_profile_not_found",
        message:
          "Patient profile is required before processing medical documents.",
      },
    };
  }

  return {
    ok: true,
    data: {
      userId: user.id,
      patientId: profileRes.data.id,
    },
  };
}

/**
 * Retrieves extraction jobs and staged review candidates owned by the patient.
 * Uses Migration 0012 tables when deployed; falls back safely to the per-patient
 * local sandbox when Migration 0012 has not been applied remotely.
 */
export async function getPatientDocumentIntelligenceData(
  supabase: TypedSupabaseClient,
  expectedUserId?: string,
  documentId?: string
): Promise<DocumentIntelligenceResult<DocumentIntelligenceOverviewData>> {
  const patientCtx = await resolveVerifiedPatient(supabase, expectedUserId);
  if (!patientCtx.ok) return patientCtx;

  if (documentId && !uuidSchema.safeParse(documentId).success) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message: "Invalid document identifier format.",
      },
    };
  }

  const { status: providerStatus } = resolveDocumentIntelligenceProviders();
  const persistenceCfg = getOcrPersistenceConfig();

  if (persistenceCfg.mode === "sandbox") {
    return {
      ok: true,
      data: {
        storageMode: "local_sandbox_migration_0012_pending",
        providerStatus,
        jobs: listSandboxJobs(patientCtx.data.patientId, documentId),
        candidates: listSandboxCandidates(
          patientCtx.data.patientId,
          documentId
        ),
      },
    };
  }

  let jobsQuery = supabase
    .from("document_processing_jobs")
    .select("*")
    .eq("patient_id", patientCtx.data.patientId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (documentId) {
    jobsQuery = jobsQuery.eq("document_id", documentId);
  }

  const { data: dbJobs, error: jobsErr } = await jobsQuery;

  if (jobsErr) {
    if (isMissingMigration0012Error(jobsErr)) {
      if (persistenceCfg.mode === "persistent") {
        return {
          ok: false,
          error: {
            code: "schema_not_migrated",
            message:
              "Migration 0012 tables are not available on Supabase. Apply Migration 0012 to enable persistent Health Records extraction.",
          },
        };
      }
      return {
        ok: true,
        data: {
          storageMode: "local_sandbox_migration_0012_pending",
          providerStatus,
          jobs: listSandboxJobs(patientCtx.data.patientId, documentId),
          candidates: listSandboxCandidates(
            patientCtx.data.patientId,
            documentId
          ),
        },
      };
    }

    const mapped = mapDatabaseError(jobsErr);
    return {
      ok: false,
      error: {
        code:
          mapped.code === "schema_not_migrated"
            ? "schema_not_migrated"
            : mapped.code === "unauthorized"
              ? "worker_permission_denied"
              : "processing_failure",
        message: mapped.message,
      },
    };
  }

  let candQuery = supabase
    .from("document_extraction_candidates")
    .select("*")
    .eq("patient_id", patientCtx.data.patientId)
    .order("created_at", { ascending: true })
    .limit(300);

  if (documentId) {
    candQuery = candQuery.eq("document_id", documentId);
  }

  const { data: dbCandidates, error: candErr } = await candQuery;

  if (candErr) {
    if (isMissingMigration0012Error(candErr)) {
      if (persistenceCfg.mode === "persistent") {
        return {
          ok: false,
          error: {
            code: "schema_not_migrated",
            message:
              "Migration 0012 extraction candidate table is not available on Supabase.",
          },
        };
      }
      return {
        ok: true,
        data: {
          storageMode: "local_sandbox_migration_0012_pending",
          providerStatus,
          jobs: listSandboxJobs(patientCtx.data.patientId, documentId),
          candidates: listSandboxCandidates(
            patientCtx.data.patientId,
            documentId
          ),
        },
      };
    }

    const mapped = mapDatabaseError(candErr);
    return {
      ok: false,
      error: {
        code:
          mapped.code === "unauthorized"
            ? "worker_permission_denied"
            : "processing_failure",
        message: mapped.message,
      },
    };
  }

  return {
    ok: true,
    data: {
      storageMode: "migration_0012",
      providerStatus,
      jobs: dbJobs ?? [],
      candidates: dbCandidates ?? [],
    },
  };
}

/**
 * Validates ownership, file metadata, and downloads bytes securely from private
 * Supabase Storage (when not passed directly by an isolated test/upload handler),
 * then executes OCR -> Classification -> Structured Extraction -> Validation -> Candidate staging.
 *
 * Never writes directly to patient clinical tables.
 */
export async function processDocumentForPatient(
  supabase: TypedSupabaseClient,
  input: {
    documentId: string;
    documentVersionId?: string | null;
    expectedUserId?: string;
    forceRetry?: boolean;
    /** Optional pre-read bytes (validated against stored document metadata & size). */
    bytesOverride?: Uint8Array;
    /** Optional override for dependency injection in tests or worker sidecars. */
    workerSupabaseClient?: TypedSupabaseClient;
    providers?: DocumentIntelligenceProviderBundle;
    timeoutMs?: number;
    skipRetryBackoffForTest?: boolean;
  }
): Promise<DocumentIntelligenceResult<ProcessDocumentOutcome>> {
  const patientCtx = await resolveVerifiedPatient(supabase, input.expectedUserId);
  if (!patientCtx.ok) return patientCtx;

  if (!uuidSchema.safeParse(input.documentId).success) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message: "Invalid document identifier format.",
      },
    };
  }

  if (
    input.documentVersionId &&
    !uuidSchema.safeParse(input.documentVersionId).success
  ) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message: "Invalid document version identifier format.",
      },
    };
  }

  // Verify strict patient ownership of the source medical document
  const { data: docRow, error: docErr } = await supabase
    .from("medical_documents")
    .select(
      "id, patient_id, title, category, original_filename, storage_path, mime_type, file_size, document_date"
    )
    .eq("id", input.documentId)
    .eq("patient_id", patientCtx.data.patientId)
    .maybeSingle();

  if (docErr || !docRow) {
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message:
          "Document not found or does not belong to the authenticated patient.",
      },
    };
  }

  let effectiveStoragePath = docRow.storage_path;
  let effectiveFilename = docRow.original_filename;
  let effectiveMimeType = docRow.mime_type as DocumentMimeType;
  let effectiveFileSize = docRow.file_size;

  if (input.documentVersionId) {
    const { data: verRow, error: verErr } = await supabase
      .from("medical_document_versions")
      .select("id, patient_id, document_id, storage_path, original_filename, mime_type, file_size")
      .eq("id", input.documentVersionId)
      .eq("document_id", docRow.id)
      .eq("patient_id", patientCtx.data.patientId)
      .maybeSingle();

    if (verErr || !verRow) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Specified document version does not match the document or patient.",
        },
      };
    }
    effectiveStoragePath = verRow.storage_path;
    effectiveFilename = verRow.original_filename;
    effectiveMimeType = verRow.mime_type as DocumentMimeType;
    effectiveFileSize = verRow.file_size;
  }

  if (!SUPPORTED_DOCUMENT_MIME_TYPES.includes(effectiveMimeType)) {
    return {
      ok: false,
      error: {
        code: "unsupported_file_format",
        message: `Document format (${effectiveMimeType}) is not supported for OCR extraction.`,
      },
    };
  }

  if (
    effectiveFileSize <= 0 ||
    effectiveFileSize > MAX_DOCUMENT_FILE_SIZE_BYTES
  ) {
    return {
      ok: false,
      error: {
        code: "file_too_large",
        message:
          "Document exceeds the 10 MB processing size limit or is empty.",
      },
    };
  }

  // Retrieve file bytes securely via authenticated server Storage access (never public URLs)
  let bytes: Uint8Array;
  if (input.bytesOverride) {
    bytes = input.bytesOverride;
  } else {
    const { data: blob, error: downloadErr } = await supabase.storage
      .from(MEDICAL_DOCUMENT_BUCKET)
      .download(effectiveStoragePath);

    if (downloadErr || !blob) {
      return {
        ok: false,
        error: {
          code: "invalid_file",
          message:
            "Unable to securely retrieve document bytes from private storage.",
        },
      };
    }

    bytes = new Uint8Array(await blob.arrayBuffer());
  }

  if (bytes.byteLength <= 0) {
    return {
      ok: false,
      error: {
        code: "invalid_file",
        message: "Retrieved document file is empty.",
      },
    };
  }

  if (bytes.byteLength > MAX_DOCUMENT_FILE_SIZE_BYTES) {
    return {
      ok: false,
      error: {
        code: "file_too_large",
        message: "Retrieved file exceeds the 10 MB processing limit.",
      },
    };
  }

  const fileSha256 = computeSha256Hex(bytes);
  const config = getDocumentIntelligenceConfig();
  const bundle =
    input.providers ?? resolveDocumentIntelligenceProviders(config);
  const idempotencyKey = buildJobIdempotencyKey({
    documentId: docRow.id,
    documentVersionId: input.documentVersionId ?? null,
    pipelineVersion: config.pipelineVersion,
  });

  const persistenceCfg = getOcrPersistenceConfig();
  let storageMode: DocumentIntelligenceStorageMode = "migration_0012";
  let job: DocumentProcessingJobRow;
  let useSandbox = persistenceCfg.mode === "sandbox";
  let workerGateway: ScopedOcrWorkerGateway | null = null;

  if (useSandbox) {
    storageMode = "local_sandbox_migration_0012_pending";
  } else {
    // Probe Migration 0012 via the patient's SELECT-permitted SSR client.
    const { data: existingDbJob, error: lookupErr } = await supabase
      .from("document_processing_jobs")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .eq("patient_id", patientCtx.data.patientId)
      .maybeSingle();

    if (lookupErr) {
      if (isMissingMigration0012Error(lookupErr)) {
        if (persistenceCfg.mode === "persistent") {
          return {
            ok: false,
            error: {
              code: "schema_not_migrated",
              message:
                "Migration 0012 (document_processing_jobs) is not applied on Supabase. Apply Migration 0012 before running persistent extraction.",
            },
          };
        }
        useSandbox = true;
        storageMode = "local_sandbox_migration_0012_pending";
      } else {
        // Persistent DB or RLS lookup failure MUST return an explicit error, never sandbox fallback.
        const mapped = mapDatabaseError(lookupErr);
        return {
          ok: false,
          error: {
            code:
              mapped.code === "unauthorized"
                ? "worker_permission_denied"
                : "processing_failure",
            message: mapped.message,
          },
        };
      }
    } else if (existingDbJob && existingDbJob.status === "succeeded") {
      // Idempotent fast-path: retrieve staged candidates via patient's SELECT-only RLS policy.
      const { data: existingCands, error: candReadErr } = await supabase
        .from("document_extraction_candidates")
        .select("*")
        .eq("job_id", existingDbJob.id)
        .eq("patient_id", patientCtx.data.patientId);

      if (candReadErr) {
        const mapped = mapDatabaseError(candReadErr);
        return {
          ok: false,
          error: {
            code: "processing_failure",
            message: mapped.message,
          },
        };
      }

      return {
        ok: true,
        data: {
          storageMode,
          job: existingDbJob,
          candidates: existingCands ?? [],
          classifiedCategory: existingDbJob.classified_category,
          classificationConfidence: existingDbJob.classification_confidence,
          providerStatus: bundle.status,
          warnings: [],
        },
      };
    } else {
      // Migration 0012 tables are active and staging writes are required:
      // resolve strictly scoped server-side worker client (never silent sandbox fallback).
      const resolvedWorker = resolveScopedOcrWorkerGateway(
        patientCtx.data.patientId,
        input.workerSupabaseClient
      );
      if (!resolvedWorker.ok) {
        return {
          ok: false,
          error: {
            code: "worker_credentials_missing",
            message: resolvedWorker.message,
          },
        };
      }
      workerGateway = resolvedWorker.gateway;

      if (existingDbJob) {
        job = existingDbJob;
      } else {
        const { data: insertedJob, error: insertJobErr } =
          await workerGateway.jobs.create({
            document_id: docRow.id,
            document_version_id: input.documentVersionId ?? null,
            file_sha256: fileSha256,
            provider: bundle.ocrExtractor.providerId,
            pipeline_version: config.pipelineVersion,
            status: "queued",
            idempotency_key: idempotencyKey,
            attempt_count: 0,
            max_attempts: config.maxAttempts,
          });

        if (insertJobErr || !insertedJob) {
          if (isMissingMigration0012Error(insertJobErr)) {
            return {
              ok: false,
              error: {
                code: "schema_not_migrated",
                message:
                  "Migration 0012 tables are missing during persistent job creation.",
              },
            };
          }
          if (isPrivilegedWriteBlockedError(insertJobErr)) {
            return {
              ok: false,
              error: {
                code: "worker_permission_denied",
                message:
                  "The configured OCR worker credential lacks permission to stage jobs in document_processing_jobs. Verify worker grants without weakening patient RLS.",
              },
            };
          }
          const mapped = mapDatabaseError(insertJobErr);
          return {
            ok: false,
            error: {
              code: "processing_failure",
              message: mapped.message,
            },
          };
        }
        job = insertedJob;
      }
    }
  }

  if (useSandbox) {
    const createdOrExisting = createSandboxJob({
      patientId: patientCtx.data.patientId,
      documentId: docRow.id,
      documentVersionId: input.documentVersionId ?? null,
      fileSha256,
      provider: bundle.ocrExtractor.providerId,
      pipelineVersion: config.pipelineVersion,
      idempotencyKey,
      maxAttempts: config.maxAttempts,
    });

    if (!createdOrExisting.ok) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: createdOrExisting.message,
        },
      };
    }

    job = createdOrExisting.job;

    if (job.status === "succeeded") {
      return {
        ok: true,
        data: {
          storageMode,
          job,
          candidates: listSandboxCandidates(
            patientCtx.data.patientId,
            docRow.id
          ).filter((c) => c.job_id === job.id),
          classifiedCategory: job.classified_category,
          classificationConfidence: job.classification_confidence,
          providerStatus: bundle.status,
          warnings: [],
        },
      };
    }
  }

  // Enforce retry limit & exponential backoff
  const currentJob = job!;
  if (currentJob.attempt_count >= currentJob.max_attempts) {
    return {
      ok: false,
      error: {
        code: "retry_limit_exceeded",
        message: `Document processing reached the maximum retry limit (${currentJob.max_attempts}). You can enter details manually instead.`,
      },
    };
  }

  if (
    currentJob.status === "failed" &&
    !input.skipRetryBackoffForTest &&
    currentJob.completed_at
  ) {
    const backoffMs = calculateRetryBackoffMs(currentJob.attempt_count);
    const elapsedMs = Date.now() - new Date(currentJob.completed_at).getTime();
    if (elapsedMs < backoffMs) {
      const waitSeconds = Math.max(1, Math.ceil((backoffMs - elapsedMs) / 1000));
      return {
        ok: false,
        error: {
          code: "retry_backoff_active",
          message: `Please wait ${waitSeconds}s before retrying document processing.`,
        },
      };
    }
  }

  const nextAttempt = currentJob.attempt_count + 1;
  const startedAt = new Date().toISOString();

  const updateJobState = async (
    patch: Partial<{
      status: DocumentProcessingJobRow["status"];
      classified_category: DocumentCategory | null;
      classification_confidence: number | null;
      attempt_count: number;
      last_error_code: string | null;
      last_error_message: string | null;
      started_at: string | null;
      completed_at: string | null;
    }>
  ): Promise<DocumentProcessingJobRow> => {
    if (useSandbox) {
      return (
        updateSandboxJob(patientCtx.data.patientId, currentJob.id, patch) ??
        currentJob
      );
    }
    if (!workerGateway) {
      throw new Error("Scoped OCR worker gateway is unavailable.");
    }
    const { data: updated, error: updErr } = await workerGateway.jobs.update(
      currentJob.id,
      patch
    );
    if (updErr || !updated) {
      throw updErr ?? new Error("Failed to update processing job state.");
    }
    return updated;
  };

  let activeJob: DocumentProcessingJobRow;
  try {
    activeJob = await updateJobState({
      status: "processing",
      attempt_count: nextAttempt,
      started_at: startedAt,
      completed_at: null,
      last_error_code: null,
      last_error_message: null,
    });
  } catch (startErr) {
    // Persistent permission/database failures must surface explicitly (never silent sandbox fallback).
    if (!useSandbox && isPrivilegedWriteBlockedError(startErr)) {
      return {
        ok: false,
        error: {
          code: "worker_permission_denied",
          message:
            "OCR worker permission denied while updating processing job state in document_processing_jobs.",
        },
      };
    }
    const mapped = mapDatabaseError(startErr);
    return {
      ok: false,
      error: {
        code: "processing_failure",
        message: mapped.message,
      },
    };
  }

  const timeoutMs = input.timeoutMs ?? config.processingTimeoutMs;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const runPipeline = async () => {
      const ocrOutput = await bundle.ocrExtractor.extractTextAndLayout({
        documentId: docRow.id,
        documentVersionId: input.documentVersionId ?? null,
        originalFilename: effectiveFilename,
        mimeType: effectiveMimeType,
        bytes,
        fileSha256,
        patientHintTitle: docRow.title,
        patientHintCategory: docRow.category as DocumentCategory,
        timeoutMs,
      });

      const classification = await bundle.classifier.classifyDocument({
        originalFilename: effectiveFilename,
        fullText: ocrOutput.fullText,
        blocks: ocrOutput.blocks,
        patientSelectedCategory: docRow.category as DocumentCategory,
        qualityWarning: ocrOutput.qualityWarning,
      });

      const structured =
        await bundle.structuredExtractor.extractStructuredCandidates({
          documentId: docRow.id,
          originalFilename: effectiveFilename,
          classifiedCategory: classification.category,
          ocr: ocrOutput,
          timeoutMs,
        });

      const validated = validateExtractionBatchResponse(
        structured.candidates,
        docRow.document_date
      );

      return {
        ocrOutput,
        classification,
        warnings: [...structured.warnings, ...validated.validationWarnings],
        validCandidates: validated.validCandidates,
      };
    };

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        const timeoutErr = new Error("Document processing timed out.");
        timeoutErr.name = "TimeoutError";
        reject(timeoutErr);
      }, timeoutMs);
      if (typeof timeoutHandle.unref === "function") {
        timeoutHandle.unref();
      }
    });

    const pipelineOutcome = await Promise.race([runPipeline(), timeoutPromise]);
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = undefined;
    }
    const completedAt = new Date().toISOString();

    if (
      pipelineOutcome.ocrOutput.isUnreadableOrBlank &&
      pipelineOutcome.validCandidates.length === 0
    ) {
      activeJob = await updateJobState({
        status: "needs_manual_entry",
        classified_category: pipelineOutcome.classification.category,
        classification_confidence: pipelineOutcome.classification.confidence,
        completed_at: completedAt,
        last_error_code: "unreadable_document",
        last_error_message: (
          pipelineOutcome.ocrOutput.qualityWarning ??
          "Document text could not be extracted reliably. Enter details manually."
        ).slice(0, 300),
      });

      return {
        ok: true,
        data: {
          storageMode,
          job: activeJob,
          candidates: [],
          classifiedCategory: pipelineOutcome.classification.category,
          classificationConfidence: pipelineOutcome.classification.confidence,
          providerStatus: bundle.status,
          warnings: pipelineOutcome.warnings,
        },
      };
    }

    // Store extracted candidates ONLY in staging (idempotently — zero duplicates on retry)
    let savedCandidates: DocumentExtractionCandidateRow[];
    if (useSandbox) {
      savedCandidates = saveSandboxCandidatesIdempotent({
        patientId: patientCtx.data.patientId,
        jobId: activeJob.id,
        documentId: docRow.id,
        candidates: pipelineOutcome.validCandidates,
      });
    } else {
      if (!workerGateway) {
        throw new Error("Scoped OCR worker gateway is unavailable.");
      }

      const { data: existingDbCands, error: listCandErr } =
        await workerGateway.candidates.listByJob(activeJob.id);

      if (listCandErr) {
        throw listCandErr;
      }

      if (existingDbCands && existingDbCands.length > 0) {
        savedCandidates = existingDbCands;
      } else if (pipelineOutcome.validCandidates.length > 0) {
        const { data: insertedCands, error: insertCandErr } =
          await workerGateway.candidates.insertBatch(
            pipelineOutcome.validCandidates.map((item) => ({
              job_id: activeJob.id,
              document_id: docRow.id,
              candidate_type: item.candidateType,
              extracted_payload: item.extractedPayload,
              source_page_number: item.sourcePageNumber,
              source_bounding_box: item.sourceBoundingBox,
              source_excerpt: item.sourceExcerpt,
              extraction_confidence: item.extractionConfidence,
              uncertainty_reason: item.uncertaintyReason,
              suggested_provenance_source: item.suggestedProvenanceSource,
            }))
          );

        if (insertCandErr) {
          throw insertCandErr;
        }
        savedCandidates = insertedCands ?? [];
      } else {
        savedCandidates = [];
      }
    }

    activeJob = await updateJobState({
      status: "succeeded",
      classified_category: pipelineOutcome.classification.category,
      classification_confidence: pipelineOutcome.classification.confidence,
      completed_at: completedAt,
      last_error_code: null,
      last_error_message: null,
    });

    return {
      ok: true,
      data: {
        storageMode,
        job: activeJob,
        candidates: savedCandidates,
        classifiedCategory: pipelineOutcome.classification.category,
        classificationConfidence: pipelineOutcome.classification.confidence,
        providerStatus: bundle.status,
        warnings: pipelineOutcome.warnings,
      },
    };
  } catch (err) {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = undefined;
    }
    const sanitized = sanitizeWorkerErrorMessage(err);
    try {
      await updateJobState({
        status: "failed",
        completed_at: new Date().toISOString(),
        last_error_code: sanitized.errorCode.slice(0, 80),
        last_error_message: sanitized.errorMessage.slice(0, 300),
      });
    } catch {
      // Do not mask the primary pipeline or database failure if error-state persistence fails.
    }

    return {
      ok: false,
      error: {
        code:
          !useSandbox && isPrivilegedWriteBlockedError(err)
            ? "worker_permission_denied"
            : sanitized.errorCode === "processing_timeout"
              ? "processing_timeout"
              : "processing_failure",
        message:
          !useSandbox && isPrivilegedWriteBlockedError(err)
            ? "OCR worker permission denied while persisting extraction staging data."
            : sanitized.errorMessage,
      },
    };
  }
}

/**
 * Confirms an extracted candidate ONLY via Migration 0012's scoped SECURITY DEFINER
 * confirmation RPC (or mirrors the exact validation in local sandbox mode when
 * Migration 0012 has not yet been applied remotely).
 */
export async function confirmExtractionCandidate(
  supabase: TypedSupabaseClient,
  input: {
    candidateId: string;
    editedPayload?: Record<string, unknown> | null;
    expectedUserId?: string;
    fallbackDocumentDate?: string | null;
  }
): Promise<DocumentIntelligenceResult<ConfirmCandidateOutcome>> {
  const patientCtx = await resolveVerifiedPatient(supabase, input.expectedUserId);
  if (!patientCtx.ok) return patientCtx;

  if (!uuidSchema.safeParse(input.candidateId).success) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message: "Invalid extraction candidate identifier format.",
      },
    };
  }

  const persistenceCfg = getOcrPersistenceConfig();
  const sandboxCands =
    persistenceCfg.mode === "persistent"
      ? []
      : listSandboxCandidates(patientCtx.data.patientId);
  const sandboxMatch = sandboxCands.find((c) => c.id === input.candidateId);

  if (persistenceCfg.mode !== "sandbox" && !sandboxMatch) {
    // Attempt real Migration 0012 SECURITY DEFINER RPC (strictly patient auth.uid() scoped)
    const { data: rpcRows, error: rpcErr } = await supabase.rpc(
      "confirm_document_extraction_candidate",
      {
        p_candidate_id: input.candidateId,
        p_edited_payload: input.editedPayload ?? null,
      }
    );

    if (!rpcErr && Array.isArray(rpcRows) && rpcRows[0]) {
      const row = rpcRows[0];
      return {
        ok: true,
        data: {
          storageMode: "migration_0012",
          candidateId: row.candidate_id,
          reviewStatus: row.review_status,
          targetTable: row.target_table,
          targetRecordId: row.target_record_id,
          persistedToClinicalTable: true,
          notice:
            "Confirmed and saved with Imported Document provenance and Unverified status.",
        },
      };
    }

    if (rpcErr) {
      if (isMissingMigration0012Error(rpcErr)) {
        if (persistenceCfg.mode === "persistent") {
          return {
            ok: false,
            error: {
              code: "schema_not_migrated",
              message:
                "Migration 0012 confirmation RPC is not available on Supabase.",
            },
          };
        }
      } else {
        const mapped = mapDatabaseError(rpcErr);
        return {
          ok: false,
          error: {
            code:
              mapped.code === "unauthorized"
                ? "ownership_failure"
                : "confirmation_rejected",
            message:
              (rpcErr as { message?: string }).message ?? mapped.message,
          },
        };
      }
    } else {
      return {
        ok: false,
        error: {
          code: "confirmation_rejected",
          message:
            "Confirmation RPC completed without returning a confirmed record.",
        },
      };
    }
  }

  // Local sandbox confirmation (when Migration 0012 is unapplied locally)
  const sandboxRes = confirmSandboxCandidate({
    patientId: patientCtx.data.patientId,
    candidateId: input.candidateId,
    editedPayload: input.editedPayload ?? null,
    fallbackDocumentDate: input.fallbackDocumentDate ?? null,
  });

  if (!sandboxRes.ok) {
    return {
      ok: false,
      error: {
        code:
          sandboxRes.code === "unauthorized"
            ? "ownership_failure"
            : "confirmation_rejected",
        message: sandboxRes.message,
      },
    };
  }

  return {
    ok: true,
    data: {
      storageMode: "local_sandbox_migration_0012_pending",
      candidateId: sandboxRes.candidateId,
      reviewStatus: sandboxRes.reviewStatus,
      targetTable: sandboxRes.targetTable,
      targetRecordId: sandboxRes.targetRecordId,
      persistedToClinicalTable: false,
      notice:
        "Validated and confirmed in local review sandbox (Migration 0012 not yet applied remotely; clinical tables unchanged).",
    },
  };
}

/**
 * Dismisses ('rejected' or 'duplicate_skipped') a pending candidate via
 * Migration 0012's scoped dismissal RPC or local sandbox fallback.
 */
export async function dismissExtractionCandidate(
  supabase: TypedSupabaseClient,
  input: {
    candidateId: string;
    reviewStatus?: "rejected" | "duplicate_skipped";
    expectedUserId?: string;
  }
): Promise<DocumentIntelligenceResult<DismissCandidateOutcome>> {
  const patientCtx = await resolveVerifiedPatient(supabase, input.expectedUserId);
  if (!patientCtx.ok) return patientCtx;

  if (!uuidSchema.safeParse(input.candidateId).success) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message: "Invalid extraction candidate identifier format.",
      },
    };
  }

  const nextStatus = input.reviewStatus ?? "rejected";
  const persistenceCfg = getOcrPersistenceConfig();
  const sandboxMatch =
    persistenceCfg.mode === "persistent"
      ? undefined
      : listSandboxCandidates(patientCtx.data.patientId).find(
          (c) => c.id === input.candidateId
        );

  if (persistenceCfg.mode !== "sandbox" && !sandboxMatch) {
    const { data: rpcRows, error: rpcErr } = await supabase.rpc(
      "dismiss_document_extraction_candidate",
      {
        p_candidate_id: input.candidateId,
        p_review_status: nextStatus,
      }
    );

    if (!rpcErr && Array.isArray(rpcRows) && rpcRows[0]) {
      return {
        ok: true,
        data: {
          storageMode: "migration_0012",
          candidateId: rpcRows[0].candidate_id,
          reviewStatus: rpcRows[0].review_status,
        },
      };
    }

    if (rpcErr) {
      if (isMissingMigration0012Error(rpcErr)) {
        if (persistenceCfg.mode === "persistent") {
          return {
            ok: false,
            error: {
              code: "schema_not_migrated",
              message:
                "Migration 0012 dismissal RPC is not available on Supabase.",
            },
          };
        }
      } else {
        const mapped = mapDatabaseError(rpcErr);
        return {
          ok: false,
          error: {
            code:
              mapped.code === "unauthorized"
                ? "ownership_failure"
                : "confirmation_rejected",
            message:
              (rpcErr as { message?: string }).message ?? mapped.message,
          },
        };
      }
    } else {
      return {
        ok: false,
        error: {
          code: "confirmation_rejected",
          message:
            "Dismissal RPC completed without returning an updated status.",
        },
      };
    }
  }

  const sandboxRes = dismissSandboxCandidate({
    patientId: patientCtx.data.patientId,
    candidateId: input.candidateId,
    reviewStatus: nextStatus,
  });

  if (!sandboxRes.ok) {
    return {
      ok: false,
      error: {
        code:
          sandboxRes.code === "unauthorized"
            ? "ownership_failure"
            : "confirmation_rejected",
        message: sandboxRes.message,
      },
    };
  }

  return {
    ok: true,
    data: {
      storageMode: "local_sandbox_migration_0012_pending",
      candidateId: sandboxRes.candidateId,
      reviewStatus: sandboxRes.reviewStatus,
    },
  };
}

export type DocumentExtractionStatusBadgeSummary = {
  documentId: string;
  jobStatus: DocumentProcessingJobRow["status"] | null;
  pendingCount: number;
  confirmedCount: number;
};

export function summarizeDocumentExtractionCounts(
  documents: Pick<MedicalDocumentSummary, "id">[],
  jobs: DocumentProcessingJobRow[],
  candidates: DocumentExtractionCandidateRow[]
): Record<string, DocumentExtractionStatusBadgeSummary> {
  const map: Record<string, DocumentExtractionStatusBadgeSummary> = {};
  for (const doc of documents) {
    const docJobs = jobs.filter((j) => j.document_id === doc.id);
    const docCands = candidates.filter((c) => c.document_id === doc.id);
    map[doc.id] = {
      documentId: doc.id,
      jobStatus: docJobs[0]?.status ?? null,
      pendingCount: docCands.filter((c) => c.review_status === "pending_review")
        .length,
      confirmedCount: docCands.filter(
        (c) =>
          c.review_status === "confirmed" ||
          c.review_status === "edited_and_confirmed"
      ).length,
    };
  }
  return map;
}
