"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  getAppBaseUrl,
  isSupabaseConfigured,
  sanitizeRedirectPath,
} from "@/lib/supabase/env";
import {
  createSupabaseServerClient,
  SESSION_MODE_COOKIE,
} from "@/lib/supabase/server";
import {
  extractFieldErrors,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validations/auth";
import {
  registerPatient,
  requestPasswordRecovery,
  resendVerificationEmail,
  signInPatient,
  updatePatientPassword,
} from "@/services/auth.service";
import type { AuthActionState } from "@/types/auth";

export type { AuthActionState };

async function resolveOrigin(): Promise<string> {
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const proto = headerStore.get("x-forwarded-proto") ?? "http";
  const fallback = host ? `${proto}://${host}` : undefined;
  return getAppBaseUrl(fallback);
}

function buildAuthCallbackUrl(origin: string, nextPath: string): string {
  const safeNext = sanitizeRedirectPath(nextPath, "/portal");
  return `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
}

export async function registerAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      status: "error",
      message:
        "Authentication service is not configured yet. Set Supabase credentials in .env.local to register.",
    };
  }

  const raw = {
    fullName: String(formData.get("fullName") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
    acceptTerms: formData.get("acceptTerms") === "on",
  };

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted fields below.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const origin = await resolveOrigin();
  const supabase = await createSupabaseServerClient();

  const result = await registerPatient(supabase, {
    fullName: parsed.data.fullName,
    email: parsed.data.email,
    password: parsed.data.password,
    emailRedirectTo: buildAuthCallbackUrl(
      origin,
      "/verify-email?status=verified"
    ),
  });

  if (!result.ok) {
    return {
      status: "error",
      message: result.errorMessage,
    };
  }

  if (!result.data?.requiresEmailVerification) {
    redirect("/portal");
  }

  redirect(
    `/verify-email?email=${encodeURIComponent(parsed.data.email)}&pending=1`
  );
}

export async function loginAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      status: "error",
      message:
        "Authentication service is not configured yet. Set Supabase credentials in .env.local to sign in.",
    };
  }

  const raw = {
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    rememberSession: formData.get("rememberSession") === "on",
  };

  const nextPath = sanitizeRedirectPath(
    String(formData.get("next") ?? ""),
    "/portal"
  );

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please enter a valid email address and password.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const sessionOnly = !parsed.data.rememberSession;
  const cookieStore = await cookies();
  if (sessionOnly) {
    cookieStore.set(SESSION_MODE_COOKIE, "session", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  } else {
    cookieStore.delete(SESSION_MODE_COOKIE);
  }

  const supabase = await createSupabaseServerClient({
    sessionOnlyOverride: sessionOnly,
  });

  const result = await signInPatient(supabase, {
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (!result.ok) {
    if (result.errorCode === "email_not_confirmed") {
      return {
        status: "error",
        message: result.errorMessage,
        unverifiedEmail: parsed.data.email,
      };
    }

    return {
      status: "error",
      message: result.errorMessage,
    };
  }

  if (!result.data?.emailVerified) {
    redirect("/verify-email");
  }

  redirect(nextPath);
}

export async function resendVerificationAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      status: "error",
      message: "Authentication service is not configured yet.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const submittedEmail = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const targetEmail = user?.email ?? submittedEmail;

  if (!targetEmail || !targetEmail.includes("@")) {
    return {
      status: "error",
      message:
        "Enter the email address you registered with to resend verification.",
    };
  }

  const origin = await resolveOrigin();
  const result = await resendVerificationEmail(supabase, {
    email: targetEmail,
    emailRedirectTo: buildAuthCallbackUrl(
      origin,
      "/verify-email?status=verified"
    ),
  });

  if (!result.ok) {
    return {
      status: "error",
      message: result.errorMessage,
    };
  }

  return {
    status: "success",
    message: `A new verification link has been sent to ${targetEmail}. Please check your inbox and spam folder.`,
  };
}

export async function forgotPasswordAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      status: "error",
      message: "Authentication service is not configured yet.",
    };
  }

  const parsed = forgotPasswordSchema.safeParse({
    email: String(formData.get("email") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please enter a valid email address.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const origin = await resolveOrigin();
  const supabase = await createSupabaseServerClient();

  const result = await requestPasswordRecovery(supabase, {
    email: parsed.data.email,
    redirectTo: buildAuthCallbackUrl(origin, "/reset-password"),
  });

  if (!result.ok) {
    return {
      status: "error",
      message: result.errorMessage,
    };
  }

  // Never disclose whether an email address is registered.
  return {
    status: "success",
    message:
      "If a MedPass account is registered with that email address, we have sent password reset instructions.",
  };
}

export async function resetPasswordAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      status: "error",
      message: "Authentication service is not configured yet.",
    };
  }

  const parsed = resetPasswordSchema.safeParse({
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the password requirements below.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updatePatientPassword(supabase, {
    password: parsed.data.password,
  });

  if (!result.ok) {
    return {
      status: "error",
      message: result.errorMessage,
    };
  }

  // End the temporary recovery session so the patient signs in cleanly with their new password.
  await supabase.auth.signOut();
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_MODE_COOKIE);

  redirect("/reset-password?status=updated");
}

export async function signOutAction(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_MODE_COOKIE);
  redirect("/login?notice=signed_out");
}
