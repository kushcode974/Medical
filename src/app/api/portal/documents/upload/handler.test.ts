import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_DOCUMENT_FILE_SIZE_BYTES } from "@/lib/validations/documents";
import { handleDocumentUploadFormData } from "@/app/api/portal/documents/upload/handler";
import type { Database, PatientProfileRow } from "@/types/database";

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

function makeUploadFormData(file?: File | null, overrides?: Record<string, string>) {
  const fd = new FormData();
  if (file) {
    fd.append("file", file);
  }
  fd.append("title", overrides?.title ?? "Complete Blood Count Report");
  fd.append("category", overrides?.category ?? "laboratory_reports");
  fd.append("documentDate", overrides?.documentDate ?? "2026-11-15");
  fd.append("issuingOrganization", overrides?.issuingOrganization ?? "Sterling Hospital");
  fd.append("issuingAuthority", overrides?.issuingAuthority ?? "Department of Pathology");
  fd.append("description", overrides?.description ?? "Annual CBC lab work.");
  fd.append("relatedConditionId", overrides?.relatedConditionId ?? "");
  return fd;
}

describe("handleDocumentUploadFormData API handler", () => {
  it("rejects requests without a file or with an empty file", async () => {
    const supabase = {} as unknown as SupabaseClient<Database>;

    const missing = await handleDocumentUploadFormData(supabase, makeUploadFormData(null));
    expect(missing.status).toBe(400);
    expect(missing.body.error?.code).toBe("invalid_file");

    const emptyFile = new File([], "empty.pdf", { type: "application/pdf" });
    const emptyRes = await handleDocumentUploadFormData(
      supabase,
      makeUploadFormData(emptyFile)
    );
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.error?.code).toBe("invalid_file");
  });

  it("rejects files exceeding 10 MB before buffering into memory", async () => {
    const arrayBufferSpy = vi.fn();
    const oversizedMockFile = {
      name: "huge.pdf",
      type: "application/pdf",
      size: MAX_DOCUMENT_FILE_SIZE_BYTES + 1024,
      arrayBuffer: arrayBufferSpy,
    };
    const fakeFormData = {
      get: (key: string) => (key === "file" ? oversizedMockFile : ""),
    } as unknown as FormData;

    const res = await handleDocumentUploadFormData(
      {} as unknown as SupabaseClient<Database>,
      fakeFormData
    );
    expect(res.status).toBe(413);
    expect(res.body.error?.code).toBe("file_too_large");
    expect(arrayBufferSpy).not.toHaveBeenCalled();
  });

  it("returns 401 when user authentication is missing or expired", async () => {
    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    } as unknown as SupabaseClient<Database>;

    const file = new File([PDF_BYTES], "cbc.pdf", { type: "application/pdf" });
    const res = await handleDocumentUploadFormData(
      supabase,
      makeUploadFormData(file)
    );
    expect(res.status).toBe(401);
    expect(res.body.error?.code).toBe("authentication_failure");
  });

  it("returns 415 for unsupported file formats and 403 for cross-patient conditions", async () => {
    const makeAuthedSupabase = (conditionFound: boolean) =>
      ({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: {
              user: {
                id: USER_ID,
                email: "maya@example.com",
                email_confirmed_at: "2026-12-10T10:00:00Z",
              },
            },
            error: null,
          }),
        },
        from: vi.fn((table: string) => {
          if (table === "patient_profiles") {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi
                    .fn()
                    .mockResolvedValue({ data: sampleProfile, error: null }),
                }),
              }),
            };
          }
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: conditionFound
                      ? { id: CONDITION_ID, patient_id: PROFILE_ID }
                      : null,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }),
      }) as unknown as SupabaseClient<Database>;

    const badFile = new File(["<script>alert(1)</script>"], "evil.html", {
      type: "text/html",
    });
    const badFormatRes = await handleDocumentUploadFormData(
      makeAuthedSupabase(true),
      makeUploadFormData(badFile)
    );
    expect(badFormatRes.status).toBe(415);
    expect(badFormatRes.body.error?.code).toBe("unsupported_file_format");

    const pdfFile = new File([PDF_BYTES], "cbc.pdf", { type: "application/pdf" });
    const crossCondRes = await handleDocumentUploadFormData(
      makeAuthedSupabase(false),
      makeUploadFormData(pdfFile, {
        relatedConditionId: "99999999-9999-4999-8999-999999999999",
      })
    );
    expect(crossCondRes.status).toBe(403);
    expect(crossCondRes.body.error?.code).toBe("ownership_failure");
  });

  it("uploads valid file and returns 201 with safe metadata", async () => {
    const uploadFn = vi.fn().mockResolvedValue({ data: { path: "ok" }, error: null });
    const insertedDoc = {
      id: DOC_ID,
      patient_id: PROFILE_ID,
      related_condition_id: null,
      title: "Complete Blood Count Report",
      category: "laboratory_reports" as const,
      original_filename: "cbc.pdf",
      mime_type: "application/pdf" as const,
      file_size: PDF_BYTES.byteLength,
      document_date: "2026-11-15",
      issuing_organization: "Sterling Hospital",
      issuing_authority: "Department of Pathology",
      description: "Annual CBC lab work.",
      created_at: "2026-12-10T18:00:00Z",
      updated_at: "2026-12-10T18:00:00Z",
    };

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "maya@example.com",
              email_confirmed_at: "2026-12-10T10:00:00Z",
            },
          },
          error: null,
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi
                  .fn()
                  .mockResolvedValue({ data: sampleProfile, error: null }),
              }),
            }),
          };
        }
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: insertedDoc, error: null }),
            }),
          }),
        };
      }),
      storage: {
        from: vi.fn(() => ({ upload: uploadFn })),
      },
    } as unknown as SupabaseClient<Database>;

    const pdfFile = new File([PDF_BYTES], "cbc.pdf", { type: "application/pdf" });
    const res = await handleDocumentUploadFormData(
      supabase,
      makeUploadFormData(pdfFile)
    );

    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.data?.id).toBe(DOC_ID);
    expect(res.body.data?.title).toBe("Complete Blood Count Report");
    expect("storage_path" in (res.body.data ?? {})).toBe(false);
  });
});
