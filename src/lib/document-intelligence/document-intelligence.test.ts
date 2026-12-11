import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getDocumentIntelligenceConfig,
  getSafeDocumentIntelligenceStatus,
} from "@/lib/document-intelligence/config";
import { clearLocalOcrSandbox } from "@/lib/document-intelligence/local-sandbox.store";
import { resolveDocumentIntelligenceProviders } from "@/lib/document-intelligence/provider-registry";
import {
  HeuristicDocumentClassifier,
  MockOcrTextExtractor,
  MockStructuredMedicalExtractor,
} from "@/lib/document-intelligence/providers/mock-ocr.adapter";
import type {
  DocumentIntelligenceProviderBundle,
} from "@/lib/document-intelligence/provider-registry";
import {
  validateCandidatePayload,
  validateExtractionBatchResponse,
} from "@/lib/validations/document-intelligence";
import {
  calculateRetryBackoffMs,
  confirmExtractionCandidate,
  dismissExtractionCandidate,
  getPatientDocumentIntelligenceData,
  processDocumentForPatient,
  summarizeDocumentExtractionCounts,
} from "@/services/document-intelligence.service";
import type { Database, DocumentCategory } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

const PATIENT_A_USER_ID = "11111111-1111-4111-8111-111111111111";
const PATIENT_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PATIENT_B_USER_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_B_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const DOC_A_LAB_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const DOC_A_RX_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";
const DOC_A_DISCHARGE_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";
const DOC_A_CORRUPT_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc4";
const DOC_A_UNSUPPORTED_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc5";
const DOC_A_OVERSIZED_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc6";

interface MockDocumentRecord {
  id: string;
  patient_id: string;
  title: string;
  category: DocumentCategory;
  original_filename: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  document_date: string | null;
  bytes: Uint8Array;
}

function makePdfLiteralBytes(lines: string[], extraPages = 1): Uint8Array {
  const parts = ["%PDF-1.4\n"];
  for (let p = 1; p <= extraPages; p += 1) {
    parts.push(`1 ${p} obj\n<< /Type /Page >>\nstream\nBT\n`);
    if (p === 1) {
      for (const line of lines) {
        parts.push(`(${line}) Tj\n`);
      }
    } else {
      parts.push(`(Page ${p} continuation notes) Tj\n`);
    }
    parts.push("ET\nendstream\nendobj\n");
  }
  parts.push("%%EOF");
  return new TextEncoder().encode(parts.join(""));
}

