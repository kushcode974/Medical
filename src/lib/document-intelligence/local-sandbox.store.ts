import crypto from "node:crypto";
import { validateCandidatePayload } from "@/lib/validations/document-intelligence";
import type {
  DocumentCategory,
  DocumentExtractionCandidateRow,
  DocumentProcessingJobRow,
  DocumentProcessingProvider,
  DocumentProcessingStatus,
  ExtractionCandidateType,
  ExtractionReviewStatus,
  ExtractionTargetTable,
  NormalizedBoundingBox,
  SuggestedProvenanceSource,
} from "@/types/database";

interface GlobalWithSandbox {
  __medpassOcrSandbox?: {
    jobs: Map<string, DocumentProcessingJobRow>;
    candidates: Map<string, DocumentExtractionCandidateRow>;
  };
}

function getSandboxState() {
  const g = globalThis as unknown as GlobalWithSandbox;
  if (!g.__medpassOcrSandbox) {
    g.__medpassOcrSandbox = {
      jobs: new Map<string, DocumentProcessingJobRow>(),
      candidates: new Map<string, DocumentExtractionCandidateRow>(),
    };
  }
  return g.__medpassOcrSandbox;
}

export function clearLocalOcrSandbox(): void {
  const state = getSandboxState();
  state.jobs.clear();
  state.candidates.clear();
}

const TARGET_TABLE_BY_TYPE: Record<
  ExtractionCandidateType,
  ExtractionTargetTable
> = {
  lab_result: "patient_laboratory_results",
  measurement: "patient_measurements",
  medication: "patient_medications",
  encounter: "medical_encounters",
  condition: "medical_conditions",
  allergy: "patient_allergies",
  document_metadata: "medical_documents",
};

export function createSandboxJob(input: {
  patientId: string;
  documentId: string;
  documentVersionId?: string | null;
  fileSha256: string;
  provider: DocumentProcessingProvider;
  pipelineVersion: string;
  idempotencyKey: string;
  maxAttempts?: number;
}): { ok: true; job: DocumentProcessingJobRow; created: boolean } | { ok: false; message: string } {
  if (!/^[0-9a-f]{64}$/.test(input.fileSha256)) {
    return { ok: false, message: "Invalid SHA-256 document hash." };
  }

  const state = getSandboxState();
  for (const existing of state.jobs.values()) {
    if (
      existing.idempotency_key === input.idempotencyKey ||
      (existing.document_id === input.documentId &&
        (existing.document_version_id ?? null) ===
          (input.documentVersionId ?? null) &&
        existing.pipeline_version === input.pipelineVersion)
    ) {
      if (existing.patient_id !== input.patientId) {
        return { ok: false, message: "Document ownership mismatch." };
      }
      return { ok: true, job: existing, created: false };
    }
  }

  const now = new Date().toISOString();
  const job: DocumentProcessingJobRow = {
    id: crypto.randomUUID(),
    patient_id: input.patientId,
    document_id: input.documentId,
    document_version_id: input.documentVersionId ?? null,
    file_sha256: input.fileSha256,
    provider: input.provider,
    pipeline_version: input.pipelineVersion,
    status: "queued",
    classified_category: null,
    classification_confidence: null,
    attempt_count: 0,
    max_attempts: input.maxAttempts ?? 3,
    last_error_code: null,
    last_error_message: null,
    idempotency_key: input.idempotencyKey,
    started_at: null,
    completed_at: null,
    created_at: now,
    updated_at: now,
  };

  state.jobs.set(job.id, job);
  return { ok: true, job, created: true };
}

export function getSandboxJob(
  patientId: string,
  jobId: string
): DocumentProcessingJobRow | null {
  const job = getSandboxState().jobs.get(jobId);
  if (!job || job.patient_id !== patientId) {
    return null;
  }
  return job;
}

