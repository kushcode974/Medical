import { LaboratoryRegistryManager } from "@/components/features/laboratory/LaboratoryRegistryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getLaboratoryRegistryData } from "@/services/laboratory.service";
import { listPatientAuditHistory } from "@/services/provenance-audit.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Lab Results",
};

export default async function LaboratoryPage({
  searchParams,
}: {
  searchParams: Promise<{ labResultId?: string; encounterId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [labResult, auditResult] = await Promise.all([
    getLaboratoryRegistryData(supabase, patient.id),
    listPatientAuditHistory(supabase, {
      entityType: "laboratory_result",
      limit: 30,
      expectedUserId: patient.id,
    }),
  ]);

  if (!labResult.ok) {
    return (
      <Alert variant="error" title="Unable to load laboratory history">
        {labResult.error.message}
      </Alert>
    );
  }

  const validLabId =
    params.labResultId &&
      labResult.data.results.some((r) => r.id === params.labResultId)
      ? params.labResultId
      : undefined;

  const validEncounterId =
    params.encounterId &&
      labResult.data.encounters.some((e) => e.id === params.encounterId)
      ? params.encounterId
      : undefined;

  return (
    <LaboratoryRegistryManager
      key={`${validLabId ?? "all"}-${validEncounterId ?? "none"}`}
      data={labResult.data}
      initialAuditHistory={auditResult.ok ? auditResult.data : []}
      initialLabResultId={validLabId}
      initialEncounterId={validEncounterId}
    />
  );
}
