import Link from "next/link";
import { Alert, buttonStyles } from "@/components/ui";
import { HealthPassportView } from "@/components/features/health-passport/HealthPassportView";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getEncounterRegistryData } from "@/services/encounters.service";
import {
  buildEncounterTimelineEntries,
  getHealthPassportData,
  sortHealthPassportTimelineEntries,
} from "@/services/health-passport.service";
import { getLaboratoryRegistryData } from "@/services/laboratory.service";
import { getMeasurementsRegistryData } from "@/services/measurements.service";
import { getPatientPortalReminderSummary } from "@/services/reminders.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Health Passport",
};

export default async function HealthPassportPage() {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const [
    result,
    encountersResult,
    measurementsResult,
    laboratoryResult,
    reminderSummary,
  ] = await Promise.all([
    getHealthPassportData(supabase, {
      expectedUserId: patient.id,
    }),
    getEncounterRegistryData(supabase, patient.id),
    getMeasurementsRegistryData(supabase, patient.id),
    getLaboratoryRegistryData(supabase, patient.id),
    getPatientPortalReminderSummary(supabase, patient.id),
  ]);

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
      <div className="mx-auto max-w-2xl space-y-4">
        <Alert variant="error" title="Unable to load Health Passport">
          {result.error.message}
        </Alert>
      </div>
    );
  }

  const activeEncounters = encountersResult.ok
    ? encountersResult.data.encounters
    : [];
  const mergedTimelineMap = new Map(
    result.data.timeline.map((entry) => [entry.id, entry])
  );
  for (const encEntry of buildEncounterTimelineEntries(activeEncounters)) {
    if (!mergedTimelineMap.has(encEntry.id)) {
      mergedTimelineMap.set(encEntry.id, encEntry);
    }
  }
  const mergedPassportData =
    activeEncounters.length > 0
      ? {
          ...result.data,
          timeline: sortHealthPassportTimelineEntries(
            Array.from(mergedTimelineMap.values())
          ),
        }
      : result.data;

  const measurements = measurementsResult.ok
    ? measurementsResult.data.measurements
    : [];
  const laboratoryResults = laboratoryResult.ok
    ? laboratoryResult.data.results
    : [];

  return (
    <HealthPassportView
      data={mergedPassportData}
      encounters={activeEncounters}
      measurements={measurements}
      laboratoryResults={laboratoryResults}
      measurementsAvailable={measurementsResult.ok}
      laboratoryAvailable={laboratoryResult.ok}
      reminderSummary={reminderSummary}
    />
  );
}
