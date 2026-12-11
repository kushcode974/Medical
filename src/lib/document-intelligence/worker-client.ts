import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  Database,
  DocumentCategory,
  DocumentExtractionCandidateInsert,
  DocumentExtractionCandidateRow,
  DocumentProcessingJobInsert,
  DocumentProcessingJobRow,
  DocumentProcessingStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export type OcrPersistenceModeSetting = "auto" | "sandbox" | "persistent";

export interface OcrPersistenceConfig {
  mode: OcrPersistenceModeSetting;
  hasWorkerCredential: boolean;
  workerKeyEnvName:
    | "MEDPASS_OCR_WORKER_SUPABASE_KEY"
    | "SUPABASE_SERVICE_ROLE_KEY"
    | null;
}

export const ALLOWED_WORKER_OPERATIONS = {
  document_processing_jobs: ["select", "insert", "update"] as const,
  document_extraction_candidates: ["select", "insert"] as const,
} as const;

export const BLOCKED_CLINICAL_AND_AUTH_TABLES = [
  "patient_profiles",
  "emergency_contacts",
  "family_medical_history",
  "medical_conditions",
  "patient_allergies",
  "patient_medications",
  "patient_medication_events",
  "medical_encounters",
  "medical_encounter_conditions",
  "medical_encounter_medications",
  "patient_measurements",
  "patient_laboratory_results",
  "medical_reminders",
  "medical_documents",
  "medical_document_links",
  "medical_document_versions",
  "medical_record_audit_logs",
] as const;

function assertServerSideExecution(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "SECURITY VIOLATION: MedPass OCR worker credentials and database gateways may only execute server-side."
    );
  }
}

export function getOcrPersistenceConfig(): OcrPersistenceConfig {
  assertServerSideExecution();

  const rawMode = process.env.MEDPASS_OCR_PERSISTENCE_MODE?.trim();
  const mode: OcrPersistenceModeSetting =
    rawMode === "sandbox" || rawMode === "persistent" ? rawMode : "auto";

  const scopedWorkerKey =
    process.env.MEDPASS_OCR_WORKER_SUPABASE_KEY?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

  if (scopedWorkerKey.length > 0) {
    return {
      mode,
      hasWorkerCredential: true,
      workerKeyEnvName: "MEDPASS_OCR_WORKER_SUPABASE_KEY",
    };
  }

  if (serviceRoleKey.length > 0) {
    return {
      mode,
      hasWorkerCredential: true,
      workerKeyEnvName: "SUPABASE_SERVICE_ROLE_KEY",
    };
  }

  return {
    mode,
    hasWorkerCredential: false,
    workerKeyEnvName: null,
  };
}

/**
 * Enforces the least-privilege worker table firewall: the OCR worker may NEVER
 * read/write clinical tables, audit tables, profiles, or documents via privileged access.
 */
export function assertWorkerTableOperationAllowed(
  table: string,
  operation: "select" | "insert" | "update" | "delete"
): void {
  if (
    table !== "document_processing_jobs" &&
    table !== "document_extraction_candidates"
  ) {
    throw new Error(
      `OCR worker table firewall blocked ${operation.toUpperCase()} on restricted table "${table}".`
    );
  }

  const allowedOps: readonly string[] = ALLOWED_WORKER_OPERATIONS[table];
  if (!allowedOps.includes(operation)) {
    throw new Error(
      `OCR worker table firewall blocked ${operation.toUpperCase()} on "${table}".`
    );
  }
}

export type WorkerJobStatePatch = Partial<{
  status: DocumentProcessingStatus;
  classified_category: DocumentCategory | null;
  classification_confidence: number | null;
  attempt_count: number;
  last_error_code: string | null;
  last_error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
}>;

export interface ScopedOcrWorkerGateway {
  readonly patientId: string;
  readonly isPrivilegedWorkerClient: boolean;
  jobs: {
    findByIdempotencyKey: (idempotencyKey: string) => Promise<{
      data: DocumentProcessingJobRow | null;
      error: unknown;
    }>;
    create: (
      input: Omit<DocumentProcessingJobInsert, "patient_id">
    ) => Promise<{ data: DocumentProcessingJobRow | null; error: unknown }>;
    update: (
      jobId: string,
      patch: WorkerJobStatePatch
    ) => Promise<{ data: DocumentProcessingJobRow | null; error: unknown }>;
  };
  candidates: {
    listByJob: (jobId: string) => Promise<{
      data: DocumentExtractionCandidateRow[] | null;
      error: unknown;
    }>;
    insertBatch: (
      items: Array<Omit<DocumentExtractionCandidateInsert, "patient_id">>
    ) => Promise<{
      data: DocumentExtractionCandidateRow[] | null;
      error: unknown;
    }>;
  };
}

