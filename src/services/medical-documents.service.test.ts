import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createDocumentSignedUrl,
  deleteMedicalDocument,
  getMedicalDocumentById,
  listMedicalDocuments,
  updateMedicalDocumentAssociation,
  updateMedicalDocumentMetadata,
  uploadMedicalDocument,
} from "@/services/medical-documents.service";
import type {
  Database,
  MedicalDocumentRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const DOC_ID = "33333333-3333-4333-8333-333333333333";
const CONDITION_ID = "44444444-4444-4444-8444-444444444444";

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
  related_condition_id: CONDITION_ID,
  related_allergy_id: null,
  related_medication_id: null,
  related_encounter_id: null,
  title: "CBC Blood Panel",
  category: "laboratory_reports",
  original_filename: "cbc-2026.pdf",
  storage_path: `${USER_ID}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf`,
  mime_type: "application/pdf",
  file_size: PDF_BYTES.byteLength,
  document_date: "2026-10-01",
  issuing_organization: "City Diagnostics",
  issuing_authority: "Dr. Nair",
  description: "Routine check",
  source: "laboratory_report",
  verification_status: "unverified",
  verified_by: null,
  verified_at: null,
  verification_notes: null,
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

function makeVerifiedAuth(userId = USER_ID) {
  return {
    getUser: vi.fn().mockResolvedValue({
      data: {
        user: {
          id: userId,
          email: "maya@example.com",
          email_confirmed_at: "2026-12-10T10:00:00Z",
        },
      },
      error: null,
    }),
  };
}

function makeProfileTableMock(profile: PatientProfileRow | null = sampleProfile) {
  return {
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
      }),
    }),
  };
}

describe("medical-documents.service authentication & profile checks", () => {
  it("fails with authentication_failure when unauthenticated or email unverified", async () => {
    const supabaseUnauth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: null,
        }),
      },
    } as unknown as SupabaseClient<Database>;

    const res = await listMedicalDocuments(supabaseUnauth);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("authentication_failure");
    }

    const supabaseUnverified = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "maya@example.com",
              email_confirmed_at: null,
            },
          },
          error: null,
        }),
      },
    } as unknown as SupabaseClient<Database>;

    const unverifiedRes = await getMedicalDocumentById(supabaseUnverified, DOC_ID);
    expect(unverifiedRes.ok).toBe(false);
    if (!unverifiedRes.ok) {
      expect(unverifiedRes.error.code).toBe("authentication_failure");
    }
  });

  it("fails with patient_profile_not_found when authenticated user has no profile", async () => {
    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn(() => makeProfileTableMock(null)),
    } as unknown as SupabaseClient<Database>;

    const res = await uploadMedicalDocument(supabase, {
      file: {
        originalFilename: "cbc.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      metadata: {
        title: "CBC Lab",
        category: "laboratory_reports",
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("patient_profile_not_found");
    }
  });
});

