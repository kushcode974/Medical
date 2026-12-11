import type { EmailOtpType, SupabaseClient, User } from "@supabase/supabase-js";
import { mapAuthErrorMessage } from "@/lib/auth/errors";
import type { AuthServiceResult } from "@/types/auth";

function isNetworkFailure(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  return (
    msg.includes("fetch") ||
    msg.includes("network") ||
    msg.includes("econnrefused") ||
    msg.includes("enotfound") ||
    msg.includes("timeout")
  );
}

/**
 * Registers a new patient account via Supabase Auth without exposing internal provider details.
 */
export async function registerPatient(
  supabase: SupabaseClient,
  params: {
    fullName: string;
    email: string;
    password: string;
    emailRedirectTo: string;
  }
): Promise<AuthServiceResult<{ requiresEmailVerification: boolean }>> {
  try {
    const { data, error } = await supabase.auth.signUp({
      email: params.email,
      password: params.password,
      options: {
        data: {
          full_name: params.fullName,
        },
        emailRedirectTo: params.emailRedirectTo,
      },
    });

    if (error) {
      const lowered = error.message.toLowerCase();
      return {
        ok: false,
        errorCode: lowered.includes("rate limit")
          ? "rate_limited"
          : "provider_error",
        errorMessage: mapAuthErrorMessage(error.message, "register"),
      };
    }

    // Supabase returns empty identities when email already exists under email-confirmation mode.
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return {
        ok: false,
        errorCode: "duplicate_email",
        errorMessage:
          "An account with this email address already exists. Try signing in or resetting your password.",
      };
    }

    const requiresEmailVerification = !(
      data.session && data.user?.email_confirmed_at
    );

    return {
      ok: true,
      data: { requiresEmailVerification },
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: isNetworkFailure(err) ? "network_error" : "provider_error",
      errorMessage:
        "Unable to reach the authentication service right now. Please check your connection and try again.",
    };
  }
}

/**
 * Authenticates an existing patient using email and password.
 */
export async function signInPatient(
  supabase: SupabaseClient,
  params: {
    email: string;
    password: string;
  }
): Promise<AuthServiceResult<{ emailVerified: boolean }>> {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: params.email,
      password: params.password,
    });

    if (error) {
      const lowered = error.message.toLowerCase();
      if (lowered.includes("email not confirmed")) {
        return {
          ok: false,
          errorCode: "email_not_confirmed",
          errorMessage: mapAuthErrorMessage(error.message, "login"),
        };
      }
      if (
        lowered.includes("invalid login credentials") ||
        lowered.includes("invalid_credentials")
      ) {
        return {
          ok: false,
          errorCode: "invalid_credentials",
          errorMessage: mapAuthErrorMessage(error.message, "login"),
        };
      }
      return {
        ok: false,
        errorCode: lowered.includes("rate limit")
          ? "rate_limited"
          : "provider_error",
        errorMessage: mapAuthErrorMessage(error.message, "login"),
      };
    }

    return {
      ok: true,
      data: {
        emailVerified: Boolean(data.user?.email_confirmed_at),
      },
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: isNetworkFailure(err) ? "network_error" : "provider_error",
      errorMessage:
        "Unable to connect to the authentication service. Please try again in a moment.",
    };
  }
}

/**
 * Resends the signup verification email while respecting provider rate limits.
 */
export async function resendVerificationEmail(
  supabase: SupabaseClient,
  params: {
    email: string;
    emailRedirectTo: string;
  }
): Promise<AuthServiceResult> {
  try {
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: params.email,
      options: {
        emailRedirectTo: params.emailRedirectTo,
      },
    });

    if (error) {
      const lowered = error.message.toLowerCase();
      return {
        ok: false,
        errorCode: lowered.includes("rate limit")
          ? "rate_limited"
          : "provider_error",
        errorMessage: mapAuthErrorMessage(error.message, "verify"),
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorCode: isNetworkFailure(err) ? "network_error" : "provider_error",
      errorMessage:
        "Network error while sending verification email. Please try again.",
    };
  }
}

/**
 * Triggers a password recovery email without disclosing account existence.
 */
export async function requestPasswordRecovery(
  supabase: SupabaseClient,
  params: {
    email: string;
    redirectTo: string;
  }
): Promise<AuthServiceResult> {
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(params.email, {
      redirectTo: params.redirectTo,
    });

    if (error && error.message.toLowerCase().includes("rate limit")) {
      return {
        ok: false,
        errorCode: "rate_limited",
        errorMessage: mapAuthErrorMessage(error.message, "forgot"),
      };
    }

    return { ok: true };
  } catch (err) {
    if (isNetworkFailure(err)) {
      return {
        ok: false,
        errorCode: "network_error",
        errorMessage:
          "Unable to reach the authentication service right now. Please try again.",
      };
    }
    return { ok: true };
  }
}

/**
 * Updates the password for a currently authenticated or recovery-verified user.
 */
export async function updatePatientPassword(
  supabase: SupabaseClient,
  params: {
    password: string;
  }
): Promise<AuthServiceResult> {
  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return {
        ok: false,
        errorCode: "session_missing",
        errorMessage:
          "Your password reset session is missing or has expired. Please request a new reset link.",
      };
    }

    const { error } = await supabase.auth.updateUser({
      password: params.password,
    });

    if (error) {
      return {
        ok: false,
        errorCode: "provider_error",
        errorMessage: mapAuthErrorMessage(error.message, "reset"),
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorCode: isNetworkFailure(err) ? "network_error" : "provider_error",
      errorMessage:
        "Network error while updating your password. Please try again.",
    };
  }
}

/**
 * Completes email verification or recovery code exchange on the server.
 */
export async function exchangeAuthCallback(
  supabase: SupabaseClient,
  params: {
    code?: string | null;
    tokenHash?: string | null;
    type?: EmailOtpType | null;
  }
): Promise<AuthServiceResult<{ user: User | null }>> {
  try {
    if (params.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(
        params.code
      );
      if (error) {
        return {
          ok: false,
          errorCode: "provider_error",
          errorMessage: error.message,
        };
      }
      return { ok: true, data: { user: data.user } };
    }

    if (params.tokenHash && params.type) {
      const { data, error } = await supabase.auth.verifyOtp({
        type: params.type,
        token_hash: params.tokenHash,
      });
      if (error) {
        return {
          ok: false,
          errorCode: "provider_error",
          errorMessage: error.message,
        };
      }
      return { ok: true, data: { user: data.user } };
    }

    return {
      ok: false,
      errorCode: "provider_error",
      errorMessage: "Missing verification parameters.",
    };
  } catch {
    return {
      ok: false,
      errorCode: "network_error",
      errorMessage: "Unable to verify link right now.",
    };
  }
}
