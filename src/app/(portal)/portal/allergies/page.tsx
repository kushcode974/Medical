import { AllergyRegistryManager } from "@/components/features/allergies/AllergyRegistryManager";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAllergyRegistryData } from "@/services/allergies.service";
import { listMedicalDocuments } from "@/services/medical-documents.service";
import { listPatientAuditHistory } from "@/services/provenance-audit.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Allergies & Reactions",
};

export default async function AllergiesRegistryPage({
  searchParams,
}: {
  searchParams: Promise<{ allergyId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [allergyResult, docsResult, auditResult] = await Promise.all([
    getAllergyRegistryData(supabase, patient.id),
    listMedicalDocuments(
      supabase,
      { sortBy: "uploaded_desc", page: 1, pageSize: 50 },
      patient.id
    ),
    listPatientAuditHistory(supabase, {
      entityType: "allergy",
      limit: 30,
      expectedUserId: patient.id,
    }),
  ]);

  if (!allergyResult.ok) {
    return (
      <Alert variant="error" title="Unable to load allergy registry">
        {allergyResult.error.message}
      </Alert>
    );
  }

  const validAllergyId =
    params.allergyId &&
    allergyResult.data.allergies.some((a) => a.id === params.allergyId)
      ? params.allergyId
      : undefined;

  return (
    <AllergyRegistryManager
      key={validAllergyId ?? "allergies"}
      data={allergyResult.data}
      availableDocuments={docsResult.ok ? docsResult.data.items : []}
      auditHistory={auditResult.ok ? auditResult.data : []}
      initialAllergyId={validAllergyId}
    />
  );
}
