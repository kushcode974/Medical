import { MeasurementsRegistryManager } from "@/components/features/measurements/MeasurementsRegistryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMeasurementsRegistryData } from "@/services/measurements.service";
import { listPatientAuditHistory } from "@/services/provenance-audit.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Health Measurements",
};

export default async function MeasurementsPage({
  searchParams,
}: {
  searchParams: Promise<{ measurementId?: string; encounterId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [measurementsResult, auditResult] = await Promise.all([
    getMeasurementsRegistryData(supabase, patient.id),
    listPatientAuditHistory(supabase, {
      entityType: "measurement",
      limit: 30,
      expectedUserId: patient.id,
    }),
  ]);

  if (!measurementsResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medical measurements">
        {measurementsResult.error.message}
      </Alert>
    );
  }

  const validMeasurementId =
    params.measurementId &&
      measurementsResult.data.measurements.some(
        (m) => m.id === params.measurementId
      )
      ? params.measurementId
      : undefined;

  const validEncounterId =
    params.encounterId &&
      measurementsResult.data.encounters.some((e) => e.id === params.encounterId)
      ? params.encounterId
      : undefined;

  return (
    <MeasurementsRegistryManager
      key={`${validMeasurementId ?? "all"}-${validEncounterId ?? "none"}`}
      data={measurementsResult.data}
      initialAuditHistory={auditResult.ok ? auditResult.data : []}
      initialMeasurementId={validMeasurementId}
      initialEncounterId={validEncounterId}
    />
  );
}