function createFakeSupabaseClient(options: {
  activeUserId: string;
  documents: MockDocumentRecord[];
  migration0012Applied?: boolean;
  clinicalTableWriteSpy?: (table: string) => void;
  rpcHandler?: (
    fnName: string,
    args: Record<string, unknown>
  ) => { data: unknown; error: unknown };
}): SupabaseClient<Database> {
  const migrationApplied = options.migration0012Applied ?? false;
  const patientIdForUser =
    options.activeUserId === PATIENT_A_USER_ID ? PATIENT_A_ID : PATIENT_B_ID;

  const client = {
    auth: {
      getUser: async () => ({
        data: {
          user: {
            id: options.activeUserId,
            email_confirmed_at: "2026-12-01T00:00:00Z",
          },
        },
        error: null,
      }),
    },
    storage: {
      from: () => ({
        download: async (storagePath: string) => {
          const doc = options.documents.find(
            (d) =>
              d.storage_path === storagePath &&
              d.patient_id === patientIdForUser
          );
          if (!doc) {
            return { data: null, error: { message: "Object not found" } };
          }
          const copy = new Uint8Array(doc.bytes);
          return {
            data: new Blob([copy.buffer]),
            error: null,
          };
        },
      }),
    },
    rpc: async (fnName: string, args: Record<string, unknown>) => {
      if (options.rpcHandler) {
        return options.rpcHandler(fnName, args);
      }
      if (!migrationApplied) {
        return {
          data: null,
          error: {
            code: "PGRST202",
            message: `Could not find the function public.${fnName} in the schema cache`,
          },
        };
      }
      return { data: [], error: null };
    },
    from: (table: string) => {
      const filters: Array<{ col: string; val: unknown }> = [];

      const resolveCollection = () => {
        if (
          (table === "document_processing_jobs" ||
            table === "document_extraction_candidates") &&
          !migrationApplied
        ) {
          return {
            data: null,
            error: {
              code: "42P01",
              message: `relation "public.${table}" does not exist`,
            },
          };
        }
        return { data: [], error: null };
      };

      const buildQuery = () => {
        const query = {
          select: () => query,
          eq: (col: string, val: unknown) => {
            filters.push({ col, val });
            return query;
          },
          order: () => query,
          limit: () => query,
          then: (
            onFulfilled: (value: { data: unknown; error: unknown }) => unknown,
            onRejected?: (reason: unknown) => unknown
          ) => Promise.resolve(resolveCollection()).then(onFulfilled, onRejected),
          maybeSingle: async () => {
          if (table === "patient_profiles") {
            const matched =
              options.activeUserId === PATIENT_A_USER_ID
                ? {
                    id: PATIENT_A_ID,
                    user_id: PATIENT_A_USER_ID,
                    first_name: "Aarav",
                    last_name: "Mehta",
                  }
                : {
                    id: PATIENT_B_ID,
                    user_id: PATIENT_B_USER_ID,
                    first_name: "Kush",
                    last_name: "Pandya",
                  };
            return { data: matched, error: null };
          }

          if (table === "medical_documents") {
            const idFilter = filters.find((f) => f.col === "id")?.val;
            const pidFilter = filters.find((f) => f.col === "patient_id")?.val;
            const matched =
              options.documents.find(
                (d) =>
                  d.id === idFilter &&
                  d.patient_id === (pidFilter ?? patientIdForUser)
              ) ?? null;
            return { data: matched, error: null };
          }

          if (table === "medical_document_versions") {
            return { data: null, error: null };
          }

          if (
            table === "document_processing_jobs" ||
            table === "document_extraction_candidates"
          ) {
            if (!migrationApplied) {
              return {
                data: null,
                error: {
                  code: "42P01",
                  message: `relation "public.${table}" does not exist`,
                },
              };
            }
            return { data: null, error: null };
          }

          return { data: null, error: null };
        },
          insert: () => {
            options.clinicalTableWriteSpy?.(table);
            return query;
          },
          update: () => {
            options.clinicalTableWriteSpy?.(table);
            return query;
          },
          single: async () => ({
            data: null,
            error: { code: "42501", message: "Permission denied" },
          }),
        };
        return query;
      };

      return buildQuery();
    },
  };

  return client as unknown as SupabaseClient<Database>;
}

