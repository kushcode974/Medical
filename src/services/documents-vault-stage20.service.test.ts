import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDocumentRecordLink,
  createDocumentVersionSignedUrl,
  deleteMedicalDocument,
  listDocumentLinksAndVersions,
  listMedicalDocuments,
  removeDocumentRecordLink,
  uploadMedicalDocumentVersion,
} from "@/services/medical-documents.service";
import type {
  Database,
  MedicalDocumentLinkRow,
  MedicalDocumentRow,
  MedicalDocumentVersionRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "99999999-9999-4999-8999-999999999999";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const DOC_ID = "33333333-3333-4333-8333-333333333333";
const LAB_ID = "55555555-5555-4555-8555-555555555555";
const VERSION_ID = "66666666-6666-4666-8666-666666666666";
const LINK_ID = "77777777-7777-4777-8777-777777777777";

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

const sampleProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: "Maya",
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 168,
  weight_kg: 64,
  measurements_recorded_at: "2026-12-10",
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "not_recorded",
  allergy_declaration_updated_at: null,
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-10T12:00:00Z",
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

const sampleDocRow: MedicalDocumentRow = {
  id: DOC_ID,
  patient_id: PROFILE_ID,
  related_condition_id: null,
  related_allergy_id: null,
  related_medication_id: null,
  related_encounter_id: null,
  related_lab_result_id: LAB_ID,
  related_measurement_id: null,
  title: "CBC Lab Report",
  category: "laboratory_reports",
  original_filename: "cbc-v1.pdf",
  mime_type: "application/pdf",
  file_size: 2048,
  storage_path: `${USER_ID}/2026/12/${DOC_ID}.pdf`,
  document_date: "2026-12-01",
  issuing_organization: "Central Diagnostics",
  issuing_authority: "Hematology Dept",
  description: "Routine blood panel",
  source: "patient_reported",
  verification_status: "unverified",
  verified_by: null,
  verified_at: null,
  verification_notes: null,
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

const sampleVersionRow: MedicalDocumentVersionRow = {
  id: VERSION_ID,
  patient_id: PROFILE_ID,
  document_id: DOC_ID,
  version_number: 2,
  storage_path: `${USER_ID}/2026/12/${DOC_ID}-v2.pdf`,
  original_filename: "cbc-signed-v2.pdf",
  mime_type: "application/pdf",
  file_size: 2560,
  uploaded_by_user_id: USER_ID,
  version_notes: "Signed by attending pathologist",
  is_latest: true,
  created_at: "2026-12-11T09:00:00Z",
};

const sampleLinkRow: MedicalDocumentLinkRow = {
  id: LINK_ID,
  patient_id: PROFILE_ID,
  document_id: DOC_ID,
  target_type: "lab_result",
  target_id: LAB_ID,
  relationship_note: "Supporting PDF report",
  created_at: "2026-12-11T09:05:00Z",
};

function makeAwaitableChain(result: unknown) {
  const resolved = Promise.resolve(result);
  const node: Record<string, unknown> = {
    then: resolved.then.bind(resolved),
  };
  for (const m of [
    "select",
    "eq",
    "neq",
    "not",
    "gte",
    "lte",
    "or",
    "order",
    "range",
    "insert",
    "update",
    "delete",
  ]) {
    node[m] = vi.fn().mockReturnValue(node);
  }
  node.single = vi.fn().mockResolvedValue(result);
  node.maybeSingle = vi.fn().mockResolvedValue(result);
  return node;
}

describe("Stage 20 Medical Documents Vault Service Layer", () => {
  it("applies extended mimeType, module, encounter, and date range filters safely scoped to patient_id", async () => {
    const docChain = makeAwaitableChain({
      data: [sampleDocRow],
      count: 1,
      error: null,
    });

    const supabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        return docChain;
      }),
    } as unknown as SupabaseClient<Database>;

    const result = await listMedicalDocuments(
      supabase,
      {
        mimeType: "application/pdf",
        relatedModule: "lab_result",
        uploadedAfter: "2026-12-01",
        uploadedBefore: "2026-12-11",
        documentDateAfter: "2026-11-01",
        documentDateBefore: "2026-12-10",
      },
      USER_ID
    );

    expect(result.ok).toBe(true);
    expect(docChain.eq).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    expect(docChain.eq).toHaveBeenCalledWith("mime_type", "application/pdf");
    expect(docChain.gte).toHaveBeenCalledWith("document_date", "2026-11-01");
    expect(docChain.lte).toHaveBeenCalledWith("document_date", "2026-12-10");
    expect(docChain.gte).toHaveBeenCalledWith(
      "created_at",
      "2026-12-01T00:00:00Z"
    );
    expect(docChain.lte).toHaveBeenCalledWith(
      "created_at",
      "2026-12-11T23:59:59.999Z"
    );
  });

  it("blocks cross-patient multi-record linking and succeeds only when both document and target record belong to verified patient", async () => {
    const badTargetSupabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        if (table === "medical_documents") {
          return makeAwaitableChain({ data: { id: DOC_ID }, error: null });
        }
        // Foreign lab result returns null when filtered by patient_id
        return makeAwaitableChain({ data: null, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const crossPatientLink = await addDocumentRecordLink(
      badTargetSupabase,
      {
        documentId: DOC_ID,
        targetType: "lab_result",
        targetId: LAB_ID,
      },
      USER_ID
    );
    expect(crossPatientLink.ok).toBe(false);
    if (!crossPatientLink.ok) {
      expect(crossPatientLink.error.code).toBe("ownership_failure");
    }

    const ownedSupabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        if (table === "medical_documents") {
          return makeAwaitableChain({
            data: { id: DOC_ID, patient_id: PROFILE_ID },
            error: null,
          });
        }
        if (table === "patient_laboratory_results") {
          return makeAwaitableChain({
            data: { id: LAB_ID, patient_id: PROFILE_ID },
            error: null,
          });
        }
        return makeAwaitableChain({ data: sampleLinkRow, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const successLink = await addDocumentRecordLink(
      ownedSupabase,
      {
        documentId: DOC_ID,
        targetType: "lab_result",
        targetId: LAB_ID,
        relationshipNote: "Supporting PDF report",
      },
      USER_ID
    );
    expect(successLink.ok).toBe(true);
    if (successLink.ok) {
      expect(successLink.data.id).toBe(LINK_ID);
    }

    const removeLink = await removeDocumentRecordLink(
      ownedSupabase,
      LINK_ID,
      USER_ID
    );
    expect(removeLink.ok).toBe(true);
  });

  it("uploads a new document version without deleting previous Storage files and strips storage_path from result", async () => {
    const storageUpload = vi.fn().mockResolvedValue({ error: null });
    const storageRemove = vi.fn().mockResolvedValue({ error: null });

    const supabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      storage: {
        from: vi.fn(() => ({
          upload: storageUpload,
          remove: storageRemove,
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        if (table === "medical_documents") {
          return makeAwaitableChain({ data: sampleDocRow, error: null });
        }
        if (table === "medical_document_versions") {
          return makeAwaitableChain({ data: sampleVersionRow, error: null });
        }
        return makeAwaitableChain({ data: null, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const versionRes = await uploadMedicalDocumentVersion(supabase, {
      documentId: DOC_ID,
      file: {
        originalFilename: "cbc-signed-v2.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      versionNotes: "Signed by attending pathologist",
      expectedUserId: USER_ID,
    });

    expect(versionRes.ok).toBe(true);
    expect(storageUpload).toHaveBeenCalledTimes(1);
    expect(storageRemove).not.toHaveBeenCalled();
    if (versionRes.ok) {
      expect(versionRes.data.version_number).toBe(2);
      expect("storage_path" in versionRes.data).toBe(false);
    }
  });

  it("cleans up newly uploaded Storage file if version metadata insert fails and clamps signed version TTL", async () => {
    const storageUpload = vi.fn().mockResolvedValue({ error: null });
    const storageRemove = vi.fn().mockResolvedValue({ error: null });
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://storage.local/signed-v2" },
      error: null,
    });

    const failingDbSupabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      storage: {
        from: vi.fn(() => ({
          upload: storageUpload,
          remove: storageRemove,
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        if (table === "medical_documents") {
          return makeAwaitableChain({ data: sampleDocRow, error: null });
        }
        return makeAwaitableChain({
          data: null,
          error: { code: "23503", message: "Insert failed" },
        });
      }),
    } as unknown as SupabaseClient<Database>;

    const failRes = await uploadMedicalDocumentVersion(failingDbSupabase, {
      documentId: DOC_ID,
      file: {
        originalFilename: "cbc-v2.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      expectedUserId: USER_ID,
    });
    expect(failRes.ok).toBe(false);
    expect(storageRemove).toHaveBeenCalledTimes(1);

    const signedSupabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      storage: {
        from: vi.fn(() => ({
          createSignedUrl,
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        return makeAwaitableChain({ data: sampleVersionRow, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const signed = await createDocumentVersionSignedUrl(
      signedSupabase,
      VERSION_ID,
      { expiresInSeconds: 99999, expectedUserId: USER_ID }
    );
    expect(signed.ok).toBe(true);
    expect(createSignedUrl).toHaveBeenCalledWith(
      sampleVersionRow.storage_path,
      300,
      undefined
    );
    if (signed.ok) {
      expect(signed.data.expiresInSeconds).toBe(300);
    }
  });

  it("degrades gracefully before Migration 0011 and removes all version storage objects when deleting a multi-version document", async () => {
    const preMigrationSupabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        return makeAwaitableChain({
          data: null,
          error: { code: "42P01", message: "relation does not exist" },
        });
      }),
    } as unknown as SupabaseClient<Database>;

    const preEnhancements = await listDocumentLinksAndVersions(
      preMigrationSupabase,
      USER_ID
    );
    expect(preEnhancements.ok).toBe(true);
    if (preEnhancements.ok) {
      expect(preEnhancements.data.enhancedTablesAvailable).toEqual({
        links: false,
        versions: false,
      });
    }

    const storageRemove = vi.fn().mockResolvedValue({ error: null });
    const protectedSupabase = {
      auth: {
        getUser: vi
          .fn()
          .mockResolvedValue({
            data: {
              user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
            },
            error: null,
          }),
      },
      storage: {
        from: vi.fn(() => ({
          remove: storageRemove,
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return makeAwaitableChain({ data: sampleProfile, error: null });
        }
        if (table === "medical_documents") {
          return makeAwaitableChain({ data: sampleDocRow, error: null });
        }
        if (table === "medical_document_links") {
          return makeAwaitableChain({ count: 0, error: null });
        }
        if (table === "medical_document_versions") {
          return makeAwaitableChain({ count: 2, error: null });
        }
        return makeAwaitableChain({ data: null, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const protectedDel = await deleteMedicalDocument(
      protectedSupabase,
      DOC_ID,
      USER_ID
    );
    expect(protectedDel.ok).toBe(false);
    if (!protectedDel.ok) {
      expect(protectedDel.error.code).toBe("ownership_failure");
    }
    expect(storageRemove).not.toHaveBeenCalled();

    const singleVersionDel = await deleteMedicalDocument(
      preMigrationSupabaseWithStorage(storageRemove),
      DOC_ID,
      USER_ID
    );
    expect(singleVersionDel.ok).toBe(true);
    expect(storageRemove).toHaveBeenCalledWith([sampleDocRow.storage_path]);

    const wrongSession = await listDocumentLinksAndVersions(
      preMigrationSupabase,
      OTHER_USER_ID
    );
    expect(wrongSession.ok).toBe(false);
    if (!wrongSession.ok) {
      expect(wrongSession.error.code).toBe("authentication_failure");
    }
  });
});

function preMigrationSupabaseWithStorage(
  storageRemove: ReturnType<typeof vi.fn>
): SupabaseClient<Database> {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: {
          user: { id: USER_ID, email_confirmed_at: "2026-12-10T10:00:00Z" },
        },
        error: null,
      }),
    },
    storage: {
      from: vi.fn(() => ({
        remove: storageRemove,
      })),
    },
    from: vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return makeAwaitableChain({ data: sampleProfile, error: null });
      }
      if (table === "medical_documents") {
        return makeAwaitableChain({ data: sampleDocRow, error: null });
      }
      return makeAwaitableChain({
        data: null,
        error: { code: "42P01", message: "relation does not exist" },
      });
    }),
  } as unknown as SupabaseClient<Database>;
}
