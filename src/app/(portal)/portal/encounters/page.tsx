import { EncounterRegistryManager } from "@/components/features/encounters/EncounterRegistryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getEncounterRegistryData } from "@/services/encounters.service";
import { listPatientAuditHistory } from "@/services/provenance-audit.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Visit Records",
};

export default async function EncountersPage({
  searchParams,
}: {
  searchParams: Promise<{ encounterId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [encountersResult, auditResult] = await Promise.all([
    getEncounterRegistryData(supabase, patient.id),
    listPatientAuditHistory(supabase, {
      entityType: "medical_encounter",
      limit: 30,
      expectedUserId: patient.id,
    }),
  ]);

  if (!encountersResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medical encounters">
        {encountersResult.error.message}
      </Alert>
    );
  }

  return (
    <EncounterRegistryManager
      key={params.encounterId ?? "registry"}
      data={encountersResult.data}
      initialAuditHistory={auditResult.ok ? auditResult.data : []}
      initialEncounterId={params.encounterId}
    />
  );
}
