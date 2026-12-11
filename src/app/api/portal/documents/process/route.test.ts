import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUserMock = vi.fn();
const createSupabaseServerClientMock = vi.fn();
const getPatientDocumentIntelligenceDataMock = vi.fn();
const processDocumentForPatientMock = vi.fn();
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

vi.mock("@/services/document-intelligence.service", () => ({
  getPatientDocumentIntelligenceData: getPatientDocumentIntelligenceDataMock,
  processDocumentForPatient: processDocumentForPatientMock,
}));

describe("/api/portal/documents/process route auth & validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST returns 401 before parsing JSON body when unauthenticated or unverified", async () => {
    const { POST } = await import("./route");
    const jsonSpy = vi.fn();

    getCurrentUserMock.mockResolvedValueOnce(null);
    const res1 = await POST({ json: jsonSpy } as unknown as Request);
    expect(res1.status).toBe(401);
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(processDocumentForPatientMock).not.toHaveBeenCalled();

    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-1",
      email_confirmed_at: null,
    });
    const res2 = await POST({ json: jsonSpy } as unknown as Request);
    expect(res2.status).toBe(401);
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(processDocumentForPatientMock).not.toHaveBeenCalled();
  });

  it("POST rejects malformed documentId with 400", async () => {
    const { POST } = await import("./route");
    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-1",
      email_confirmed_at: "2026-12-01T00:00:00Z",
    });

    const req = new Request("http://localhost:3000/api/portal/documents/process", {
      method: "POST",
      body: JSON.stringify({ documentId: "not-a-uuid" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(processDocumentForPatientMock).not.toHaveBeenCalled();
  });

  it("POST delegates authenticated verified patient request and revalidates portal paths", async () => {
    const { POST } = await import("./route");
    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-1",
      email_confirmed_at: "2026-12-01T00:00:00Z",
    });
    createSupabaseServerClientMock.mockResolvedValueOnce({ fake: true });
    processDocumentForPatientMock.mockResolvedValueOnce({
      ok: true,
      data: {
        storageMode: "local_sandbox_migration_0012_pending",
        job: { id: "job-1", status: "succeeded" },
        candidates: [],
      },
    });

    const docId = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
    const req = new Request("http://localhost:3000/api/portal/documents/process", {
      method: "POST",
      body: JSON.stringify({ documentId: docId }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(processDocumentForPatientMock).toHaveBeenCalledWith(
      { fake: true },
      {
        documentId: docId,
        documentVersionId: null,
        expectedUserId: "user-1",
        forceRetry: undefined,
      }
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-records");
  });

  it("GET rejects unauthenticated requests with 401", async () => {
    const { GET } = await import("./route");
    getCurrentUserMock.mockResolvedValueOnce(null);

    const req = new Request("http://localhost:3000/api/portal/documents/process");
    const res = await GET(req);
    expect(res.status).toBe(401);
    expect(getPatientDocumentIntelligenceDataMock).not.toHaveBeenCalled();
  });
});
