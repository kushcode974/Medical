import { MedicationRegistryManager } from "@/components/features/medications/MedicationRegistryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMedicationRegistryData } from "@/services/medications.service";
import { listPatientAuditHistory } from "@/services/provenance-audit.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Medications",
};

export default async function MedicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ medicationId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [medicationsResult, auditResult] = await Promise.all([
    getMedicationRegistryData(supabase, patient.id),
    listPatientAuditHistory(supabase, {
      entityType: "medication",
      limit: 30,
      expectedUserId: patient.id,
    }),
  ]);

  if (!medicationsResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medications registry">
        {medicationsResult.error.message}
      </Alert>
    );
  }

  const validMedicationId =
    params.medicationId &&
    medicationsResult.data.medications.some(
      (m) => m.id === params.medicationId
    )
      ? params.medicationId
      : undefined;

  const initialInspectAuditResult = validMedicationId
    ? await listPatientAuditHistory(supabase, {
        entityType: "medication",
        entityId: validMedicationId,
        limit: 20,
        expectedUserId: patient.id,
      })
    : null;

  return (
    <MedicationRegistryManager
      key={validMedicationId ?? "medications"}
      data={medicationsResult.data}
      initialAuditHistory={auditResult.ok ? auditResult.data : []}
      initialMedicationId={validMedicationId}
      initialInspectAuditItems={
        initialInspectAuditResult?.ok ? initialInspectAuditResult.data : []
      }
    />
  );
}
