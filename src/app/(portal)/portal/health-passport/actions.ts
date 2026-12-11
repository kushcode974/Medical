"use server";

import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  HealthPassportResult,
  HealthPassportTimelinePageResult,
} from "@/services/health-passport.service";
import { loadMoreHealthPassportTimelineCore } from "./timeline-actions";

export async function loadMoreHealthPassportTimelineAction(
  page: number
): Promise<HealthPassportResult<HealthPassportTimelinePageResult>> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: {
        code: "authentication_failure",
        message: "MedPass is not configured in this environment.",
      },
    };
  }

  const user = await getCurrentUser();
  if (!user || !user.email_confirmed_at) {
    return {
      ok: false,
      error: {
        code: "authentication_failure",
        message:
          "Your MedPass sign-in session has expired or needs verification. Sign in again to continue.",
      },
    };
  }

  const supabase = await createSupabaseServerClient();
  return loadMoreHealthPassportTimelineCore(supabase, page, user.id);
}
