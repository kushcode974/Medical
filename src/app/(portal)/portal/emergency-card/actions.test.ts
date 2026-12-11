import { describe, expect, it, vi } from "vitest";

const { getCurrentUserMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: getCurrentUserMock,
}));

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
}));

import { loadEmergencyCardAction } from "@/app/(portal)/portal/emergency-card/actions";

describe("loadEmergencyCardAction auth guard", () => {
  it("rejects unauthenticated or unverified callers before querying medical data", async () => {
    getCurrentUserMock.mockResolvedValueOnce(null);
    const anonResult = await loadEmergencyCardAction();
    expect(anonResult).toEqual({
      ok: false,
      unauthenticated: true,
      message:
        "Your session is missing or expired. Sign in again to view your Emergency Card.",
    });

    getCurrentUserMock.mockResolvedValueOnce({
      id: "user-unverified",
      email_confirmed_at: null,
    });
    const unverifiedResult = await loadEmergencyCardAction();
    expect(unverifiedResult.ok).toBe(false);
    if (!unverifiedResult.ok) {
      expect(unverifiedResult.unauthenticated).toBe(true);
    }
  });
});
