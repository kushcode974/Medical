import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUserMock = vi.fn();
const createSupabaseServerClientMock = vi.fn();
const handleDocumentUploadFormDataMock = vi.fn();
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

vi.mock("@/app/api/portal/documents/upload/handler", () => ({
  handleDocumentUploadFormData: handleDocumentUploadFormDataMock,
}));

describe("POST /api/portal/documents/upload auth pre-check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 before parsing multipart formData when unauthenticated or unverified", async () => {
    const { POST } = await import("./route");
    const formDataSpy = vi.fn();

    getCurrentUserMock.mockResolvedValueOnce(null);
    const unauthReq = { formData: formDataSpy } as unknown as Request;
    const res1 = await POST(unauthReq);
    expect(res1.status).toBe(401);
    expect(formDataSpy).not.toHaveBeenCalled();
    expect(handleDocumentUploadFormDataMock).not.toHaveBeenCalled();

    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-1",
      email_confirmed_at: null,
    });
    const unverifiedReq = { formData: formDataSpy } as unknown as Request;
    const res2 = await POST(unverifiedReq);
    expect(res2.status).toBe(401);
    expect(formDataSpy).not.toHaveBeenCalled();
    expect(handleDocumentUploadFormDataMock).not.toHaveBeenCalled();
  });
});
