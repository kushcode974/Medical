"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { performClinicianVerificationMutation } from "@/services/verification-trust.service";

export interface ClinicianVerificationActionResult {
  status: "error" | "success";
  message: string;
}

/**
 * Protected clinician verification action endpoint.
 * Always derives authority exclusively from the server-side authenticated session
 * (ignoring any browser-supplied role/verifier values) and rejects patient accounts.
 */
export async function submitClinicianVerificationAction(
  payload: Record<string, unknown>
): Promise<ClinicianVerificationActionResult> {
  const session = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  // Patient portal sessions always authenticate with patient scope only;
  // clinician verification authority is never granted from browser claims or patient metadata.
  const result = await performClinicianVerificationMutation(
    supabase,
    {
      authenticatedUserId: session.id,
      emailVerified: session.emailVerified,
      serverRole: "patient",
      isVerifiedClinician: false,
    },
    payload
  );

  if (!result.ok) {
    return {
      status: "error",
      message: result.error.message,
    };
  }

  revalidatePath("/portal");
  revalidatePath("/portal/verification");
  revalidatePath("/portal/timeline");
  revalidatePath("/portal/health-passport");

  return {
    status: "success",
    message: "Clinical verification status updated.",
  };
}
