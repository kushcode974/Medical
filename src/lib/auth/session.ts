import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import type { DbResult } from "@/lib/db/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type { AuthenticatedPatient } from "@/types/auth";
import type { PatientProfileRow } from "@/types/database";

export type { AuthenticatedPatient };

export function toAuthenticatedPatient(user: User): AuthenticatedPatient {
  const metadataName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";

  return {
    id: user.id,
    email: user.email ?? "",
    fullName: metadataName || "MedPass Patient",
    emailVerified: Boolean(user.email_confirmed_at),
    emailConfirmedAt: user.email_confirmed_at ?? null,
    lastSignInAt: user.last_sign_in_at ?? null,
    createdAt: user.created_at,
  };
}

/**
 * Fetches the verified user from Supabase Auth without trusting raw cookie claims.
 */
export async function getCurrentUser(): Promise<User | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}

/**
 * Server-side authorization guard for verified patient pages.
 * Never relies on client route hiding.
 */
export async function requireVerifiedPatient(): Promise<AuthenticatedPatient> {
  if (!isSupabaseConfigured()) {
    redirect("/login?error=auth_not_configured");
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  if (!user.email_confirmed_at) {
    redirect("/verify-email");
  }

  return toAuthenticatedPatient(user);
}

/**
 * Verifies the authenticated patient and retrieves or provisions their 1:1 database profile.
 */
export async function requireVerifiedPatientWithProfile(): Promise<{
  patient: AuthenticatedPatient;
  profileResult: DbResult<PatientProfileRow>;
}> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const profileResult = await ensurePatientProfile(supabase, patient.id);

  return { patient, profileResult };
}
