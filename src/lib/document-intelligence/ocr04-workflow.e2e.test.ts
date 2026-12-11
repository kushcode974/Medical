import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleDocumentUploadFormData } from "@/app/api/portal/documents/upload/handler";
import { clearLocalOcrSandbox } from "@/lib/document-intelligence/local-sandbox.store";
import {
  confirmExtractionCandidate,
  dismissExtractionCandidate,
  getPatientDocumentIntelligenceData,
  processDocumentForPatient,
} from "@/services/document-intelligence.service";
import { createDocumentSignedUrl } from "@/services/medical-documents.service";
import type { Database } from "@/types/database";
import type { SupabaseClient } from "@supabase/supabase-js";

const TEST_USER_A = "aaaa1111-1111-4111-8111-111111111111";
const TEST_PATIENT_A = "aaaa2222-2222-4222-8222-222222222222";
const TEST_USER_B = "bbbb1111-1111-4111-8111-111111111111";
const TEST_PATIENT_B = "bbbb2222-2222-4222-8222-222222222222";

function makePdf(lines: string[], extraPages = 1): Uint8Array {
  const chunks = ["%PDF-1.4\n"];
  for (let page = 1; page <= extraPages; page += 1) {
    chunks.push(`1 ${page} obj\n<< /Type /Page >>\nstream\nBT\n`);
    if (page === 1) {
      for (const line of lines) {
        const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
        chunks.push(`(${escaped}) Tj\n`);
      }
    } else {
      chunks.push(`(Page ${page} follow-up monitoring plan) Tj\n`);
    }
    chunks.push("ET\nendstream\nendobj\n");
  }
  chunks.push("%%EOF\n");
  return new TextEncoder().encode(chunks.join(""));
}

function makePngWithText(lines: string[]): Uint8Array {
  const header = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const textBytes = new TextEncoder().encode(`\n${lines.join("\n")}\n`);
  const out = new Uint8Array(header.length + textBytes.length);
  out.set(header, 0);
  out.set(textBytes, header.length);
  return out;
}

function makeJpegWithText(lines: string[]): Uint8Array {
  const header = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const textBytes = new TextEncoder().encode(`\n${lines.join("\n")}\n`);
  const out = new Uint8Array(header.length + textBytes.length);
  out.set(header, 0);
  out.set(textBytes, header.length);
  return out;
}

function makeWebpWithText(lines: string[]): Uint8Array {
  const header = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  const textBytes = new TextEncoder().encode(`\n${lines.join("\n")}\n`);
  const out = new Uint8Array(header.length + textBytes.length);
  out.set(header, 0);
  out.set(textBytes, header.length);
  return out;
}

function makeFakeFile(
  bytes: Uint8Array,
  filename: string,
  mimeType: string
): File {
  const copy = new Uint8Array(bytes);
  return new File([copy.buffer], filename, { type: mimeType });
}

class StatefulFakePortalBackend {
  storageObjects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  documents = new Map<string, Record<string, unknown>>();
  clinicalWrites: string[] = [];

