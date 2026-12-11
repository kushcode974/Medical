import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  deleteDocumentCore,
  fetchDocumentsListCore,
  getSignedDocumentAccessCore,
  updateDocumentMetadataCore,
} from "@/app/(portal)/portal/documents/document-actions";
import type {
  Database,
  MedicalDocumentRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const DOC_ID = "33333333-3333-4333-8333-333333333333";
const CONDITION_ID = "44444444-4444-4444-8444-444444444444";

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

const sampleDocRow: Omit<MedicalDocumentRow, "storage_path"> = {
  id: DOC_ID,
  patient_id: PROFILE_ID,
  related_condition_id: CONDITION_ID,
  related_allergy_id: null,
  related_medication_id: null,
  related_encounter_id: null,
  title: "CBC Blood Panel",
  category: "laboratory_reports",
  original_filename: "cbc-2026.pdf",
  mime_type: "application/pdf",
  file_size: 4096,
  document_date: "2026-10-01",
  issuing_organization: "Sterling Hospital",
  issuing_authority: "Department of Pathology",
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

function makeProfileMock(profile: PatientProfileRow | null = sampleProfile) {
  return {
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
      }),
    }),
  };
}

describe("Stage 6C document-actions core (library, preview, download, edit)", () => {
  it("lists patient documents with search, category, sort, and pagination", async () => {
    const rangeFn = vi.fn().mockResolvedValue({
      data: [sampleDocRow],
      count: 15,
      error: null,
    });
    const order2Fn = vi.fn().mockReturnValue({ range: rangeFn });
    const order1Fn = vi.fn().mockReturnValue({ order: order2Fn });
    const orFn = vi.fn().mockReturnValue({ order: order1Fn });
    const eqCatFn = vi.fn().mockReturnValue({ or: orFn });
    const eqPatientFn = vi.fn().mockReturnValue({ eq: eqCatFn });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
        return {
          select: vi.fn().mockReturnValue({ eq: eqPatientFn }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const res = await fetchDocumentsListCore(
      supabase,
      {
        query: "Sterling",
        category: "laboratory_reports",
        sortBy: "document_date_desc",
        page: 2,
        pageSize: 10,
      },
      USER_ID
    );

    expect(res.ok).toBe(true);
    expect(eqPatientFn).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    expect(eqCatFn).toHaveBeenCalledWith("category", "laboratory_reports");
    expect(rangeFn).toHaveBeenCalledWith(10, 19);
    if (res.ok) {
      expect(res.data.totalCount).toBe(15);
      expect(res.data.items).toHaveLength(1);
    }
  });

  it("rejects unauthenticated library access", async () => {
    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    } as unknown as SupabaseClient<Database>;

    const res = await fetchDocumentsListCore(supabase, {});
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("authentication_failure");
    }
  });

  it("mints preview and download signed URLs and supports refreshing expired links", async () => {
    const createSignedUrlFn = vi
      .fn()
      .mockResolvedValueOnce({
        data: { signedUrl: "https://example.supabase.co/signed-preview-1" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { signedUrl: "https://example.supabase.co/signed-preview-2" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { signedUrl: "https://example.supabase.co/signed-download-1" },
        error: null,
      });

    const docMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: DOC_ID,
        patient_id: PROFILE_ID,
        storage_path: `${USER_ID}/abc.pdf`,
        original_filename: "cbc-2026.pdf",
        mime_type: "application/pdf",
      },
      error: null,
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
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

    const preview1 = await getSignedDocumentAccessCore(supabase, DOC_ID, {
      download: false,
      expiresInSeconds: 120,
      expectedUserId: USER_ID,
    });
    expect(preview1.ok).toBe(true);
    if (preview1.ok) {
      expect(preview1.data.signedUrl).toContain("signed-preview-1");
      expect(preview1.data.expiresInSeconds).toBe(120);
    }

    const refreshed = await getSignedDocumentAccessCore(supabase, DOC_ID, {
      download: false,
      expiresInSeconds: 120,
      expectedUserId: USER_ID,
    });
    expect(refreshed.ok).toBe(true);
    if (refreshed.ok) {
      expect(refreshed.data.signedUrl).toContain("signed-preview-2");
    }

    const download = await getSignedDocumentAccessCore(supabase, DOC_ID, {
      download: true,
      expiresInSeconds: 120,
      expectedUserId: USER_ID,
    });
    expect(download.ok).toBe(true);
    expect(createSignedUrlFn).toHaveBeenLastCalledWith(
      `${USER_ID}/abc.pdf`,
      120,
      { download: "cbc-2026.pdf" }
    );
  });

  it("rejects cross-patient preview/download and unauthorized edits", async () => {
    const missingDoc = vi.fn().mockResolvedValue({ data: null, error: null });
    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: missingDoc }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const previewRes = await getSignedDocumentAccessCore(supabase, DOC_ID, {
      download: false,
      expectedUserId: USER_ID,
    });
    expect(previewRes.ok).toBe(false);
    if (!previewRes.ok) {
      expect(previewRes.error.code).toBe("ownership_failure");
    }

    const editRes = await updateDocumentMetadataCore(
      supabase,
      DOC_ID,
      {
        title: "Attempted Cross Edit",
        category: "laboratory_reports",
      },
      USER_ID
    );
    expect(editRes.ok).toBe(false);
    if (!editRes.ok) {
      expect(editRes.error.code).toBe("ownership_failure");
    }
  });

  it("updates permitted metadata fields cleanly and blocks immutable fields", async () => {
    const updateSingle = vi.fn().mockResolvedValue({
      data: { ...sampleDocRow, title: "Updated CBC Panel" },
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
        if (table === "patient_profiles") return makeProfileMock();
        if (table === "medical_conditions") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: CONDITION_ID, patient_id: PROFILE_ID },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: DOC_ID, patient_id: PROFILE_ID },
                  error: null,
                }),
              }),
            }),
          }),
          update: updateFn,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const immutableAttempt = await updateDocumentMetadataCore(
      supabase,
      DOC_ID,
      {
        title: "Updated CBC Panel",
        category: "laboratory_reports",
        original_filename: "renamed.pdf",
      },
      USER_ID
    );
    expect(immutableAttempt.ok).toBe(false);
    if (!immutableAttempt.ok) {
      expect(immutableAttempt.error.code).toBe("invalid_metadata");
    }
    expect(updateFn).not.toHaveBeenCalled();

    const validUpdate = await updateDocumentMetadataCore(
      supabase,
      DOC_ID,
      {
        title: "Updated CBC Panel",
        category: "laboratory_reports",
        documentDate: "2026-10-02",
        issuingOrganization: "Sterling Hospital",
        issuingAuthority: "Dr. Nair",
        description: "Updated follow-up notes",
        relatedConditionId: CONDITION_ID,
      },
      USER_ID
    );

    expect(validUpdate.ok).toBe(true);
    expect(updateFn).toHaveBeenCalledWith({
      title: "Updated CBC Panel",
      category: "laboratory_reports",
      document_date: "2026-10-02",
      issuing_organization: "Sterling Hospital",
      issuing_authority: "Dr. Nair",
      description: "Updated follow-up notes",
      related_condition_id: CONDITION_ID,
      related_allergy_id: null,
      related_medication_id: null,
      related_encounter_id: null,
    });
  });

  it("deletes Storage object then metadata for authenticated owner", async () => {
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
      data: {
        id: DOC_ID,
        patient_id: PROFILE_ID,
        storage_path: `${USER_ID}/cbc-2026.pdf`,
      },
      error: null,
    });

    const supabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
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

    const res = await deleteDocumentCore(supabase, DOC_ID, USER_ID);
    expect(res).toEqual({ ok: true, data: { deletedId: DOC_ID } });
    expect(removeFn).toHaveBeenCalledWith([`${USER_ID}/cbc-2026.pdf`]);
    expect(deleteFn).toHaveBeenCalledTimes(1);
  });

  it("rejects unauthenticated, unverified, invalid-UUID, and mismatched-storage-prefix deletions", async () => {
    const invalidRes = await deleteDocumentCore(
      {} as unknown as SupabaseClient<Database>,
      "not-a-uuid",
      USER_ID
    );
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.error.code).toBe("invalid_metadata");
    }

    const unverifiedSupabase = {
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

    const unverifiedRes = await deleteDocumentCore(
      unverifiedSupabase,
      DOC_ID,
      USER_ID
    );
    expect(unverifiedRes.ok).toBe(false);
    if (!unverifiedRes.ok) {
      expect(unverifiedRes.error.code).toBe("authentication_failure");
    }

    // Mismatched storage_path prefix belonging to a different user UUID must be rejected
    const removeFn = vi.fn();
    const mismatchedPrefixSupabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: DOC_ID,
                    patient_id: PROFILE_ID,
                    storage_path: "99999999-9999-4999-8999-999999999999/other.pdf",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }),
      storage: { from: vi.fn(() => ({ remove: removeFn })) },
    } as unknown as SupabaseClient<Database>;

    const mismatchRes = await deleteDocumentCore(
      mismatchedPrefixSupabase,
      DOC_ID,
      USER_ID
    );
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.error.code).toBe("ownership_failure");
    }
    expect(removeFn).not.toHaveBeenCalled();
  });

  it("handles Storage deletion failure without deleting metadata, and reports partialFailure when metadata delete fails", async () => {
    const deleteFn = vi.fn();
    const docMaybeSingle = vi.fn().mockResolvedValue({
      data: {
        id: DOC_ID,
        patient_id: PROFILE_ID,
        storage_path: `${USER_ID}/cbc-2026.pdf`,
      },
      error: null,
    });

    const storageFailSupabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: docMaybeSingle }),
            }),
          }),
          delete: deleteFn,
        };
      }),
      storage: {
        from: vi.fn(() => ({
          remove: vi
            .fn()
            .mockResolvedValue({ data: null, error: { message: "Bucket error" } }),
        })),
      },
    } as unknown as SupabaseClient<Database>;

    const storageFailRes = await deleteDocumentCore(
      storageFailSupabase,
      DOC_ID,
      USER_ID
    );
    expect(storageFailRes.ok).toBe(false);
    if (!storageFailRes.ok) {
      expect(storageFailRes.error.code).toBe("storage_deletion_failure");
      expect(storageFailRes.error.partialFailure).toBeUndefined();
    }
    expect(deleteFn).not.toHaveBeenCalled();

    const partialFailSupabase = {
      auth: makeVerifiedAuth(),
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return makeProfileMock();
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: docMaybeSingle }),
            }),
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockResolvedValue({
                  data: null,
                  error: { code: "42501", message: "raw postgres detail" },
                }),
              }),
            }),
          }),
        };
      }),
      storage: {
        from: vi.fn(() => ({
          remove: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
      },
    } as unknown as SupabaseClient<Database>;

    const partialRes = await deleteDocumentCore(
      partialFailSupabase,
      DOC_ID,
      USER_ID
    );
    expect(partialRes.ok).toBe(false);
    if (!partialRes.ok) {
      expect(partialRes.error.code).toBe("metadata_deletion_failure");
      expect(partialRes.error.partialFailure).toBe(true);
      expect(partialRes.error.message).not.toContain("raw postgres detail");
    }
  });
});
