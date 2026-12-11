"use server";

import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getEmergencyCardData,
  type EmergencyCardData,
} from "@/services/emergency-card.service";

export type EmergencyCardActionResponse =
  | { ok: true; data: EmergencyCardData }
  | {
      ok: false;
      unauthenticated?: boolean;
      message: string;
    };

/**
 * Authenticated Server Action returning the verified patient's Emergency Card snapshot.
 * Never exposes public/anonymous access and never accepts client-supplied user IDs.
 */
export async function loadEmergencyCardAction(): Promise<EmergencyCardActionResponse> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      message: "Emergency Card data service is not configured.",
    };
  }

  const user = await getCurrentUser();
  if (!user || !user.email_confirmed_at) {
    return {
      ok: false,
      unauthenticated: true,
      message:
        "Your session is missing or expired. Sign in again to view your Emergency Card.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await getEmergencyCardData(supabase, user.id);

  if (!result.ok) {
    return {
      ok: false,
      message: result.error.message,
    };
  }

  return {
    ok: true,
    data: result.data,
  };
}