export function listSandboxJobs(
  patientId: string,
  documentId?: string
): DocumentProcessingJobRow[] {
  const results: DocumentProcessingJobRow[] = [];
  for (const job of getSandboxState().jobs.values()) {
    if (job.patient_id !== patientId) continue;
    if (documentId && job.document_id !== documentId) continue;
    results.push(job);
  }
  return results.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function updateSandboxJob(
  patientId: string,
  jobId: string,
  patch: Partial<{
    status: DocumentProcessingStatus;
    classified_category: DocumentCategory | null;
    classification_confidence: number | null;
    attempt_count: number;
    last_error_code: string | null;
    last_error_message: string | null;
    started_at: string | null;
    completed_at: string | null;
    provider: DocumentProcessingProvider;
  }>
): DocumentProcessingJobRow | null {
  const state = getSandboxState();
  const existing = state.jobs.get(jobId);
  if (!existing || existing.patient_id !== patientId) {
    return null;
  }
  if (existing.status === "succeeded" && patch.status && patch.status !== "succeeded") {
    return null;
  }

  const next: DocumentProcessingJobRow = {
    ...existing,
    ...patch,
    updated_at: new Date().toISOString(),
  };
  state.jobs.set(jobId, next);
  return next;
}

export function saveSandboxCandidatesIdempotent(input: {
  patientId: string;
  jobId: string;
  documentId: string;
  candidates: Array<{
    candidateType: ExtractionCandidateType;
    extractedPayload: Record<string, unknown>;
    sourcePageNumber: number | null;
    sourceBoundingBox: NormalizedBoundingBox | null;
    sourceExcerpt: string | null;
    extractionConfidence: number | null;
    uncertaintyReason: string | null;
    suggestedProvenanceSource: SuggestedProvenanceSource;
  }>;
}): DocumentExtractionCandidateRow[] {
  const state = getSandboxState();
  const job = state.jobs.get(input.jobId);
  if (
    !job ||
    job.patient_id !== input.patientId ||
    job.document_id !== input.documentId
  ) {
    throw new Error("Processing job ownership mismatch.");
  }

  const existingForJob: DocumentExtractionCandidateRow[] = [];
  for (const cand of state.candidates.values()) {
    if (cand.job_id === input.jobId && cand.patient_id === input.patientId) {
      existingForJob.push(cand);
    }
  }

  // Idempotent retry protection: never insert duplicate candidates for the same job
  if (existingForJob.length > 0) {
    return existingForJob;
  }

  const now = new Date().toISOString();
  const inserted: DocumentExtractionCandidateRow[] = [];
  for (const item of input.candidates) {
    const row: DocumentExtractionCandidateRow = {
      id: crypto.randomUUID(),
      patient_id: input.patientId,
      job_id: input.jobId,
      document_id: input.documentId,
      candidate_type: item.candidateType,
      extracted_payload: item.extractedPayload,
      source_page_number: item.sourcePageNumber,
      source_bounding_box: item.sourceBoundingBox,
      source_excerpt: item.sourceExcerpt
        ? item.sourceExcerpt.slice(0, 500)
        : null,
      extraction_confidence: item.extractionConfidence,
      uncertainty_reason: item.uncertaintyReason
        ? item.uncertaintyReason.slice(0, 500)
        : null,
      suggested_provenance_source: item.suggestedProvenanceSource,
      review_status: "pending_review",
      reviewed_at: null,
      target_table: null,
      target_record_id: null,
      target_record_deleted_at: null,
      target_record_archived_at: null,
      created_at: now,
      updated_at: now,
    };
    state.candidates.set(row.id, row);
    inserted.push(row);
  }
  return inserted;
}

export function listSandboxCandidates(
  patientId: string,
  documentId?: string
): DocumentExtractionCandidateRow[] {
  const results: DocumentExtractionCandidateRow[] = [];
  for (const cand of getSandboxState().candidates.values()) {
    if (cand.patient_id !== patientId) continue;
    if (documentId && cand.document_id !== documentId) continue;
    results.push(cand);
  }
  return results.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function confirmSandboxCandidate(input: {
  patientId: string;
  candidateId: string;
  editedPayload?: Record<string, unknown> | null;
  fallbackDocumentDate?: string | null;
}):
  | {
      ok: true;
      candidateId: string;
      reviewStatus: ExtractionReviewStatus;
      targetTable: ExtractionTargetTable;
      targetRecordId: string;
      normalizedPayload: Record<string, unknown>;
    }
  | { ok: false; code: "unauthorized" | "invalid_state" | "validation_error"; message: string } {
  const state = getSandboxState();
  const cand = state.candidates.get(input.candidateId);
  if (!cand || cand.patient_id !== input.patientId) {
    return {
      ok: false,
      code: "unauthorized",
      message:
        "Extraction candidate not found or not owned by the authenticated patient.",
    };
  }

  if (cand.review_status !== "pending_review" || cand.target_record_id !== null) {
    return {
      ok: false,
      code: "invalid_state",
      message: `Extraction candidate has already been finalized (${cand.review_status}).`,
    };
  }

  if (cand.uncertainty_reason && !input.editedPayload) {
    return {
      ok: false,
      code: "validation_error",
      message:
        "Uncertain extracted records require explicit review and confirmation edits before saving.",
    };
  }

  const mode = input.editedPayload ? "edited_confirm" : "unedited_confirm";
  const payloadToValidate = input.editedPayload ?? cand.extracted_payload;
  const check = validateCandidatePayload(cand.candidate_type, payloadToValidate, {
    mode,
    fallbackDocumentDate: input.fallbackDocumentDate,
  });

  if (!check.ok) {
    return {
      ok: false,
      code: "validation_error",
      message: check.errors.join(" "),
    };
  }

  const targetTable = TARGET_TABLE_BY_TYPE[cand.candidate_type];
  const targetRecordId =
    cand.candidate_type === "document_metadata"
      ? cand.document_id
      : crypto.randomUUID();
  const nextStatus: ExtractionReviewStatus = input.editedPayload
    ? "edited_and_confirmed"
    : "confirmed";
  const now = new Date().toISOString();

  state.candidates.set(cand.id, {
    ...cand,
    extracted_payload: check.normalizedPayload,
    review_status: nextStatus,
    reviewed_at: now,
    target_table: targetTable,
    target_record_id: targetRecordId,
    updated_at: now,
  });

  return {
    ok: true,
    candidateId: cand.id,
    reviewStatus: nextStatus,
    targetTable,
    targetRecordId,
    normalizedPayload: check.normalizedPayload,
  };
}

export function dismissSandboxCandidate(input: {
  patientId: string;
  candidateId: string;
  reviewStatus: "rejected" | "duplicate_skipped";
}):
  | { ok: true; candidateId: string; reviewStatus: "rejected" | "duplicate_skipped" }
  | { ok: false; code: "unauthorized" | "invalid_state"; message: string } {
  const state = getSandboxState();
  const cand = state.candidates.get(input.candidateId);
  if (!cand || cand.patient_id !== input.patientId) {
    return {
      ok: false,
      code: "unauthorized",
      message:
        "Extraction candidate not found or not owned by the authenticated patient.",
    };
  }

  if (cand.review_status !== "pending_review") {
    return {
      ok: false,
      code: "invalid_state",
      message: `Candidate is already in terminal status ${cand.review_status}.`,
    };
  }

  const now = new Date().toISOString();
  state.candidates.set(cand.id, {
    ...cand,
    review_status: input.reviewStatus,
    reviewed_at: now,
    updated_at: now,
  });

  return {
    ok: true,
    candidateId: cand.id,
    reviewStatus: input.reviewStatus,
  };
}