const SAMPLE_DOCS: MockDocumentRecord[] = [
  {
    id: DOC_A_LAB_ID,
    patient_id: PATIENT_A_ID,
    title: "Complete Metabolic & Lipid Report",
    category: "laboratory_reports",
    original_filename: "metabolic-lipid-report.pdf",
    storage_path: `${PATIENT_A_USER_ID}/2026-12/lab.pdf`,
    mime_type: "application/pdf",
    file_size: 4096,
    document_date: "2026-11-10",
    bytes: makePdfLiteralBytes([
      "Diagnostic Laboratory Report - Metropolis Labs",
      "Collection Date: 2026-11-10",
      "Hemoglobin A1c: 6.8 % Reference Range: 4.0 - 5.6 % High",
      "LDL Cholesterol: 142 mg/dL Reference Range: 0 - 100 mg/dL High",
      "BP: 128/82 mmHg Heart Rate: 74 bpm",
    ]),
  },
  {
    id: DOC_A_RX_ID,
    patient_id: PATIENT_A_ID,
    title: "Blurred Outpatient Prescription",
    category: "prescriptions",
    original_filename: "rx-outpatient-scan.png",
    storage_path: `${PATIENT_A_USER_ID}/2026-12/rx.png`,
    mime_type: "image/png",
    file_size: 2048,
    document_date: "2026-11-14",
    bytes: new TextEncoder().encode(
      [
        "Dr. S. Kulkarni Clinic Prescription",
        "Date: 2026-11-14",
        "Rx Metformin 500 mg tablet once daily after dinner",
        "Rx Atorvastatin ?? mg unclear handwritten frequency ??",
      ].join("\n")
    ),
  },
  {
    id: DOC_A_DISCHARGE_ID,
    patient_id: PATIENT_A_ID,
    title: "Hospital Discharge Summary",
    category: "discharge_summaries",
    original_filename: "city-hospital-discharge.pdf",
    storage_path: `${PATIENT_A_USER_ID}/2026-12/discharge.pdf`,
    mime_type: "application/pdf",
    file_size: 8192,
    document_date: "2026-10-05",
    bytes: makePdfLiteralBytes(
      [
        "City Care Hospital Discharge Summary",
        "Admission Date: 2026-10-01 Discharge Date: 2026-10-05",
        "Attending: Dr. N. Rao, MD",
        "Diagnosis: Acute bronchitis and Hypertension",
        "Allergy: Penicillin \\(Rash\\)",
        "BP: 132/84 mmHg Weight: 71.5 kg",
        "Rx Amoxicillin 500 mg oral capsule twice daily",
      ],
      2
    ),
  },
  {
    id: DOC_A_CORRUPT_ID,
    patient_id: PATIENT_A_ID,
    title: "Smudged Scan",
    category: "other",
    original_filename: "smudged-photo.webp",
    storage_path: `${PATIENT_A_USER_ID}/2026-12/corrupt.webp`,
    mime_type: "image/webp",
    file_size: 512,
    document_date: null,
    bytes: new TextEncoder().encode("blank page blurry image unreadable scan"),
  },
  {
    id: DOC_A_UNSUPPORTED_ID,
    patient_id: PATIENT_A_ID,
    title: "Unsupported Format",
    category: "other",
    original_filename: "animation.gif",
    storage_path: `${PATIENT_A_USER_ID}/2026-12/bad.gif`,
    mime_type: "image/gif",
    file_size: 1024,
    document_date: null,
    bytes: new TextEncoder().encode("GIF89a..."),
  },
  {
    id: DOC_A_OVERSIZED_ID,
    patient_id: PATIENT_A_ID,
    title: "Oversized Scan",
    category: "imaging_reports",
    original_filename: "huge-scan.jpeg",
    storage_path: `${PATIENT_A_USER_ID}/2026-12/huge.jpeg`,
    mime_type: "image/jpeg",
    file_size: 12 * 1024 * 1024,
    document_date: null,
    bytes: new Uint8Array(64),
  },
];

