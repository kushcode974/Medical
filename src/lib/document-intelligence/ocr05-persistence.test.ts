import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalOcrSandbox } from "@/lib/document-intelligence/local-sandbox.store";
import { getSafeDocumentIntelligenceStatus } from "@/lib/document-intelligence/config";
import {
  HeuristicDocumentClassifier,
  MockOcrTextExtractor,
  MockStructuredMedicalExtractor,
} from "@/lib/document-intelligence/providers/mock-ocr.adapter";
import type { DocumentIntelligenceProviderBundle } from "@/lib/document-intelligence/provider-registry";
import {
  assertWorkerTableOperationAllowed,
  BLOCKED_CLINICAL_AND_AUTH_TABLES,
  createScopedOcrWorkerGateway,
  getOcrPersistenceConfig,
  resolveScopedOcrWorkerGateway,
} from "@/lib/document-intelligence/worker-client";
import {
  confirmExtractionCandidate,
  dismissExtractionCandidate,
  getPatientDocumentIntelligenceData,
  processDocumentForPatient,
} from "@/services/document-intelligence.service";
import type {
  Database,
  DocumentExtractionCandidateRow,
  DocumentProcessingJobRow,
} from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

const USER_A = "11111111-1111-4111-8111-111111111111";
const PATIENT_A = "aaaa1111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const PATIENT_B = "bbbb2222-2222-4222-8222-222222222222";
const DOC_A_ID = "cccc1111-1111-4111-8111-111111111111";

function makePdf(lines: string[]): Uint8Array {
  const parts = ["%PDF-1.4\n1 1 obj\n<< /Type /Page >>\nstream\nBT\n"];
  for (const l of lines) {
    parts.push(`(${l}) Tj\n`);
  }
  parts.push("ET\nendstream\nendobj\n%%EOF\n");
  return new TextEncoder().encode(parts.join(""));
}

/**
 * Simulates PostgreSQL with Migration 0012 applied:
 * - Authenticated clients have SELECT-only on jobs/candidates and EXECUTE on confirm/dismiss RPCs
 * - Worker client can INSERT/UPDATE document_processing_jobs & INSERT document_extraction_candidates
 * - Both DB state and clinical records live outside local-sandbox.store (surviving server restart)
 */
class PersistentDatabaseHarness {
  jobs: DocumentProcessingJobRow[] = [];
  candidates: DocumentExtractionCandidateRow[] = [];
  confirmedClinicalRows: Array<{
    patientId: string;
    table: string;
    recordId: string;
    payload: Record<string, unknown>;
    source: string;
    verificationStatus: string;
  }> = [];
  workerTouchedTables: Array<{ table: string; op: string }> = [];
  migrationApplied = true;
  denyWorkerWrites = false;

  private docBytes = makePdf([
    "Laboratory: Persistent Care Diagnostics",
    "Collection Date: 2026-11-18",
    "Hemoglobin | 14.1 | g/dL | 13.0 - 17.0 | Normal",
    "Fasting Blood Glucose | 112 | mg/dL | 70 - 99 | High",
  ]);

  asPatient(userId: string): SupabaseClient<Database> {
    const patientId = userId === USER_A ? PATIENT_A : PATIENT_B;
    return this.buildClient({ role: "authenticated", userId, patientId });
  }

  asWorker(): SupabaseClient<Database> {
    return this.buildClient({
      role: "worker",
      userId: null,
      patientId: null,
    });
  }

