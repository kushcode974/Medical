import type { SupabaseClient } from "@supabase/supabase-js";
import {
  HEALTH_PASSPORT_TIMELINE_PAGE_SIZE,
  getHealthPassportDocumentTimelinePage,
  type HealthPassportResult,
  type HealthPassportTimelinePageResult,
} from "@/services/health-passport.service";
import type { Database } from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export async function loadMoreHealthPassportTimelineCore(
  supabase: TypedSupabaseClient,
  page: number,
  expectedUserId?: string
): Promise<HealthPassportResult<HealthPassportTimelinePageResult>> {
  const result = await getHealthPassportDocumentTimelinePage(supabase, {
    page,
    pageSize: HEALTH_PASSPORT_TIMELINE_PAGE_SIZE,
    expectedUserId,
  });

  if (!result.ok) {
    // Strip internal DB causeCode before exposing result across action boundary.
    return {
      ok: false,
      error: {
        code: result.error.code,
        message: result.error.message,
      },
    };
  }

  return result;
}