  forUser(userId: string): SupabaseClient<Database> {
    const patientId =
      userId === TEST_USER_A ? TEST_PATIENT_A : TEST_PATIENT_B;

    return {
      auth: {
        getUser: async () => ({
          data: {
            user: {
              id: userId,
              email_confirmed_at: "2026-12-01T08:00:00Z",
            },
          },
          error: null,
        }),
      },
      storage: {
        from: () => ({
          upload: async (
            storagePath: string,
            data: Uint8Array,
            opts?: { contentType?: string }
          ) => {
            this.storageObjects.set(storagePath, {
              bytes: new Uint8Array(data),
              contentType: opts?.contentType ?? "application/octet-stream",
            });
            return { data: { path: storagePath }, error: null };
          },
          download: async (storagePath: string) => {
            if (!storagePath.startsWith(`${userId}/`)) {
              return { data: null, error: { message: "RLS denied" } };
            }
            const stored = this.storageObjects.get(storagePath);
            if (!stored) {
              return { data: null, error: { message: "Not found" } };
            }
            const copy = new Uint8Array(stored.bytes);
            return {
              data: new Blob([copy.buffer], { type: stored.contentType }),
              error: null,
            };
          },
          createSignedUrl: async (storagePath: string) => {
            if (!storagePath.startsWith(`${userId}/`)) {
              return { data: null, error: { message: "RLS denied" } };
            }
            return {
              data: {
                signedUrl: `https://cjolbaibnzrwwzccnmxn.supabase.co/storage/v1/object/sign/medical-documents/${storagePath}?token=shortlived`,
              },
              error: null,
            };
          },
          remove: async (paths: string[]) => {
            for (const p of paths) {
              this.storageObjects.delete(p);
            }
            return { data: paths, error: null };
          },
        }),
      },
      rpc: async (fnName: string) => ({
        data: null,
        error: {
          code: "PGRST202",
          message: `Could not find the function public.${fnName} in the schema cache`,
        },
      }),
      from: (table: string) => {
        const filters: Array<{ col: string; val: unknown }> = [];
        let pendingInsert: Record<string, unknown> | null = null;

        const query: Record<string, unknown> = {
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
          ) => {
            if (
              table === "document_processing_jobs" ||
              table === "document_extraction_candidates"
            ) {
              return Promise.resolve({
                data: null,
                error: {
                  code: "42P01",
                  message: `relation "public.${table}" does not exist`,
                },
              }).then(onFulfilled, onRejected);
            }
            return Promise.resolve({ data: [], error: null }).then(
              onFulfilled,
              onRejected
            );
          },
          insert: (payload: Record<string, unknown>) => {
            if (table === "medical_documents") {
              const id = crypto.randomUUID();
              const now = new Date().toISOString();
              const record = {
                id,
                created_at: now,
                updated_at: now,
                source: "patient_reported",
                verification_status: "unverified",
                verified_at: null,
                ...payload,
              };
              this.documents.set(id, record);
              pendingInsert = record;
              return query;
            }
            this.clinicalWrites.push(table);
            return query;
          },
          update: () => {
            this.clinicalWrites.push(table);
            return query;
          },
          single: async () => {
            if (pendingInsert) {
              return { data: pendingInsert, error: null };
            }
            return {
              data: null,
              error: { code: "42501", message: "Permission denied" },
            };
          },
          maybeSingle: async () => {
            if (table === "patient_profiles") {
              return {
                data: {
                  id: patientId,
                  user_id: userId,
                  first_name: userId === TEST_USER_A ? "Demo" : "Other",
                  last_name: "Patient",
                },
                error: null,
              };
            }
            if (table === "medical_documents") {
              const idFilter = filters.find((f) => f.col === "id")?.val;
              const pidFilter = filters.find((f) => f.col === "patient_id")?.val;
              const doc =
                typeof idFilter === "string"
                  ? this.documents.get(idFilter)
                  : null;
              if (doc && doc.patient_id === (pidFilter ?? patientId)) {
                return { data: doc, error: null };
              }
              return { data: null, error: null };
            }
            if (
              table === "document_processing_jobs" ||
              table === "document_extraction_candidates"
            ) {
              return {
                data: null,
                error: {
                  code: "42P01",
                  message: `relation "public.${table}" does not exist`,
                },
              };
            }
            return { data: null, error: null };
          },
        };

        return query;
      },
    } as unknown as SupabaseClient<Database>;
  }
}

async function uploadSyntheticDoc(
  supabase: SupabaseClient<Database>,
  input: {
    title: string;
    category: string;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    documentDate?: string;
  }
) {
  const formData = new FormData();
  formData.set("title", input.title);
  formData.set("category", input.category);
  if (input.documentDate) {
    formData.set("document_date", input.documentDate);
  }
  formData.set(
    "file",
    makeFakeFile(input.bytes, input.filename, input.mimeType)
  );
  return handleDocumentUploadFormData(supabase, formData);
}

