import { RemindersRegistryManager } from "@/components/features/reminders/RemindersRegistryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { REMINDER_CATEGORIES } from "@/lib/validations/reminders";
import { getRemindersRegistryData } from "@/services/reminders.service";
import type { ReminderCategory } from "@/types/database";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Medical Reminders",
};

export default async function RemindersPage({
  searchParams,
}: {
  searchParams: Promise<{
    category?: string;
    title?: string;
    scheduledDate?: string;
    encounterId?: string;
    medicationId?: string;
    labResultId?: string;
    measurementId?: string;
  }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);

  const supabase = await createSupabaseServerClient();
  const result = await getRemindersRegistryData(supabase, patient.id);

  if (!result.ok) {
    return (
      <Alert
        variant={
          result.error.code === "schema_not_migrated" ? "caution" : "error"
        }
        title="Unable to load medical reminders"
      >
        {result.error.message}
      </Alert>
    );
  }

  const validCategory = REMINDER_CATEGORIES.includes(
    params.category as ReminderCategory
  )
    ? (params.category as ReminderCategory)
    : undefined;

  const matchedEncounter = params.encounterId
    ? result.data.encounters.find((e) => e.id === params.encounterId)
    : undefined;
  const matchedMed = params.medicationId
    ? result.data.medications.find((m) => m.id === params.medicationId)
    : undefined;
  const matchedLab = params.labResultId
    ? result.data.labResults.find((l) => l.id === params.labResultId)
    : undefined;
  const matchedMeas = params.measurementId
    ? result.data.measurements.find((m) => m.id === params.measurementId)
    : undefined;

  const defaultTitle =
    params.title?.trim() ||
    (matchedEncounter
      ? `Follow-up: ${matchedEncounter.title}`
      : matchedMed
        ? `Refill reminder: ${matchedMed.medication_name}`
        : matchedLab
          ? `Repeat lab check: ${matchedLab.test_name}`
          : matchedMeas
            ? `Measurement check: ${matchedMeas.measurement_label || matchedMeas.measurement_type.replace(/_/g, " ")}`
            : undefined);

  return (
    <RemindersRegistryManager
      data={result.data}
      initialPrefill={{
        category: validCategory,
        title: defaultTitle,
        description: matchedEncounter?.follow_up_instructions ?? undefined,
        scheduledDate:
          params.scheduledDate ?? matchedEncounter?.follow_up_date ?? undefined,
        clinicianOrFacility:
          matchedEncounter?.clinician_name ??
          matchedEncounter?.facility_name ??
          undefined,
        encounterId: matchedEncounter?.id,
        medicationId: matchedMed?.id,
        labResultId: matchedLab?.id,
        measurementId: matchedMeas?.id,
      }}
    />
  );
}
