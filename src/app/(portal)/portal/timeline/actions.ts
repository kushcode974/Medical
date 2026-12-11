"use server";

import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { TimelineFilterInput } from "@/lib/validations/timeline";
import {
  getPatientTimelineData,
  type TimelineRegistryData,
  type TimelineServiceResult,
} from "@/services/timeline.service";

export async function queryTimelineAction(
  filter?: Partial<TimelineFilterInput>
): Promise<TimelineServiceResult<TimelineRegistryData>> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  return getPatientTimelineData(supabase, filter, {
    expectedUserId: patient.id,
  });
}