/**
 * Creates a strictly patient-scoped, minimal-operation gateway for persisting OCR
 * staging jobs & candidates. Never touches clinical tables, RPCs, or Storage.
 */
export function createScopedOcrWorkerGateway(
  rawClient: TypedSupabaseClient,
  verifiedPatientId: string,
  isPrivilegedWorkerClient = true
): ScopedOcrWorkerGateway {
  assertServerSideExecution();

  if (!verifiedPatientId) {
    throw new Error("verifiedPatientId is required for scoped OCR worker.");
  }

  return {
    patientId: verifiedPatientId,
    isPrivilegedWorkerClient,
    jobs: {
      async findByIdempotencyKey(idempotencyKey: string) {
        assertWorkerTableOperationAllowed("document_processing_jobs", "select");
        return rawClient
          .from("document_processing_jobs")
          .select("*")
          .eq("idempotency_key", idempotencyKey)
          .eq("patient_id", verifiedPatientId)
          .maybeSingle();
      },

      async create(input) {
        assertWorkerTableOperationAllowed("document_processing_jobs", "insert");
        return rawClient
          .from("document_processing_jobs")
          .insert({
            ...input,
            patient_id: verifiedPatientId,
          })
          .select("*")
          .single();
      },

      async update(jobId: string, patch: WorkerJobStatePatch) {
        assertWorkerTableOperationAllowed("document_processing_jobs", "update");
        return rawClient
          .from("document_processing_jobs")
          .update(patch)
          .eq("id", jobId)
          .eq("patient_id", verifiedPatientId)
          .select("*")
          .single();
      },
    },

    candidates: {
      async listByJob(jobId: string) {
        assertWorkerTableOperationAllowed(
          "document_extraction_candidates",
          "select"
        );
        return rawClient
          .from("document_extraction_candidates")
          .select("*")
          .eq("job_id", jobId)
          .eq("patient_id", verifiedPatientId);
      },

      async insertBatch(items) {
        assertWorkerTableOperationAllowed(
          "document_extraction_candidates",
          "insert"
        );
        if (items.length === 0) {
          return { data: [], error: null };
        }
        return rawClient
          .from("document_extraction_candidates")
          .insert(
            items.map((item) => ({
              ...item,
              patient_id: verifiedPatientId,
            }))
          )
          .select("*");
      },
    },
  };
}

export type WorkerGatewayResolution =
  | {
      ok: true;
      gateway: ScopedOcrWorkerGateway;
      source: "injected_worker_client" | "server_env_worker_key";
    }
  | {
      ok: false;
      code: "worker_credentials_missing";
      message: string;
    };

/**
 * Resolves the server-side scoped OCR worker gateway.
 * Returns worker_credentials_missing instead of falling back to an unprivileged client
 * or sandbox mode so persistent database failures are always explicit.
 */
export function resolveScopedOcrWorkerGateway(
  verifiedPatientId: string,
  injectedWorkerClient?: TypedSupabaseClient
): WorkerGatewayResolution {
  assertServerSideExecution();

  if (injectedWorkerClient) {
    return {
      ok: true,
      gateway: createScopedOcrWorkerGateway(
        injectedWorkerClient,
        verifiedPatientId,
        true
      ),
      source: "injected_worker_client",
    };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const workerKey =
    process.env.MEDPASS_OCR_WORKER_SUPABASE_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";

  if (!supabaseUrl || workerKey.length === 0) {
    return {
      ok: false,
      code: "worker_credentials_missing",
      message:
        "Migration 0012 tables are active, but server-side OCR worker credentials (MEDPASS_OCR_WORKER_SUPABASE_KEY) are not configured. Configure a scoped worker credential before running persistent extraction.",
    };
  }

  const workerClient = createClient<Database>(supabaseUrl, workerKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return {
    ok: true,
    gateway: createScopedOcrWorkerGateway(workerClient, verifiedPatientId, true),
    source: "server_env_worker_key",
  };
}
