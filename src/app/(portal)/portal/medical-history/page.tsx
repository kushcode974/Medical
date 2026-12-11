import { MedicalHistoryManager } from "@/components/features/medical-history/MedicalHistoryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listMedicalDocuments } from "@/services/medical-documents.service";
import { getMedicalHistoryData } from "@/services/medical-history.service";
import { listPatientAuditHistory } from "@/services/provenance-audit.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Health History",
};

export default async function MedicalHistoryDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ conditionId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();
  const [historyResult, docsResult, auditResult] = await Promise.all([
    getMedicalHistoryData(supabase, patient.id),
    listMedicalDocuments(
      supabase,
      { sortBy: "uploaded_desc", page: 1, pageSize: 50 },
      patient.id
    ),
    listPatientAuditHistory(supabase, {
      entityType: "medical_condition",
      limit: 30,
      expectedUserId: patient.id,
    }),
  ]);

  if (!historyResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medical history">
        {historyResult.error.message}
      </Alert>
    );
  }

  const validConditionId =
    params.conditionId &&
    historyResult.data.conditions.some((c) => c.id === params.conditionId)
      ? params.conditionId
      : undefined;

  return (
    <MedicalHistoryManager
      key={validConditionId ?? "conditions"}
      data={historyResult.data}
      availableDocuments={docsResult.ok ? docsResult.data.items : []}
      auditHistory={auditResult.ok ? auditResult.data : []}
      initialConditionId={validConditionId}
    />
  );
}
