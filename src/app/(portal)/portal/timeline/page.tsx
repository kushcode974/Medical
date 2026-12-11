import Link from "next/link";
import { UnifiedTimelineManager } from "@/components/features/timeline/UnifiedTimelineManager";
import { Alert, buttonStyles } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  TIMELINE_CATEGORIES,
  TIMELINE_DATE_PRESETS,
  type TimelineCategoryFilter,
  type TimelineDatePreset,
} from "@/lib/validations/timeline";
import { getPatientTimelineData } from "@/services/timeline.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Medical Timeline",
};

function parseCategoryParam(raw?: string): TimelineCategoryFilter {
  if (raw && (TIMELINE_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as TimelineCategoryFilter;
  }
  return "all";
}

function parseDatePresetParam(raw?: string): TimelineDatePreset {
  if (raw && (TIMELINE_DATE_PRESETS as readonly string[]).includes(raw)) {
    return raw as TimelineDatePreset;
  }
  return "all";
}

export default async function UnifiedTimelinePage({
  searchParams,
}: {
  searchParams: Promise<{
    category?: string;
    datePreset?: string;
    startDate?: string;
    endDate?: string;
    query?: string;
    includeArchived?: string;
  }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);

  const supabase = await createSupabaseServerClient();
  const result = await getPatientTimelineData(
    supabase,
    {
      category: parseCategoryParam(params.category),
      datePreset: parseDatePresetParam(params.datePreset),
      startDate: params.startDate,
      endDate: params.endDate,
      query: params.query ?? "",
      includeArchived: params.includeArchived === "true",
      page: 1,
    },
    { expectedUserId: patient.id }
  );

  if (!result.ok) {
    if (result.error.code === "patient_profile_not_found") {
      return (
        <div className="mx-auto max-w-2xl space-y-4">
          <Alert variant="caution" title="Patient profile not initialized yet">
            <div className="space-y-3">
              <p>{result.error.message}</p>
              <Link
                href="/portal/onboarding"
                className={buttonStyles({ variant: "primary", size: "sm" })}
              >
                Start Medical Onboarding
              </Link>
            </div>
          </Alert>
        </div>
      );
    }

    return (
      <Alert variant="error" title="Unable to load Medical Timeline">
        {result.error.message}
      </Alert>
    );
  }

  return <UnifiedTimelineManager initialData={result.data} />;
}
