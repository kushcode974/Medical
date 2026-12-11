import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  exchangeAuthCallback,
  registerPatient,
  requestPasswordRecovery,
  resendVerificationEmail,
  signInPatient,
  updatePatientPassword,
} from "@/services/auth.service";

function createMockSupabase(authOverrides: Record<string, unknown>) {
  return {
    auth: authOverrides,
  } as unknown as SupabaseClient;
}

describe("auth.service", () => {
  it("handles new patient registration requiring email verification", async () => {
    const supabase = createMockSupabase({
      signUp: vi.fn().mockResolvedValue({
        data: {
          user: { id: "u1", email_confirmed_at: null, identities: [{ id: "i1" }] },
          session: null,
        },
        error: null,
      }),
    });

    const res = await registerPatient(supabase, {
      fullName: "Maya Patel",
      email: "maya@example.com",
      password: "SafePassword1",
      emailRedirectTo: "http://localhost:3000/auth/callback",
    });

    expect(res).toEqual({
      ok: true,
      data: { requiresEmailVerification: true },
    });
  });

  it("detects duplicate email when Supabase returns empty identities", async () => {
    const supabase = createMockSupabase({
      signUp: vi.fn().mockResolvedValue({
        data: {
          user: { id: "u1", identities: [] },
          session: null,
        },
        error: null,
      }),
    });

    const res = await registerPatient(supabase, {
      fullName: "Maya Patel",
      email: "maya@example.com",
      password: "SafePassword1",
      emailRedirectTo: "http://localhost:3000/auth/callback",
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("duplicate_email");
  });

  it("handles invalid credentials and unverified email on signInPatient", async () => {
    const badCredsClient = createMockSupabase({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { user: null, session: null },
        error: { message: "Invalid login credentials" },
      }),
    });
    const badRes = await signInPatient(badCredsClient, {
      email: "maya@example.com",
      password: "wrong",
    });
    expect(badRes.ok).toBe(false);
    expect(badRes.errorCode).toBe("invalid_credentials");

    const unverifiedClient = createMockSupabase({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { user: null, session: null },
        error: { message: "Email not confirmed" },
      }),
    });
    const unverifiedRes = await signInPatient(unverifiedClient, {
      email: "maya@example.com",
      password: "SafePassword1",
    });
    expect(unverifiedRes.ok).toBe(false);
    expect(unverifiedRes.errorCode).toBe("email_not_confirmed");
  });

  it("handles network failures gracefully without throwing", async () => {
    const failingClient = createMockSupabase({
      signInWithPassword: vi
        .fn()
        .mockRejectedValue(new Error("fetch failed: ECONNREFUSED")),
    });

    const res = await signInPatient(failingClient, {
      email: "maya@example.com",
      password: "SafePassword1",
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("network_error");
  });

  it("keeps forgot-password responses non-enumerating and enforces rate limits", async () => {
    const okClient = createMockSupabase({
      resetPasswordForEmail: vi.fn().mockResolvedValue({
        error: { message: "User not found" },
      }),
    });
    const okRes = await requestPasswordRecovery(okClient, {
      email: "unknown@example.com",
      redirectTo: "http://localhost:3000/auth/callback?next=/reset-password",
    });
    expect(okRes.ok).toBe(true);

    const rateClient = createMockSupabase({
      resetPasswordForEmail: vi.fn().mockResolvedValue({
        error: { message: "Email rate limit exceeded" },
      }),
    });
    const rateRes = await requestPasswordRecovery(rateClient, {
      email: "maya@example.com",
      redirectTo: "http://localhost:3000/auth/callback?next=/reset-password",
    });
    expect(rateRes.ok).toBe(false);
    expect(rateRes.errorCode).toBe("rate_limited");
  });

  it("blocks password update without an active session and updates with a valid session", async () => {
    const noSessionClient = createMockSupabase({
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
    });
    const failRes = await updatePatientPassword(noSessionClient, {
      password: "NewPassword1",
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.errorCode).toBe("session_missing");

    const validClient = createMockSupabase({
      getUser: vi
        .fn()
        .mockResolvedValue({ data: { user: { id: "u1" } }, error: null }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
    });
    const okRes = await updatePatientPassword(validClient, {
      password: "NewPassword1",
    });
    expect(okRes.ok).toBe(true);
  });

  it("handles resend verification and invalid auth callback exchange", async () => {
    const resendClient = createMockSupabase({
      resend: vi.fn().mockResolvedValue({ error: null }),
    });
    expect(
      await resendVerificationEmail(resendClient, {
        email: "maya@example.com",
        emailRedirectTo: "http://localhost:3000/auth/callback",
      })
    ).toEqual({ ok: true });

    const badCallbackClient = createMockSupabase({
      exchangeCodeForSession: vi.fn().mockResolvedValue({
        data: { user: null },
        error: { message: "Token expired" },
      }),
    });
    const cbRes = await exchangeAuthCallback(badCallbackClient, {
      code: "expired-code",
    });
    expect(cbRes.ok).toBe(false);
  });
});
