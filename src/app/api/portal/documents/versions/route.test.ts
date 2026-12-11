import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_DOCUMENT_FILE_SIZE_BYTES } from "@/lib/validations/documents";

const getCurrentUserMock = vi.fn();
const createSupabaseServerClientMock = vi.fn();
const uploadMedicalDocumentVersionMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: getCurrentUserMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
}));

vi.mock("@/services/medical-documents.service", () => ({
  uploadMedicalDocumentVersion: uploadMedicalDocumentVersionMock,
}));

describe("POST /api/portal/documents/versions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 before parsing formData when unauthenticated or unverified", async () => {
    const { POST } = await import("./route");
    const formDataSpy = vi.fn();

    getCurrentUserMock.mockResolvedValueOnce(null);
    const res1 = await POST({ formData: formDataSpy } as unknown as Request);
    expect(res1.status).toBe(401);
    expect(formDataSpy).not.toHaveBeenCalled();

    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-1",
      email_confirmed_at: null,
    });
    const res2 = await POST({ formData: formDataSpy } as unknown as Request);
    expect(res2.status).toBe(401);
    expect(formDataSpy).not.toHaveBeenCalled();
  });

  it("rejects files exceeding 10 MB with 413 and forwards valid version uploads cleanly", async () => {
    const { POST } = await import("./route");

    getCurrentUserMock.mockResolvedValueOnce({
      id: "11111111-1111-4111-8111-111111111111",
      email_confirmed_at: "2026-12-10T10:00:00Z",
    });

    const oversizedMap: Record<string, unknown> = {
      documentId: "33333333-3333-4333-8333-333333333333",
      file: {
        name: "huge.pdf",
        type: "application/pdf",
        size: MAX_DOCUMENT_FILE_SIZE_BYTES + 1,
        arrayBuffer: vi.fn(),
      },
    };
    const oversizedFormData = {
      get: (key: string) => oversizedMap[key] ?? null,
    };

    const resTooLarge = await POST({
      formData: vi.fn().mockResolvedValue(oversizedFormData),
    } as unknown as Request);
    expect(resTooLarge.status).toBe(413);
    expect(uploadMedicalDocumentVersionMock).not.toHaveBeenCalled();

    getCurrentUserMock.mockResolvedValueOnce({
      id: "11111111-1111-4111-8111-111111111111",
      email_confirmed_at: "2026-12-10T10:00:00Z",
    });
    createSupabaseServerClientMock.mockResolvedValueOnce({});
    uploadMedicalDocumentVersionMock.mockResolvedValueOnce({
      ok: true,
      data: {
        id: "ver-2",
        patient_id: "pat-1",
        document_id: "33333333-3333-4333-8333-333333333333",
        version_number: 2,
        original_filename: "report-v2.pdf",
        mime_type: "application/pdf",
        file_size: 1200,
        uploaded_by_user_id: "11111111-1111-4111-8111-111111111111",
        version_notes: "Updated report",
        is_latest: true,
        created_at: "2026-12-11T12:00:00Z",
      },
    });

    const validMap: Record<string, unknown> = {
      documentId: "33333333-3333-4333-8333-333333333333",
      versionNotes: "Updated report",
      file: {
        name: "report-v2.pdf",
        type: "application/pdf",
        size: 8,
        arrayBuffer: vi
          .fn()
          .mockResolvedValue(new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer),
      },
    };
    const validFormData = {
      get: (key: string) => validMap[key] ?? null,
    };

    const resOk = await POST({
      formData: vi.fn().mockResolvedValue(validFormData),
    } as unknown as Request);
    expect(resOk.status).toBe(201);
    expect(uploadMedicalDocumentVersionMock).toHaveBeenCalledTimes(1);
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/documents");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/timeline");
  });
});