describe("OCR-03 Document Intelligence Provider Layer & Processing Worker", () => {
  beforeEach(() => {
    clearLocalOcrSandbox();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    clearLocalOcrSandbox();
    vi.unstubAllEnvs();
  });

  it("defaults to mock mode and keeps cloud providers disabled without explicit opt-in", () => {
    const defaultCfg = getDocumentIntelligenceConfig();
    expect(defaultCfg.mode).toBe("mock");
    expect(defaultCfg.allowCloudProcessing).toBe(false);

    vi.stubEnv("MEDPASS_OCR_MODE", "google_cloud");
    vi.stubEnv("GOOGLE_CLOUD_PROJECT_ID", "demo-proj");
    vi.stubEnv("DOCUMENT_AI_PROCESSOR_ID", "demo-proc");
    vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS_JSON", '{"client_email":"a@b"}');
    // Intentionally omit MEDPASS_ALLOW_CLOUD_OCR=true

    const bundle = resolveDocumentIntelligenceProviders();
    expect(bundle.status.usesMockProviders).toBe(true);
    expect(bundle.status.cloudProcessingApproved).toBe(false);
    expect(bundle.status.missingRequirements.length).toBeGreaterThan(0);

    const safeStatusJson = JSON.stringify(getSafeDocumentIntelligenceStatus());
    expect(safeStatusJson).not.toContain("client_email");
  });

  it("classifies documents across all supported medical document categories", async () => {
    const classifier = new HeuristicDocumentClassifier();

    const cases: Array<{
      filename: string;
      text: string;
      expected: DocumentCategory;
    }> = [
      {
        filename: "blood-panel.pdf",
        text: "Laboratory Diagnostic Report Hemoglobin A1c Reference Range mg/dL",
        expected: "laboratory_reports",
      },
      {
        filename: "rx.png",
        text: "Outpatient Prescription Rx Metformin 500 mg tablet twice daily",
        expected: "prescriptions",
      },
      {
        filename: "consult.pdf",
        text: "Cardiology Outpatient Consultation Note Chief Complaint Follow-up",
        expected: "consultation_reports",
      },
      {
        filename: "hospital.pdf",
        text: "Inpatient Discharge Summary Admission Date Discharge Date Hospital Course",
        expected: "discharge_summaries",
      },
      {
        filename: "xray.jpg",
        text: "Radiology Report Chest X-Ray Impression Ultrasound Findings",
        expected: "imaging_reports",
      },
      {
        filename: "fitness.pdf",
        text: "Medical Certificate Fit for duty immunization vaccination certificate",
        expected: "medical_history_documents",
      },
      {
        filename: "note.pdf",
        text: "General receipt front desk reference slip",
        expected: "other",
      },
    ];

    for (const item of cases) {
      const result = await classifier.classifyDocument({
        originalFilename: item.filename,
        fullText: item.text,
        blocks: [],
      });
      expect(result.category).toBe(item.expected);
    }
  });

  it("validates all 7 candidate types, enforces safety defaults, and drops malformed payloads", () => {
    const batch = validateExtractionBatchResponse(
      [
        {
          candidateType: "lab_result",
          payload: {
            test_name: "HbA1c",
            test_category: "metabolic_endocrine",
            result_type: "numeric",
            numeric_value: 6.8,
            unit: "%",
            reference_range_low: 4.0,
            reference_range_high: 5.6,
            abnormal_flag: "high",
            result_date: "2026-11-10",
            laboratory_name: "Metropolis Labs",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: { x: 0.1, y: 0.2, width: 0.5, height: 0.05 },
          sourceExcerpt: "Hemoglobin A1c 6.8 %",
          extractionConfidence: 0.94,
          uncertaintyReason: null,
          suggestedProvenanceSource: "laboratory_report",
        },
        {
          candidateType: "medication",
          payload: {
            medication_name: "Metformin",
            dosage_amount: "500",
            dosage_unit: "mg",
            route: "oral",
            frequency: "once daily",
            status: "active", // Must be sanitized to "prescribed" in extracted mode
            start_date: "2026-11-14",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: "Metformin 500 mg once daily",
          extractionConfidence: 0.89,
          uncertaintyReason: null,
          suggestedProvenanceSource: "imported_document",
        },
        {
          candidateType: "allergy",
          payload: {
            allergen_name: "Penicillin",
            allergen_category: "medication",
            reaction_type: "allergic_reaction",
            severity: "moderate",
            status: "confirmed_allergy", // Must downgrade to under_investigation
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: "Allergy: Penicillin",
          extractionConfidence: 0.85,
          uncertaintyReason: null,
          suggestedProvenanceSource: "hospital_record",
        },
        {
          candidateType: "condition",
          payload: {
            condition_name: "Hypertension",
            status: "active",
            diagnosis_date: "2026-10-01",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: "Hypertension",
          extractionConfidence: 0.88,
          uncertaintyReason: null,
          suggestedProvenanceSource: "hospital_record",
        },
        {
          candidateType: "encounter",
          payload: {
            title: "Inpatient Discharge",
            encounter_type: "hospital_discharge",
            encounter_date: "2026-10-05",
            facility_name: "City Care Hospital",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: "City Care Hospital",
          extractionConfidence: 0.9,
          uncertaintyReason: null,
          suggestedProvenanceSource: "hospital_record",
        },
        {
          candidateType: "measurement",
          payload: {
            measurement_type: "blood_pressure",
            numeric_value: 128,
            secondary_value: 82,
            unit: "mmHg",
            measured_at: "2026-11-10T09:30:00Z",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: "BP: 128/82 mmHg",
          extractionConfidence: 0.92,
          uncertaintyReason: null,
          suggestedProvenanceSource: "imported_document",
        },
        {
          candidateType: "document_metadata",
          payload: {
            category: "discharge_summaries",
            document_date: "2026-10-05",
            issuing_organization: "City Care Hospital",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: "City Care Hospital",
          extractionConfidence: 0.91,
          uncertaintyReason: null,
          suggestedProvenanceSource: "hospital_record",
        },
        // Malformed items below should be rejected cleanly without inventing values
        {
          candidateType: "lab_result",
          payload: {
            test_name: "Broken Range",
            result_type: "numeric",
            numeric_value: 5,
            reference_range_low: 10,
            reference_range_high: 2,
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: null,
          extractionConfidence: 0.5,
          uncertaintyReason: null,
          suggestedProvenanceSource: "imported_document",
        },
        {
          candidateType: "measurement",
          payload: {
            measurement_type: "weight",
            numeric_value: 70,
            unit: "stones",
            measured_at: "2026-11-10T09:30:00Z",
          },
          sourcePageNumber: 1,
          sourceBoundingBox: null,
          sourceExcerpt: null,
          extractionConfidence: 0.4,
          uncertaintyReason: null,
          suggestedProvenanceSource: "imported_document",
        },
      ],
      "2026-11-10"
    );

    expect(batch.validCandidates).toHaveLength(7);
    expect(batch.rejectedItemsCount).toBe(2);

    const medCand = batch.validCandidates.find(
      (c) => c.candidateType === "medication"
    );
    expect(medCand?.extractedPayload.status).toBe("prescribed");

    const allergyCand = batch.validCandidates.find(
      (c) => c.candidateType === "allergy"
    );
    expect(allergyCand?.extractedPayload.reaction_type).toBe(
      "suspected_allergy"
    );
    expect(allergyCand?.extractedPayload.status).toBe("under_investigation");

    // Future date rejection
    const futureCheck = validateCandidatePayload(
      "lab_result",
      {
        test_name: "TSH",
        result_type: "numeric",
        numeric_value: 2.5,
        result_date: "2099-01-01",
      },
      { mode: "unedited_confirm" }
    );
    expect(futureCheck.ok).toBe(false);
  });

  it("extracts synthetic PDF labs + multi-page discharge summary without touching clinical tables", async () => {
    const writtenTables: string[] = [];
    const supabase = createFakeSupabaseClient({
      activeUserId: PATIENT_A_USER_ID,
      documents: SAMPLE_DOCS,
      clinicalTableWriteSpy: (tbl) => writtenTables.push(tbl),
    });

    const labOutcome = await processDocumentForPatient(supabase, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(labOutcome.ok).toBe(true);
    if (!labOutcome.ok) return;

    expect(labOutcome.data.storageMode).toBe("local_sandbox_migration_0012_pending");
    expect(labOutcome.data.job.status).toBe("succeeded");
    expect(labOutcome.data.classifiedCategory).toBe("laboratory_reports");
    expect(labOutcome.data.candidates.length).toBeGreaterThanOrEqual(3);

    // Idempotent duplicate trigger produces zero new candidates
    const repeatOutcome = await processDocumentForPatient(supabase, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(repeatOutcome.ok).toBe(true);
    if (repeatOutcome.ok) {
      expect(repeatOutcome.data.job.id).toBe(labOutcome.data.job.id);
      expect(repeatOutcome.data.candidates).toHaveLength(
        labOutcome.data.candidates.length
      );
    }

    // Multi-page discharge summary yields multiple structured candidate types
    const dischargeOutcome = await processDocumentForPatient(supabase, {
      documentId: DOC_A_DISCHARGE_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(dischargeOutcome.ok).toBe(true);
    if (dischargeOutcome.ok) {
      const types = new Set(
        dischargeOutcome.data.candidates.map((c) => c.candidate_type)
      );
      expect(types.has("encounter")).toBe(true);
      expect(types.has("condition")).toBe(true);
      expect(types.has("allergy")).toBe(true);
      expect(types.has("medication")).toBe(true);
      expect(dischargeOutcome.data.job.attempt_count).toBe(1);
    }

    // Worker NEVER wrote directly to clinical tables
    const clinicalTargets = new Set([
      "patient_laboratory_results",
      "patient_measurements",
      "patient_medications",
      "medical_encounters",
      "medical_conditions",
      "patient_allergies",
    ]);
    for (const tbl of writtenTables) {
      expect(clinicalTargets.has(tbl)).toBe(false);
    }
  });

  it("handles uncertain extractions, corrupted images, unsupported formats, and oversized files", async () => {
    const supabase = createFakeSupabaseClient({
      activeUserId: PATIENT_A_USER_ID,
      documents: SAMPLE_DOCS,
    });

    // Prescription with uncertain dosage blocks unedited confirmation until patient fixes it
    const rxOutcome = await processDocumentForPatient(supabase, {
      documentId: DOC_A_RX_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(rxOutcome.ok).toBe(true);
    if (!rxOutcome.ok) return;

    const uncertainMed = rxOutcome.data.candidates.find(
      (c) =>
        c.candidate_type === "medication" && c.uncertainty_reason !== null
    );
    expect(uncertainMed).toBeDefined();
    if (uncertainMed) {
      const blocked = await confirmExtractionCandidate(supabase, {
        candidateId: uncertainMed.id,
        expectedUserId: PATIENT_A_USER_ID,
      });
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) {
        expect(blocked.error.code).toBe("confirmation_rejected");
      }

      const fixed = await confirmExtractionCandidate(supabase, {
        candidateId: uncertainMed.id,
        expectedUserId: PATIENT_A_USER_ID,
        editedPayload: {
          ...uncertainMed.extracted_payload,
          dosage_amount: "10",
          dosage_unit: "mg",
          frequency: "at bedtime",
          status: "prescribed",
        },
      });
      expect(fixed.ok).toBe(true);
      if (fixed.ok) {
        expect(fixed.data.reviewStatus).toBe("edited_and_confirmed");
      }
    }

    // Corrupt / unreadable scan transitions cleanly to needs_manual_entry
    const corruptOutcome = await processDocumentForPatient(supabase, {
      documentId: DOC_A_CORRUPT_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(corruptOutcome.ok).toBe(true);
    if (corruptOutcome.ok) {
      expect(corruptOutcome.data.job.status).toBe("needs_manual_entry");
      expect(corruptOutcome.data.candidates).toHaveLength(0);
    }

    // Unsupported MIME type rejection
    const badFormat = await processDocumentForPatient(supabase, {
      documentId: DOC_A_UNSUPPORTED_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.error.code).toBe("unsupported_file_format");
    }

    // Oversized file rejection (> 10 MB)
    const oversized = await processDocumentForPatient(supabase, {
      documentId: DOC_A_OVERSIZED_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error.code).toBe("file_too_large");
    }
  });

  it("enforces backoff, max retry limit, timeout protection, and duplicate-free recovery", async () => {
    expect(calculateRetryBackoffMs(1)).toBe(5000);
    expect(calculateRetryBackoffMs(2)).toBe(20000);

    const supabase = createFakeSupabaseClient({
      activeUserId: PATIENT_A_USER_ID,
      documents: SAMPLE_DOCS,
    });

    let failTimes = 1;
    const flakyBundle: DocumentIntelligenceProviderBundle = {
      ocrExtractor: {
        providerId: "google_document_ai",
        label: "Flaky Test OCR",
        async extractTextAndLayout(input) {
          if (failTimes > 0) {
            failTimes -= 1;
            throw new Error("Simulated transient OCR outage secret=xyz");
          }
          return new MockOcrTextExtractor().extractTextAndLayout(input);
        },
      },
      classifier: new HeuristicDocumentClassifier(),
      structuredExtractor: new MockStructuredMedicalExtractor(),
      status: getSafeDocumentIntelligenceStatus(),
    };

    const firstTry = await processDocumentForPatient(supabase, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
      providers: flakyBundle,
    });
    expect(firstTry.ok).toBe(false);
    if (!firstTry.ok) {
      expect(firstTry.error.code).toBe("processing_failure");
      expect(firstTry.error.message).not.toContain("secret=xyz");
    }

    // Immediate retry before backoff window is blocked cleanly
    const immediateRetry = await processDocumentForPatient(supabase, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
      providers: flakyBundle,
    });
    expect(immediateRetry.ok).toBe(false);
    if (!immediateRetry.ok) {
      expect(immediateRetry.error.code).toBe("retry_backoff_active");
    }

    // Retry once backoff elapses succeeds with attempt_count = 2 and zero duplicate candidates
    const recovered = await processDocumentForPatient(supabase, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
      providers: flakyBundle,
      skipRetryBackoffForTest: true,
    });
    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.data.job.attempt_count).toBe(2);
      expect(recovered.data.job.status).toBe("succeeded");
    }

    // Timeout enforcement on slow provider
    clearLocalOcrSandbox();
    const slowBundle: DocumentIntelligenceProviderBundle = {
      ocrExtractor: {
        providerId: "google_document_ai",
        label: "Slow Test OCR",
        async extractTextAndLayout() {
          await new Promise((resolve) => setTimeout(resolve, 80));
          return {
            provider: "google_document_ai",
            fullText: "never reached",
            pageCount: 1,
            blocks: [],
            tables: [],
            isUnreadableOrBlank: false,
            qualityWarning: null,
            detectedLanguage: "en",
          };
        },
      },
      classifier: new HeuristicDocumentClassifier(),
      structuredExtractor: new MockStructuredMedicalExtractor(),
      status: getSafeDocumentIntelligenceStatus(),
    };

    const timedOut = await processDocumentForPatient(supabase, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
      providers: slowBundle,
      timeoutMs: 15,
    });
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.error.code).toBe("processing_timeout");
    }
  });

  it("enforces strict cross-patient ownership isolation and RPC confirmation/dismissal paths", async () => {
    const supabaseA = createFakeSupabaseClient({
      activeUserId: PATIENT_A_USER_ID,
      documents: SAMPLE_DOCS,
    });
    const supabaseB = createFakeSupabaseClient({
      activeUserId: PATIENT_B_USER_ID,
      documents: SAMPLE_DOCS,
    });

    const processedA = await processDocumentForPatient(supabaseA, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(processedA.ok).toBe(true);
    if (!processedA.ok || processedA.data.candidates.length === 0) return;

    const candidateA = processedA.data.candidates[0]!;

    // Patient B cannot process, read, confirm, or dismiss Patient A's records
    const crossProcess = await processDocumentForPatient(supabaseB, {
      documentId: DOC_A_LAB_ID,
      expectedUserId: PATIENT_B_USER_ID,
    });
    expect(crossProcess.ok).toBe(false);
    if (!crossProcess.ok) {
      expect(crossProcess.error.code).toBe("ownership_failure");
    }

    const overviewB = await getPatientDocumentIntelligenceData(
      supabaseB,
      PATIENT_B_USER_ID,
      DOC_A_LAB_ID
    );
    expect(overviewB.ok).toBe(true);
    if (overviewB.ok) {
      expect(overviewB.data.jobs).toHaveLength(0);
      expect(overviewB.data.candidates).toHaveLength(0);
    }

    const crossConfirm = await confirmExtractionCandidate(supabaseB, {
      candidateId: candidateA.id,
      expectedUserId: PATIENT_B_USER_ID,
    });
    expect(crossConfirm.ok).toBe(false);

    const crossDismiss = await dismissExtractionCandidate(supabaseB, {
      candidateId: candidateA.id,
      expectedUserId: PATIENT_B_USER_ID,
    });
    expect(crossDismiss.ok).toBe(false);

    // Patient A can dismiss duplicate/rejected candidate cleanly
    const dismissedA = await dismissExtractionCandidate(supabaseA, {
      candidateId: candidateA.id,
      reviewStatus: "duplicate_skipped",
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(dismissedA.ok).toBe(true);
    if (dismissedA.ok) {
      expect(dismissedA.data.reviewStatus).toBe("duplicate_skipped");
    }

    // Verify Migration 0012 RPC confirmation pathway when DB objects exist
    const rpcCandId = "dddddddd-dddd-4ddd-8ddd-dddddddddd01";
    const rpcSupabase = createFakeSupabaseClient({
      activeUserId: PATIENT_A_USER_ID,
      documents: SAMPLE_DOCS,
      migration0012Applied: true,
      rpcHandler: (fnName, args) => {
        if (fnName === "confirm_document_extraction_candidate") {
          return {
            data: [
              {
                candidate_id: args.p_candidate_id,
                review_status: "confirmed",
                target_table: "patient_laboratory_results",
                target_record_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01",
              },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      },
    });

    const rpcConfirmed = await confirmExtractionCandidate(rpcSupabase, {
      candidateId: rpcCandId,
      expectedUserId: PATIENT_A_USER_ID,
    });
    expect(rpcConfirmed.ok).toBe(true);
    if (rpcConfirmed.ok) {
      expect(rpcConfirmed.data.storageMode).toBe("migration_0012");
      expect(rpcConfirmed.data.persistedToClinicalTable).toBe(true);
    }

    // Summary badge counts helper
    const summary = summarizeDocumentExtractionCounts(
      [{ id: DOC_A_LAB_ID }],
      [processedA.data.job],
      processedA.data.candidates
    );
    expect(summary[DOC_A_LAB_ID]?.jobStatus).toBe("succeeded");
  });
});
