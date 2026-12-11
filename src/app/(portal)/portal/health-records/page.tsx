import { DocumentExtractionReviewWorkspace } from "@/components/features/health-records/DocumentExtractionReviewWorkspace";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPatientDocumentIntelligenceData } from "@/services/document-intelligence.service";
import {
  createDocumentSignedUrl,
  listMedicalDocuments,
} from "@/services/medical-documents.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Health Records",
};

export default async function HealthRecordsReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ documentId?: string }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [docsResult, intelligenceResult] = await Promise.all([
    listMedicalDocuments(
      supabase,
      { sortBy: "uploaded_desc", page: 1, pageSize: 50 },
      patient.id
    ),
    getPatientDocumentIntelligenceData(supabase, patient.id),
  ]);

  if (!docsResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medical documents">
        {docsResult.error.message}
      </Alert>
    );
  }

  if (!intelligenceResult.ok) {
    return (
      <Alert variant="error" title="Unable to load Health Records review queue">
        {intelligenceResult.error.message}
      </Alert>
    );
  }

  const documents = docsResult.data.items;
  const selectedDocumentId =
    params.documentId && documents.some((d) => d.id === params.documentId)
      ? params.documentId
      : documents[0]?.id;

  let initialPreviewAccess = null;
  if (selectedDocumentId) {
    const previewRes = await createDocumentSignedUrl(
      supabase,
      selectedDocumentId,
      { download: false, expectedUserId: patient.id }
    );
    if (previewRes.ok) {
      initialPreviewAccess = previewRes.data;
    }
  }

  return (
    <DocumentExtractionReviewWorkspace
      initialDocuments={documents}
      initialOverview={intelligenceResult.data}
      initialSelectedDocumentId={selectedDocumentId}
      initialPreviewAccess={initialPreviewAccess}
    />
  );
}