describe("medical-documents.service uploadMedicalDocument", () => {
  it("uploads to private bucket with UUID path, inserts metadata, and omits storage_path from result", async () => {
    const uploadFn = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const removeFn = vi.fn().mockResolvedValue({ data: [], error: null });
    const storageFrom = vi.fn().mockReturnValue({ upload: uploadFn, remove: removeFn });

    const { storage_path: _sp, ...safeRow } = sampleDocRow;
    void _sp;

    const singleFn = vi.fn().mockResolvedValue({ data: safeRow, error: null });
    const insertSelect = vi.fn().mockReturnValue({ single: singleFn });
    const insertFn = vi.fn().mockReturnValue({ select: insertSelect });

    const condMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: { id: CONDITION_ID, patient_id: PROFILE_ID }, error: null });
    const condPatientEq = vi.fn().mockReturnValue({ maybeSingle: condMaybeSingle });
    const condIdEq = vi.fn().mockReturnValue({ eq: condPatientEq });
    const condSelect = vi.fn().mockReturnValue({ eq: condIdEq });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") return makeProfileTableMock();
      if (table === "medical_conditions") return { select: condSelect };
      return { insert: insertFn };
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from,
      storage: { from: storageFrom },
    } as unknown as SupabaseClient<Database>;

    const res = await uploadMedicalDocument(supabase, {
      file: {
        originalFilename: "cbc-2026.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      metadata: {
        title: "CBC Blood Panel",
        category: "laboratory_reports",
        documentDate: "2026-10-01",
        issuingOrganization: "City Diagnostics",
        issuingAuthority: "Dr. Nair",
        description: "Routine check",
        relatedConditionId: CONDITION_ID,
      },
    });

    expect(res.ok).toBe(true);
    expect(storageFrom).toHaveBeenCalledWith("medical-documents");
    expect(uploadFn).toHaveBeenCalledTimes(1);
    const [uploadedPath, , uploadOpts] = uploadFn.mock.calls[0] as [
      string,
      Uint8Array,
      { contentType: string; upsert: boolean },
    ];
    expect(uploadedPath).toMatch(
      new RegExp(`^${USER_ID}/[0-9a-f-]{36}\\.pdf$`)
    );
    expect(uploadedPath).not.toContain("cbc-2026");
    expect(uploadOpts).toEqual({
      contentType: "application/pdf",
      upsert: false,
    });

    if (res.ok) {
      expect(res.data.id).toBe(DOC_ID);
      expect("storage_path" in res.data).toBe(false);
    }
  });

  it("rejects cross-patient related_condition_id before uploading to Storage", async () => {
    const uploadFn = vi.fn();
    const condMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const condSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ maybeSingle: condMaybeSingle }),
      }),
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return { select: condSelect };
      }),
      storage: { from: vi.fn(() => ({ upload: uploadFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await uploadMedicalDocument(supabase, {
      file: {
        originalFilename: "scan.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      metadata: {
        title: "MRI Report",
        category: "imaging_reports",
        relatedConditionId: "99999999-9999-4999-8999-999999999999",
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("ownership_failure");
    }
    expect(uploadFn).not.toHaveBeenCalled();
  });

  it("returns storage_upload_failure and skips metadata insert when upload fails", async () => {
    const uploadFn = vi
      .fn()
      .mockResolvedValue({ data: null, error: { message: "Bucket error" } });
    const insertFn = vi.fn();

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return { insert: insertFn };
      }),
      storage: { from: vi.fn(() => ({ upload: uploadFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await uploadMedicalDocument(supabase, {
      file: {
        originalFilename: "report.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      metadata: {
        title: "Lab Panel",
        category: "laboratory_reports",
      },
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("storage_upload_failure");
    }
    expect(insertFn).not.toHaveBeenCalled();
  });

  it("attempts Storage cleanup and preserves DB causeCode if metadata insertion fails", async () => {
    const uploadFn = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const removeFn = vi.fn().mockResolvedValue({ data: [], error: null });

    const singleFn = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "23514", message: "check constraint violation" },
    });
    const insertFn = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ single: singleFn }),
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return { insert: insertFn };
      }),
      storage: { from: vi.fn(() => ({ upload: uploadFn, remove: removeFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await uploadMedicalDocument(supabase, {
      file: {
        originalFilename: "report.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      metadata: {
        title: "Lab Panel",
        category: "laboratory_reports",
      },
    });

    expect(res.ok).toBe(false);
    expect(uploadFn).toHaveBeenCalledTimes(1);
    const uploadedPath = uploadFn.mock.calls[0]?.[0] as string;
    expect(removeFn).toHaveBeenCalledWith([uploadedPath]);
    if (!res.ok) {
      expect(res.error.code).toBe("metadata_insertion_failure");
      expect(res.error.cleanupAttempted).toBe(true);
      expect(res.error.cleanupSucceeded).toBe(true);
      expect(res.error.causeCode).toBe("constraint_violation");
    }
  });
});

describe("medical-documents.service list, get, signedUrl, update & delete", () => {
  it("lists patient-owned documents with sanitized search and category filtering", async () => {
    const rangeFn = vi.fn().mockResolvedValue({
      data: [sampleDocRow],
      count: 1,
      error: null,
    });
    const orderFn = vi.fn().mockReturnValue({ range: rangeFn });
    const orFn = vi.fn().mockReturnValue({ order: orderFn });
    const eqCatFn = vi.fn().mockReturnValue({ or: orFn });
    const eqPatientFn = vi.fn().mockReturnValue({ eq: eqCatFn });
    const selectFn = vi.fn().mockReturnValue({ eq: eqPatientFn });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return { select: selectFn };
      }),
    } as unknown as SupabaseClient<Database>;

    const res = await listMedicalDocuments(supabase, {
      category: "laboratory_reports",
      query: "CBC,() 100%",
      sortBy: "uploaded_desc",
      page: 1,
      pageSize: 10,
    });

    expect(res.ok).toBe(true);
    expect(eqPatientFn).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    expect(eqCatFn).toHaveBeenCalledWith("category", "laboratory_reports");
    expect(orFn).toHaveBeenCalledWith(
      "title.ilike.%CBC 100\\%%,original_filename.ilike.%CBC 100\\%%,issuing_organization.ilike.%CBC 100\\%%"
    );
    if (res.ok) {
      expect(res.data.totalCount).toBe(1);
      expect("storage_path" in (res.data.items[0] ?? {})).toBe(false);
    }
  });

  it("creates a short-lived signed URL only after verifying ownership and path prefix", async () => {
    const createSignedUrlFn = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://example.supabase.co/storage/v1/object/sign/medical-documents/..." },
      error: null,
    });
    const docMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: DOC_ID,
        patient_id: PROFILE_ID,
        storage_path: `${USER_ID}/file.pdf`,
        original_filename: "cbc-2026.pdf",
        mime_type: "application/pdf",
      },
      error: null,
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: docMaybeSingle }),
            }),
          }),
        };
      }),
      storage: { from: vi.fn(() => ({ createSignedUrl: createSignedUrlFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await createDocumentSignedUrl(supabase, DOC_ID, {
      download: true,
      expiresInSeconds: 9999,
    });

    expect(res.ok).toBe(true);
    // Clamped to 300s max
    expect(createSignedUrlFn).toHaveBeenCalledWith(`${USER_ID}/file.pdf`, 300, {
      download: "cbc-2026.pdf",
    });
  });

  it("updates only whitelisted metadata fields and rejects forbidden fields", async () => {
    const { storage_path: _sp, ...safeRow } = sampleDocRow;
    void _sp;

    const existingMaybe = vi
      .fn()
      .mockResolvedValue({ data: { id: DOC_ID, patient_id: PROFILE_ID }, error: null });
    const updateSingle = vi.fn().mockResolvedValue({
      data: { ...safeRow, title: "Updated Title" },
      error: null,
    });
    const updateFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({ single: updateSingle }),
        }),
      }),
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: existingMaybe }),
            }),
          }),
          update: updateFn,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const forbiddenAttempt = await updateMedicalDocumentMetadata(
      supabase,
      DOC_ID,
      {
        title: "Updated Title",
        category: "laboratory_reports",
        storage_path: "attacker/other.pdf",
      }
    );
    expect(forbiddenAttempt.ok).toBe(false);
    if (!forbiddenAttempt.ok) {
      expect(forbiddenAttempt.error.code).toBe("invalid_metadata");
    }
    expect(updateFn).not.toHaveBeenCalled();

    const okAttempt = await updateMedicalDocumentMetadata(supabase, DOC_ID, {
      title: "Updated Title",
      category: "laboratory_reports",
      documentDate: "2026-10-01",
      issuingOrganization: "City Diagnostics",
      issuingAuthority: "Dr. Nair",
      description: "Updated note",
      relatedConditionId: null,
    });
    expect(okAttempt.ok).toBe(true);
    expect(updateFn).toHaveBeenCalledWith({
      title: "Updated Title",
      category: "laboratory_reports",
      document_date: "2026-10-01",
      issuing_organization: "City Diagnostics",
      issuing_authority: "Dr. Nair",
      description: "Updated note",
      related_condition_id: null,
      related_allergy_id: null,
      related_medication_id: null,
      related_encounter_id: null,
    });
  });

  it("does not delete metadata row if Storage deletion fails", async () => {
    const removeFn = vi
      .fn()
      .mockResolvedValue({ data: null, error: { message: "Storage error" } });
    const deleteFn = vi.fn();

    const docMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: DOC_ID, patient_id: PROFILE_ID, storage_path: `${USER_ID}/x.pdf` },
      error: null,
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: docMaybeSingle }),
            }),
          }),
          delete: deleteFn,
        };
      }),
      storage: { from: vi.fn(() => ({ remove: removeFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await deleteMedicalDocument(supabase, DOC_ID);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("storage_deletion_failure");
    }
    expect(deleteFn).not.toHaveBeenCalled();
  });

  it("reports metadata_deletion_failure with partialFailure when metadata delete fails after Storage removal", async () => {
    const removeFn = vi.fn().mockResolvedValue({ data: [], error: null });
    const deleteSelectFn = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "42501", message: "delete blocked" },
    });
    const deleteFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ select: deleteSelectFn }),
      }),
    });

    const docMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: DOC_ID, patient_id: PROFILE_ID, storage_path: `${USER_ID}/x.pdf` },
      error: null,
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: docMaybeSingle }),
            }),
          }),
          delete: deleteFn,
        };
      }),
      storage: { from: vi.fn(() => ({ remove: removeFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await deleteMedicalDocument(supabase, DOC_ID);
    expect(removeFn).toHaveBeenCalledWith([`${USER_ID}/x.pdf`]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("metadata_deletion_failure");
      expect(res.error.partialFailure).toBe(true);
      expect(res.error.documentId).toBe(DOC_ID);
      expect(res.error.causeCode).toBe("unauthorized");
    }
  });

  it("deletes Storage object and metadata cleanly on happy path", async () => {
    const removeFn = vi.fn().mockResolvedValue({ data: [], error: null });
    const deleteSelectFn = vi
      .fn()
      .mockResolvedValue({ data: [{ id: DOC_ID }], error: null });
    const deleteFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ select: deleteSelectFn }),
      }),
    });
    const docMaybeSingle = vi.fn().mockResolvedValue({
      data: { id: DOC_ID, patient_id: PROFILE_ID, storage_path: `${USER_ID}/x.pdf` },
      error: null,
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: docMaybeSingle }),
            }),
          }),
          delete: deleteFn,
        };
      }),
      storage: { from: vi.fn(() => ({ remove: removeFn })) },
    } as unknown as SupabaseClient<Database>;

    const res = await deleteMedicalDocument(supabase, DOC_ID);
    expect(res).toEqual({ ok: true, data: { deletedId: DOC_ID } });
  });

  it("rejects cross-patient document access and handles signed URL generation errors", async () => {
    const missingMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const supabaseMissing = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: missingMaybeSingle }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const crossGet = await getMedicalDocumentById(supabaseMissing, DOC_ID);
    expect(crossGet.ok).toBe(false);
    if (!crossGet.ok) {
      expect(crossGet.error.code).toBe("ownership_failure");
    }

    const crossSigned = await createDocumentSignedUrl(supabaseMissing, DOC_ID);
    expect(crossSigned.ok).toBe(false);
    if (!crossSigned.ok) {
      expect(crossSigned.error.code).toBe("ownership_failure");
    }

    const validDocMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: DOC_ID,
        patient_id: PROFILE_ID,
        storage_path: `${USER_ID}/file.pdf`,
        original_filename: "cbc-2026.pdf",
        mime_type: "application/pdf",
      },
      error: null,
    });
    const supabaseSignFail = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: validDocMaybeSingle }),
            }),
          }),
        };
      }),
      storage: {
        from: vi.fn(() => ({
          createSignedUrl: vi
            .fn()
            .mockResolvedValue({ data: null, error: { message: "Sign error" } }),
        })),
      },
    } as unknown as SupabaseClient<Database>;

    const signFailRes = await createDocumentSignedUrl(supabaseSignFail, DOC_ID);
    expect(signFailRes.ok).toBe(false);
    if (!signFailRes.ok) {
      expect(signFailRes.error.code).toBe("signed_url_failure");
    }
  });

  it("blocks unauthorized verification metadata and clinician_reported spoofing on upload", async () => {
    const uploadFn = vi.fn();
    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        throw new Error(`Unexpected table ${table}`);
      }),
      storage: { from: vi.fn(() => ({ upload: uploadFn })) },
    } as unknown as SupabaseClient<Database>;

    const baseFile = {
      originalFilename: "lab.pdf",
      mimeType: "application/pdf",
      size: PDF_BYTES.byteLength,
      bytes: PDF_BYTES,
    };

    const verifySpoof = await uploadMedicalDocument(supabase, {
      file: baseFile,
      metadata: {
        title: "Lab Panel",
        category: "laboratory_reports",
        source: "laboratory_report",
        verification_status: "verified",
      },
    });
    expect(verifySpoof.ok).toBe(false);
    if (!verifySpoof.ok) {
      expect(verifySpoof.error.code).toBe("ownership_failure");
    }

    const clinicianSpoof = await uploadMedicalDocument(supabase, {
      file: baseFile,
      metadata: {
        title: "Lab Panel",
        category: "laboratory_reports",
        source: "clinician_reported",
      },
    });
    expect(clinicianSpoof.ok).toBe(false);
    if (!clinicianSpoof.ok) {
      expect(clinicianSpoof.error.code).toBe("ownership_failure");
    }

    const restrictedSource = await uploadMedicalDocument(supabase, {
      file: baseFile,
      metadata: {
        title: "Lab Panel",
        category: "laboratory_reports",
        source: "laboratory_report",
      },
    });
    expect(restrictedSource.ok).toBe(false);
    if (!restrictedSource.ok) {
      expect(restrictedSource.error.code).toBe("ownership_failure");
    }

    expect(uploadFn).not.toHaveBeenCalled();
  });

  it("validates related_allergy_id ownership on upload and unlinks without deleting document", async () => {
    const ALLERGY_ID = "55555555-5555-4555-8555-555555555555";
    const uploadFn = vi.fn();
    const allergyMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: null, error: null });

    const supabaseCrossAllergy = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        if (table === "patient_allergies") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({ maybeSingle: allergyMaybeSingle }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
      storage: { from: vi.fn(() => ({ upload: uploadFn })) },
    } as unknown as SupabaseClient<Database>;

    const crossAttempt = await uploadMedicalDocument(supabaseCrossAllergy, {
      file: {
        originalFilename: "allergy-test.pdf",
        mimeType: "application/pdf",
        size: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      },
      metadata: {
        title: "Skin Prick Report",
        category: "laboratory_reports",
        relatedAllergyId: ALLERGY_ID,
      },
    });
    expect(crossAttempt.ok).toBe(false);
    if (!crossAttempt.ok) {
      expect(crossAttempt.error.code).toBe("ownership_failure");
    }
    expect(uploadFn).not.toHaveBeenCalled();

    const updateSingle = vi.fn().mockResolvedValue({
      data: {
        ...sampleDocRow,
        related_condition_id: null,
        related_allergy_id: null,
      },
      error: null,
    });
    const updateFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({ single: updateSingle }),
        }),
      }),
    });

    const supabaseUnlink = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileTableMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi
                  .fn()
                  .mockResolvedValue({ data: { id: DOC_ID, patient_id: PROFILE_ID }, error: null }),
              }),
            }),
          }),
          update: updateFn,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const unlinkRes = await updateMedicalDocumentAssociation(
      supabaseUnlink,
      DOC_ID,
      { targetType: "allergy", targetId: null }
    );
    expect(unlinkRes.ok).toBe(true);
    expect(updateFn).toHaveBeenCalledWith({ related_allergy_id: null });
  });
});