describe("OCR-04 End-to-End Synthetic Patient Workflow Validation", () => {
  let backend: StatefulFakePortalBackend;

  beforeEach(() => {
    clearLocalOcrSandbox();
    vi.unstubAllEnvs();
    backend = new StatefulFakePortalBackend();
  });

  afterEach(() => {
    clearLocalOcrSandbox();
    vi.unstubAllEnvs();
  });

  it("processes CBC, Blood Glucose, Multi-Rx, Consultation, and Discharge synthetic documents end-to-end", async () => {
    const supabaseA = backend.forUser(TEST_USER_A);

    // 1. Complete Blood Count (CBC) report (colon-formatted lines inside synthetic PDF)
    const cbcBytes = makePdf([
      "Apex Synthetic Diagnostics Laboratory",
      "Laboratory: Apex Synthetic Diagnostics",
      "Collection Date: 2026-11-02",
      "Complete Blood Count Report",
      "Hemoglobin: 13.4 g/dL Reference Range: 12.0 - 15.5 Normal",
      "WBC Count: 11.8 10^3/uL Reference Range: 4.0 - 11.0 High",
      "Platelets: 245 10^3/uL Reference Range: 150 - 450 Normal",
    ]);
    const cbcUp = await uploadSyntheticDoc(supabaseA, {
      title: "CBC Hematology Panel",
      category: "laboratory_reports",
      filename: "synthetic-cbc-panel.pdf",
      mimeType: "application/pdf",
      bytes: cbcBytes,
      documentDate: "2026-11-02",
    });
    expect(cbcUp.status).toBe(201);
    const cbcDoc = cbcUp.body.data!;

    // Verify storage_path is never exposed on client summary, original bytes are preserved, and signed URL works
    expect((cbcDoc as unknown as Record<string, unknown>).storage_path).toBeUndefined();
    const internalStoragePath = backend.documents.get(cbcDoc.id)?.storage_path as string;
    const storedCbc = backend.storageObjects.get(internalStoragePath);
    expect(storedCbc?.bytes).toEqual(cbcBytes);
    const previewCbc = await createDocumentSignedUrl(supabaseA, cbcDoc.id, {
      expectedUserId: TEST_USER_A,
    });
    expect(previewCbc.ok).toBe(true);

    const cbcProc = await processDocumentForPatient(supabaseA, {
      documentId: cbcDoc.id,
      expectedUserId: TEST_USER_A,
    });
    expect(cbcProc.ok).toBe(true);
    if (!cbcProc.ok) return;
    expect(cbcProc.data.classifiedCategory).toBe("laboratory_reports");

    const cbcLabs = cbcProc.data.candidates.filter(
      (c) => c.candidate_type === "lab_result"
    );
    expect(cbcLabs.length).toBe(3);
    const wbc = cbcLabs.find((c) => c.extracted_payload.test_name === "WBC Count");
    expect(wbc?.extracted_payload.numeric_value).toBe(11.8);
    expect(wbc?.extracted_payload.unit).toBe("10^3/uL");
    expect(wbc?.extracted_payload.reference_range_low).toBe(4.0);
    expect(wbc?.extracted_payload.reference_range_high).toBe(11.0);
    expect(wbc?.extracted_payload.abnormal_flag).toBe("high");

    // 2. Blood Glucose Lab Report (pipe-delimited table format inside valid PNG signature bytes)
    const glucoseBytes = makePngWithText([
      "Laboratory: Sunrise Pathology Center",
      "Date: 2026-11-06",
      "Fasting Blood Glucose | 126 | mg/dL | 70 - 99 | High",
      "HbA1c | 6.9 | % | 4.0 - 5.6 | High",
    ]);
    const glucoseUp = await uploadSyntheticDoc(supabaseA, {
      title: "Blood Glucose & HbA1c",
      category: "laboratory_reports",
      filename: "blood-glucose-report.png",
      mimeType: "image/png",
      bytes: glucoseBytes,
      documentDate: "2026-11-06",
    });
    expect(glucoseUp.status).toBe(201);
    const glucoseProc = await processDocumentForPatient(supabaseA, {
      documentId: glucoseUp.body.data!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(glucoseProc.ok).toBe(true);
    if (!glucoseProc.ok) return;
    expect(glucoseProc.data.classifiedCategory).toBe("laboratory_reports");
    expect(
      glucoseProc.data.candidates.filter((c) => c.candidate_type === "lab_result")
    ).toHaveLength(2);

    // 3. Prescription containing multiple medicines
    const rxBytes = makePdf([
      "Clinic: CareFirst Outpatient Clinic",
      "Doctor: Dr. R. Verma",
      "Date: 2026-11-08",
      "Rx: Metformin 500 mg | 1 tablet twice daily after meals",
      "Rx: Lisinopril 10 mg once daily in morning",
      "Rx: Atorvastatin ?? mg unclear frequency",
    ]);
    const rxUp = await uploadSyntheticDoc(supabaseA, {
      title: "Outpatient Multi-Drug Prescription",
      category: "prescriptions",
      filename: "rx-multi-drug.pdf",
      mimeType: "application/pdf",
      bytes: rxBytes,
      documentDate: "2026-11-08",
    });
    expect(rxUp.status).toBe(201);
    const rxProc = await processDocumentForPatient(supabaseA, {
      documentId: rxUp.body.data!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(rxProc.ok).toBe(true);
    if (!rxProc.ok) return;
    expect(rxProc.data.classifiedCategory).toBe("prescriptions");

    const meds = rxProc.data.candidates.filter(
      (c) => c.candidate_type === "medication"
    );
    expect(meds).toHaveLength(3);
    for (const m of meds) {
      expect(m.extracted_payload.status).toBe("prescribed");
      expect(m.extracted_payload.status).not.toBe("active");
    }

    // Confirm clear medication in sandbox, edit uncertain one, dismiss duplicate
    const clearMed = meds.find(
      (m) => m.extracted_payload.medication_name === "Metformin"
    )!;
    const unclearMed = meds.find((m) => m.uncertainty_reason !== null)!;
    const duplicateMed = meds.find(
      (m) => m.extracted_payload.medication_name === "Lisinopril"
    )!;

    const confClear = await confirmExtractionCandidate(supabaseA, {
      candidateId: clearMed.id,
      expectedUserId: TEST_USER_A,
    });
    expect(confClear.ok).toBe(true);
    if (confClear.ok) {
      expect(confClear.data.persistedToClinicalTable).toBe(false);
      expect(confClear.data.storageMode).toBe(
        "local_sandbox_migration_0012_pending"
      );
      expect(confClear.data.reviewStatus).toBe("confirmed");
    }

    const blockedUnclear = await confirmExtractionCandidate(supabaseA, {
      candidateId: unclearMed.id,
      expectedUserId: TEST_USER_A,
    });
    expect(blockedUnclear.ok).toBe(false);

    const editedUnclear = await confirmExtractionCandidate(supabaseA, {
      candidateId: unclearMed.id,
      expectedUserId: TEST_USER_A,
      editedPayload: {
        ...unclearMed.extracted_payload,
        strength: "20",
        strength_unit: "mg",
        frequency: "once nightly",
      },
    });
    expect(editedUnclear.ok).toBe(true);
    if (editedUnclear.ok) {
      expect(editedUnclear.data.reviewStatus).toBe("edited_and_confirmed");
    }

    const skippedDup = await dismissExtractionCandidate(supabaseA, {
      candidateId: duplicateMed.id,
      reviewStatus: "duplicate_skipped",
      expectedUserId: TEST_USER_A,
    });
    expect(skippedDup.ok).toBe(true);

    // 4. Consultation summary
    const consultBytes = makePdf([
      "Clinic: Metro Heart Care OPD",
      "Consultant: Dr. A. Iyer",
      "Date of Visit: 2026-11-12",
      "Consultation Summary: Routine hypertension follow-up",
      "Chief Complaint: Mild morning headache",
      "BP: 134/86 mmHg",
      "Diagnosis: Essential Hypertension",
    ]);
    const consultUp = await uploadSyntheticDoc(supabaseA, {
      title: "Cardiology Consultation Summary",
      category: "consultation_reports",
      filename: "consult-summary.pdf",
      mimeType: "application/pdf",
      bytes: consultBytes,
      documentDate: "2026-11-12",
    });
    expect(consultUp.status).toBe(201);
    const consultProc = await processDocumentForPatient(supabaseA, {
      documentId: consultUp.body.data!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(consultProc.ok).toBe(true);
    if (!consultProc.ok) return;
    expect(consultProc.data.classifiedCategory).toBe("consultation_reports");
    expect(
      consultProc.data.candidates.some((c) => c.candidate_type === "encounter")
    ).toBe(true);
    expect(
      consultProc.data.candidates.some((c) => c.candidate_type === "measurement")
    ).toBe(true);

    // 5. Discharge summary (multi-page, multi-candidate)
    const dischargeBytes = makePdf(
      [
        "Hospital: St. Jude Synthetic Memorial",
        "Discharge Summary",
        "Date of Admission: 2026-10-18",
        "Date of Discharge: 2026-10-21",
        "Hospital Course: Stabilized pneumonia with IV antibiotics.",
        "Diagnosis: Community-acquired pneumonia",
        "Allergy: Sulfamethoxazole (Urticaria)",
        "BP: 118/76 mmHg",
        "Rx: Azithromycin 500 mg | once daily for 3 days",
      ],
      2
    );
    const disUp = await uploadSyntheticDoc(supabaseA, {
      title: "Hospital Discharge Summary",
      category: "discharge_summaries",
      filename: "discharge-summary.pdf",
      mimeType: "application/pdf",
      bytes: dischargeBytes,
      documentDate: "2026-10-21",
    });
    expect(disUp.status).toBe(201);
    const disProc = await processDocumentForPatient(supabaseA, {
      documentId: disUp.body.data!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(disProc.ok).toBe(true);
    if (!disProc.ok) return;
    expect(disProc.data.classifiedCategory).toBe("discharge_summaries");
    expect(disProc.data.job.status).toBe("succeeded");

    const allergyCand = disProc.data.candidates.find(
      (c) => c.candidate_type === "allergy"
    );
    expect(allergyCand).toBeDefined();
    expect(allergyCand?.extracted_payload.reaction_type).toBe(
      "suspected_allergy"
    );
    expect(allergyCand?.extracted_payload.status).toBe("under_investigation");

    // Verify worker NEVER touched any clinical tables
    const forbiddenTables = [
      "patient_laboratory_results",
      "patient_measurements",
      "patient_medications",
      "medical_encounters",
      "medical_conditions",
      "patient_allergies",
    ];
    for (const table of forbiddenTables) {
      expect(backend.clinicalWrites).not.toContain(table);
    }

    // Verify in-process reload keeps sandbox state (until server restart)
    const reloadOverview = await getPatientDocumentIntelligenceData(
      supabaseA,
      TEST_USER_A
    );
    expect(reloadOverview.ok).toBe(true);
    if (reloadOverview.ok) {
      expect(reloadOverview.data.storageMode).toBe(
        "local_sandbox_migration_0012_pending"
      );
      expect(reloadOverview.data.jobs.length).toBeGreaterThanOrEqual(5);
      const savedClearMed = reloadOverview.data.candidates.find(
        (c) => c.id === clearMed.id
      );
      expect(savedClearMed?.review_status).toBe("confirmed");
      expect(savedClearMed?.document_id).toBe(rxUp.body.data!.id);
    }

    // Simulate server restart: sandbox data is lost, while original document in Storage remains intact
    clearLocalOcrSandbox();
    const afterRestart = await getPatientDocumentIntelligenceData(
      supabaseA,
      TEST_USER_A
    );
    expect(afterRestart.ok).toBe(true);
    if (afterRestart.ok) {
      expect(afterRestart.data.jobs).toHaveLength(0);
      expect(afterRestart.data.candidates).toHaveLength(0);
    }
    expect(backend.storageObjects.has(internalStoragePath)).toBe(true);
  });

  it("handles incomplete/ambiguous documents, corrupt scans, unsupported uploads, and Patient B isolation", async () => {
    const supabaseA = backend.forUser(TEST_USER_A);
    const supabaseB = backend.forUser(TEST_USER_B);

    // 6. Incomplete / ambiguous medical note (no date, illegible lab value)
    const ambigBytes = makeJpegWithText([
      "Handwritten Lab Note",
      "Glucose: ?? mg/dL",
    ]);
    const ambigUp = await uploadSyntheticDoc(supabaseA, {
      title: "Ambiguous Lab Slip",
      category: "laboratory_reports",
      filename: "ambig-note.jpeg",
      mimeType: "image/jpeg",
      bytes: ambigBytes,
    });
    expect(ambigUp.status).toBe(201);

    const ambigProc = await processDocumentForPatient(supabaseA, {
      documentId: ambigUp.body.data!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(ambigProc.ok).toBe(true);
    if (!ambigProc.ok) return;

    const ambigLab = ambigProc.data.candidates.find(
      (c) => c.candidate_type === "lab_result"
    );
    expect(ambigLab).toBeDefined();
    // Missing value must remain missing (never fabricated!)
    expect(ambigLab?.extracted_payload.numeric_value).toBeUndefined();
    expect(ambigLab?.extracted_payload.test_date).toBeUndefined();
    expect(ambigLab?.uncertainty_reason).toBeTruthy();

    // Unedited confirmation is blocked
    const rejectUnedited = await confirmExtractionCandidate(supabaseA, {
      candidateId: ambigLab!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(rejectUnedited.ok).toBe(false);

    // Patient edits missing value & date -> confirmation succeeds
    const fixedConfirm = await confirmExtractionCandidate(supabaseA, {
      candidateId: ambigLab!.id,
      expectedUserId: TEST_USER_A,
      editedPayload: {
        ...ambigLab!.extracted_payload,
        numeric_value: 108,
        unit: "mg/dL",
        test_date: "2026-11-15",
      },
    });
    expect(fixedConfirm.ok).toBe(true);

    // Cross-patient isolation check (Patient B cannot read, process, confirm, or dismiss Patient A items)
    const crossOverview = await getPatientDocumentIntelligenceData(
      supabaseB,
      TEST_USER_B
    );
    expect(crossOverview.ok).toBe(true);
    if (crossOverview.ok) {
      expect(crossOverview.data.jobs).toHaveLength(0);
      expect(crossOverview.data.candidates).toHaveLength(0);
    }
    const crossProcess = await processDocumentForPatient(supabaseB, {
      documentId: ambigUp.body.data!.id,
      expectedUserId: TEST_USER_B,
    });
    expect(crossProcess.ok).toBe(false);
    if (!crossProcess.ok) {
      expect(crossProcess.error.code).toBe("ownership_failure");
    }

    // 7a. Unsupported file upload rejection (.txt or .gif rejected at upload boundary)
    const badUpload = await uploadSyntheticDoc(supabaseA, {
      title: "Unsupported Text File",
      category: "other",
      filename: "notes.txt",
      mimeType: "text/plain",
      bytes: new TextEncoder().encode("plain text unsupported"),
    });
    expect(badUpload.status).toBe(415);

    // 7b. Corrupted / blank image scan -> needs_manual_entry, zero fabricated records
    const corruptUp = await uploadSyntheticDoc(supabaseA, {
      title: "Corrupted Upload",
      category: "other",
      filename: "corrupted-scan.webp",
      mimeType: "image/webp",
      bytes: makeWebpWithText(["corrupted illegible scan blank page"]),
    });
    expect(corruptUp.status).toBe(201);
    const corruptProc = await processDocumentForPatient(supabaseA, {
      documentId: corruptUp.body.data!.id,
      expectedUserId: TEST_USER_A,
    });
    expect(corruptProc.ok).toBe(true);
    if (corruptProc.ok) {
      expect(corruptProc.data.job.status).toBe("needs_manual_entry");
      expect(corruptProc.data.candidates).toHaveLength(0);
    }
  });
});