  private buildClient(ctx: {
    role: "authenticated" | "worker";
    userId: string | null;
    patientId: string | null;
  }): SupabaseClient<Database> {
    const client = {
      auth: {
        getUser: async () => ({
          data: {
            user: ctx.userId
              ? {
                  id: ctx.userId,
                  email_confirmed_at: "2026-12-01T00:00:00Z",
                }
              : null,
          },
          error: null,
        }),
      },
      storage: {
        from: () => ({
          download: async (path: string) => {
            if (!ctx.userId || !path.startsWith(`${ctx.userId}/`)) {
              return { data: null, error: { message: "RLS denied" } };
            }
            const copy = new Uint8Array(this.docBytes);
            return { data: new Blob([copy.buffer]), error: null };
          },
        }),
      },
      rpc: async (fnName: string, args: Record<string, unknown>) => {
        if (!this.migrationApplied) {
          return {
            data: null,
            error: {
              code: "PGRST202",
              message: `Could not find the function public.${fnName} in the schema cache`,
            },
          };
        }
        if (ctx.role !== "authenticated" || !ctx.patientId) {
          return {
            data: null,
            error: { code: "42501", message: "Authenticated session required." },
          };
        }

        const candId = args.p_candidate_id as string;
        const idx = this.candidates.findIndex((c) => c.id === candId);
        const cand = idx >= 0 ? this.candidates[idx] : null;
        if (!cand || cand.patient_id !== ctx.patientId) {
          return {
            data: null,
            error: {
              code: "42501",
              message:
                "Extraction candidate not found or not owned by authenticated patient.",
            },
          };
        }

        if (cand.review_status !== "pending_review") {
          return {
            data: null,
            error: {
              code: "22023",
              message: `Candidate ${cand.id} is already in terminal status ${cand.review_status}.`,
            },
          };
        }

        if (fnName === "confirm_document_extraction_candidate") {
          const edited = args.p_edited_payload as Record<string, unknown> | null;
          if (cand.uncertainty_reason && !edited) {
            return {
              data: null,
              error: {
                code: "22023",
                message:
                  "Uncertain extracted candidate requires patient edits before confirmation.",
              },
            };
          }

          const nextStatus = edited ? "edited_and_confirmed" : "confirmed";
          const targetTable = "patient_laboratory_results";
          const targetId = crypto.randomUUID();
          const now = new Date().toISOString();

          this.candidates[idx] = {
            ...cand,
            review_status: nextStatus,
            reviewed_at: now,
            target_table: targetTable,
            target_record_id: targetId,
            extracted_payload: edited ?? cand.extracted_payload,
            updated_at: now,
          };

          this.confirmedClinicalRows.push({
            patientId: ctx.patientId,
            table: targetTable,
            recordId: targetId,
            payload: edited ?? cand.extracted_payload,
            source: cand.suggested_provenance_source,
            verificationStatus: "unverified",
          });

          return {
            data: [
              {
                candidate_id: cand.id,
                review_status: nextStatus,
                target_table: targetTable,
                target_record_id: targetId,
              },
            ],
            error: null,
          };
        }

        if (fnName === "dismiss_document_extraction_candidate") {
          const reviewStatus = args.p_review_status as
            | "rejected"
            | "duplicate_skipped";
          const now = new Date().toISOString();
          this.candidates[idx] = {
            ...cand,
            review_status: reviewStatus,
            reviewed_at: now,
            updated_at: now,
          };
          return {
            data: [{ candidate_id: cand.id, review_status: reviewStatus }],
            error: null,
          };
        }

        return { data: [], error: null };
      },
      from: (table: string) => {
        const filters: Array<{ col: string; val: unknown }> = [];
        let action: "select" | "insert" | "update" = "select";
        let insertBody: unknown = null;
        let updatePatch: Record<string, unknown> | null = null;

        const executeList = () => {
          if (ctx.role === "worker") {
            this.workerTouchedTables.push({ table, op: action });
          }

          if (
            (table === "document_processing_jobs" ||
              table === "document_extraction_candidates") &&
            !this.migrationApplied
          ) {
            return {
              data: null,
              error: {
                code: "42P01",
                message: `relation "public.${table}" does not exist`,
              },
            };
          }

          if (action === "select") {
            if (table === "document_processing_jobs") {
              const rows = this.jobs.filter((row) =>
                filters.every(
                  (f) => (row as unknown as Record<string, unknown>)[f.col] === f.val
                )
              );
              const scoped =
                ctx.role === "authenticated"
                  ? rows.filter((r) => r.patient_id === ctx.patientId)
                  : rows;
              return { data: scoped, error: null };
            }
            if (table === "document_extraction_candidates") {
              const rows = this.candidates.filter((row) =>
                filters.every(
                  (f) => (row as unknown as Record<string, unknown>)[f.col] === f.val
                )
              );
              const scoped =
                ctx.role === "authenticated"
                  ? rows.filter((r) => r.patient_id === ctx.patientId)
                  : rows;
              return { data: scoped, error: null };
            }
          }

          if (action === "insert") {
            if (ctx.role === "authenticated" || this.denyWorkerWrites) {
              return {
                data: null,
                error: {
                  code: "42501",
                  message: `permission denied for table ${table}`,
                },
              };
            }
            const now = new Date().toISOString();
            if (table === "document_processing_jobs") {
              const payload = insertBody as Record<string, unknown>;
              const duplicate = this.jobs.find(
                (j) => j.idempotency_key === payload.idempotency_key
              );
              if (duplicate) {
                return {
                  data: null,
                  error: { code: "23505", message: "duplicate key value" },
                };
              }
              const row = {
                id: crypto.randomUUID(),
                classified_category: null,
                classification_confidence: null,
                last_error_code: null,
                last_error_message: null,
                started_at: null,
                completed_at: null,
                created_at: now,
                updated_at: now,
                ...payload,
              } as DocumentProcessingJobRow;
              this.jobs.push(row);
              return { data: [row], error: null };
            }
            if (table === "document_extraction_candidates") {
              const arr = insertBody as Array<Record<string, unknown>>;
              const inserted: DocumentExtractionCandidateRow[] = arr.map((p) => ({
                id: crypto.randomUUID(),
                review_status: "pending_review",
                reviewed_at: null,
                target_table: null,
                target_record_id: null,
                target_record_deleted_at: null,
                target_record_archived_at: null,
                created_at: now,
                updated_at: now,
                ...p,
              } as DocumentExtractionCandidateRow));
              this.candidates.push(...inserted);
              return { data: inserted, error: null };
            }
          }

          if (action === "update") {
            if (ctx.role === "authenticated" || this.denyWorkerWrites) {
              return {
                data: null,
                error: {
                  code: "42501",
                  message: `permission denied for table ${table}`,
                },
              };
            }
            if (table === "document_processing_jobs" && updatePatch) {
              const updatedRows: DocumentProcessingJobRow[] = [];
              this.jobs = this.jobs.map((row) => {
                const match = filters.every(
                  (f) => (row as unknown as Record<string, unknown>)[f.col] === f.val
                );
                if (!match) return row;
                const next = {
                  ...row,
                  ...updatePatch,
                  updated_at: new Date().toISOString(),
                } as DocumentProcessingJobRow;
                updatedRows.push(next);
                return next;
              });
              return { data: updatedRows, error: null };
            }
          }

          return { data: [], error: null };
        };

        const query: Record<string, unknown> = {
          select: () => query,
          eq: (col: string, val: unknown) => {
            filters.push({ col, val });
            return query;
          },
          order: () => query,
          limit: () => query,
          insert: (body: unknown) => {
            action = "insert";
            insertBody = body;
            return query;
          },
          update: (patch: Record<string, unknown>) => {
            action = "update";
            updatePatch = patch;
            return query;
          },
          then: (
            onFulfilled: (v: { data: unknown; error: unknown }) => unknown,
            onRejected?: (r: unknown) => unknown
          ) => Promise.resolve(executeList()).then(onFulfilled, onRejected),
          maybeSingle: async () => {
            if (table === "patient_profiles") {
              return {
                data: ctx.userId
                  ? {
                      id: ctx.patientId,
                      user_id: ctx.userId,
                      first_name: "Test",
                      last_name: "Patient",
                    }
                  : null,
                error: null,
              };
            }
            if (table === "medical_documents") {
              const idFilter = filters.find((f) => f.col === "id")?.val;
              const pidFilter = filters.find((f) => f.col === "patient_id")?.val;
              if (
                idFilter === DOC_A_ID &&
                ctx.patientId === PATIENT_A &&
                pidFilter === PATIENT_A
              ) {
                return {
                  data: {
                    id: DOC_A_ID,
                    patient_id: PATIENT_A,
                    title: "Persistent Lab Panel",
                    category: "laboratory_reports",
                    original_filename: "lab-panel.pdf",
                    storage_path: `${USER_A}/2026-12/lab-panel.pdf`,
                    mime_type: "application/pdf",
                    file_size: this.docBytes.byteLength,
                    document_date: "2026-11-18",
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            }
            const res = executeList();
            if (res.error) return { data: null, error: res.error };
            return {
              data: Array.isArray(res.data) ? (res.data[0] ?? null) : null,
              error: null,
            };
          },
          single: async () => {
            const res = executeList();
            if (res.error) return { data: null, error: res.error };
            const first = Array.isArray(res.data) ? res.data[0] : null;
            if (!first) {
              return { data: null, error: { code: "PGRST116", message: "No rows" } };
            }
            return { data: first, error: null };
          },
        };

        return query;
      },
    };

    return client as unknown as SupabaseClient<Database>;
  }
}

describe("OCR-05 Persistent Database & Scoped Worker Integration", () => {
  let db: PersistentDatabaseHarness;

  beforeEach(() => {
    clearLocalOcrSandbox();
    vi.unstubAllEnvs();
    db = new PersistentDatabaseHarness();
  });

  afterEach(() => {
    clearLocalOcrSandbox();
    vi.unstubAllEnvs();
  });

  it("enforces least-privilege table firewall and patient scoping on OCR worker gateway", async () => {
    for (const blockedTable of BLOCKED_CLINICAL_AND_AUTH_TABLES) {
      expect(() =>
        assertWorkerTableOperationAllowed(blockedTable, "select")
      ).toThrow(/table firewall/i);
      expect(() =>
        assertWorkerTableOperationAllowed(blockedTable, "insert")
      ).toThrow(/table firewall/i);
      expect(() =>
        assertWorkerTableOperationAllowed(blockedTable, "update")
      ).toThrow(/table firewall/i);
    }

    expect(() =>
      assertWorkerTableOperationAllowed("document_processing_jobs", "delete")
    ).toThrow(/table firewall/i);
    expect(() =>
      assertWorkerTableOperationAllowed("document_extraction_candidates", "update")
    ).toThrow(/table firewall/i);

    const gateway = createScopedOcrWorkerGateway(db.asWorker(), PATIENT_A);
    // Even if untrusted properties were spread into payload, patient_id is forced to PATIENT_A
    const created = await gateway.jobs.create({
      document_id: DOC_A_ID,
      file_sha256: "a".repeat(64),
      provider: "google_document_ai",
      pipeline_version: "v1",
      status: "queued",
      idempotency_key: "scoped-key-1",
      ...({ patient_id: PATIENT_B } as Record<string, unknown>),
    } as never);
    expect(created.error).toBeNull();
    expect(created.data?.patient_id).toBe(PATIENT_A);
  });

  it("persists jobs, retries without duplicate candidates, confirms/dismisses via RPCs, and survives server restart", async () => {
    const patientA = db.asPatient(USER_A);
    const workerClient = db.asWorker();

    // Fail attempt 1, recover on attempt 2 -> verify persistent DB retry & idempotency
    let shouldFail = true;
    const flakyBundle: DocumentIntelligenceProviderBundle = {
      ocrExtractor: {
        providerId: "google_document_ai",
        label: "Mock Flaky Persistent OCR",
        async extractTextAndLayout(input) {
          if (shouldFail) {
            shouldFail = false;
            throw new Error("Simulated transient network hiccup");
          }
          return new MockOcrTextExtractor().extractTextAndLayout(input);
        },
      },
      classifier: new HeuristicDocumentClassifier(),
      structuredExtractor: new MockStructuredMedicalExtractor(),
      status: getSafeDocumentIntelligenceStatus(),
    };

    const failRun = await processDocumentForPatient(patientA, {
      documentId: DOC_A_ID,
      expectedUserId: USER_A,
      workerSupabaseClient: workerClient,
      providers: flakyBundle,
    });
    expect(failRun.ok).toBe(false);
    expect(db.jobs).toHaveLength(1);
    expect(db.jobs[0]?.status).toBe("failed");
    expect(db.jobs[0]?.attempt_count).toBe(1);

    const successRun = await processDocumentForPatient(patientA, {
      documentId: DOC_A_ID,
      expectedUserId: USER_A,
      workerSupabaseClient: workerClient,
      providers: flakyBundle,
      skipRetryBackoffForTest: true,
    });
    expect(successRun.ok).toBe(true);
    if (!successRun.ok) return;

    expect(successRun.data.storageMode).toBe("migration_0012");
    expect(successRun.data.job.status).toBe("succeeded");
    expect(successRun.data.job.attempt_count).toBe(2);
    expect(db.candidates.length).toBeGreaterThanOrEqual(2);

    // Verify worker NEVER touched any clinical table
    for (const touched of db.workerTouchedTables) {
      expect([
        "document_processing_jobs",
        "document_extraction_candidates",
      ]).toContain(touched.table);
    }

    // Repeated call returns idempotent DB records without new inserts
    const countBeforeRepeat = db.candidates.length;
    const repeatRun = await processDocumentForPatient(patientA, {
      documentId: DOC_A_ID,
      expectedUserId: USER_A,
      workerSupabaseClient: workerClient,
    });
    expect(repeatRun.ok).toBe(true);
    expect(db.candidates).toHaveLength(countBeforeRepeat);

    const labs = successRun.data.candidates.filter(
      (c) => c.candidate_type === "lab_result"
    );
    expect(labs).toHaveLength(2);

    // Patient A confirms lab 0 and dismisses lab 1 strictly via Migration 0012 RPCs
    const confirmed = await confirmExtractionCandidate(patientA, {
      candidateId: labs[0]!.id,
      expectedUserId: USER_A,
    });
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.data.storageMode).toBe("migration_0012");
      expect(confirmed.data.persistedToClinicalTable).toBe(true);
      expect(confirmed.data.targetTable).toBe("patient_laboratory_results");
    }
    expect(db.confirmedClinicalRows).toHaveLength(1);
    expect(db.confirmedClinicalRows[0]?.verificationStatus).toBe("unverified");

    const dismissed = await dismissExtractionCandidate(patientA, {
      candidateId: labs[1]!.id,
      reviewStatus: "duplicate_skipped",
      expectedUserId: USER_A,
    });
    expect(dismissed.ok).toBe(true);
    if (dismissed.ok) {
      expect(dismissed.data.storageMode).toBe("migration_0012");
      expect(dismissed.data.reviewStatus).toBe("duplicate_skipped");
    }

    // Cross-patient isolation on persistent DB + RPCs
    const patientB = db.asPatient(USER_B);
    const readB = await getPatientDocumentIntelligenceData(patientB, USER_B);
    expect(readB.ok).toBe(true);
    if (readB.ok) {
      expect(readB.data.storageMode).toBe("migration_0012");
      expect(readB.data.jobs).toHaveLength(0);
      expect(readB.data.candidates).toHaveLength(0);
    }

    const crossDismiss = await dismissExtractionCandidate(patientB, {
      candidateId: labs[0]!.id,
      expectedUserId: USER_B,
    });
    expect(crossDismiss.ok).toBe(false);
    if (!crossDismiss.ok) {
      expect(crossDismiss.error.code).toBe("ownership_failure");
    }

    // Simulate complete server restart: in-memory sandbox wipe does NOT affect DB persistence
    clearLocalOcrSandbox();
    const afterRestart = await getPatientDocumentIntelligenceData(
      patientA,
      USER_A
    );
    expect(afterRestart.ok).toBe(true);
    if (afterRestart.ok) {
      expect(afterRestart.data.storageMode).toBe("migration_0012");
      expect(afterRestart.data.jobs).toHaveLength(1);
      expect(afterRestart.data.candidates.length).toBeGreaterThanOrEqual(2);
      const persistedConfirmed = afterRestart.data.candidates.find(
        (c) => c.id === labs[0]!.id
      );
      expect(persistedConfirmed?.review_status).toBe("confirmed");
      expect(persistedConfirmed?.target_record_id).toBe(
        db.confirmedClinicalRows[0]?.recordId
      );
    }
  });

  it("never falls back to sandbox when persistent DB permissions, worker keys, or schema fail", async () => {
    const patientA = db.asPatient(USER_A);

    // Case 1: Migration 0012 tables exist, but no scoped worker key configured -> worker_credentials_missing
    const noWorker = await processDocumentForPatient(patientA, {
      documentId: DOC_A_ID,
      expectedUserId: USER_A,
    });
    expect(noWorker.ok).toBe(false);
    if (!noWorker.ok) {
      expect(noWorker.error.code).toBe("worker_credentials_missing");
    }

    // Case 2: Worker client denied write permission (42501) -> worker_permission_denied (NO sandbox fallback)
    db.denyWorkerWrites = true;
    const permDenied = await processDocumentForPatient(patientA, {
      documentId: DOC_A_ID,
      expectedUserId: USER_A,
      workerSupabaseClient: db.asWorker(),
    });
    expect(permDenied.ok).toBe(false);
    if (!permDenied.ok) {
      expect(permDenied.error.code).toBe("worker_permission_denied");
    }

    // Case 3: Persistent mode strictly required while Migration 0012 is missing (42P01) -> schema_not_migrated
    db.migrationApplied = false;
    vi.stubEnv("MEDPASS_OCR_PERSISTENCE_MODE", "persistent");
    expect(getOcrPersistenceConfig().mode).toBe("persistent");

    const readMissing = await getPatientDocumentIntelligenceData(patientA, USER_A);
    expect(readMissing.ok).toBe(false);
    if (!readMissing.ok) {
      expect(readMissing.error.code).toBe("schema_not_migrated");
    }

    const procMissing = await processDocumentForPatient(patientA, {
      documentId: DOC_A_ID,
      expectedUserId: USER_A,
      workerSupabaseClient: db.asWorker(),
    });
    expect(procMissing.ok).toBe(false);
    if (!procMissing.ok) {
      expect(procMissing.error.code).toBe("schema_not_migrated");
    }

    const confirmMissing = await confirmExtractionCandidate(patientA, {
      candidateId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      expectedUserId: USER_A,
    });
    expect(confirmMissing.ok).toBe(false);
    if (!confirmMissing.ok) {
      expect(confirmMissing.error.code).toBe("schema_not_migrated");
    }

    const dismissMissing = await dismissExtractionCandidate(patientA, {
      candidateId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      expectedUserId: USER_A,
    });
    expect(dismissMissing.ok).toBe(false);
    if (!dismissMissing.ok) {
      expect(dismissMissing.error.code).toBe("schema_not_migrated");
    }

    // Case 4: Server-env worker credential detection never exposes credentials in safe status
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://cjolbaibnzrwwzccnmxn.supabase.co");
    vi.stubEnv("MEDPASS_OCR_WORKER_SUPABASE_KEY", "super-secret-worker-token-value");
    const statusJson = JSON.stringify(getSafeDocumentIntelligenceStatus());
    expect(statusJson).toContain('"workerConfigured":true');
    expect(statusJson).not.toContain("super-secret-worker-token-value");

    const resolvedFromEnv = resolveScopedOcrWorkerGateway(PATIENT_A);
    expect(resolvedFromEnv.ok).toBe(true);
    if (resolvedFromEnv.ok) {
      expect(resolvedFromEnv.source).toBe("server_env_worker_key");
    }
  });
});
