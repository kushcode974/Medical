import { DocumentLibraryWorkspace } from "@/components/features/documents/DocumentLibraryWorkspace";
import { DOCUMENT_LIBRARY_PAGE_SIZE } from "@/components/features/documents/library-state";
import type {
  PatientAllergyOption,
  PatientConditionOption,
  PatientEncounterOption,
  PatientLabResultOption,
  PatientMeasurementOption,
  PatientMedicationOption,
} from "@/components/features/documents/upload-state";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAllergyRegistryData } from "@/services/allergies.service";
import { getEncounterRegistryData } from "@/services/encounters.service";
import { getLaboratoryRegistryData } from "@/services/laboratory.service";
import { getMeasurementsRegistryData } from "@/services/measurements.service";
import {
  createDocumentSignedUrl,
  getMedicalDocumentById,
  listDocumentLinksAndVersions,
  listMedicalDocuments,
} from "@/services/medical-documents.service";
import { getMedicalHistoryData } from "@/services/medical-history.service";
import { getMedicationRegistryData } from "@/services/medications.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Medical Documents",
};

export default async function MedicalDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    encounterId?: string;
    medicationId?: string;
    labResultId?: string;
    measurementId?: string;
    documentId?: string;
  }>;
}) {
  const [patient, params] = await Promise.all([
    requireVerifiedPatient(),
    searchParams,
  ]);
  const supabase = await createSupabaseServerClient();

  const [
    historyResult,
    allergyResult,
    medicationResult,
    encounterResult,
    labResult,
    measurementResult,
    enhancementsResult,
    documentsResult,
  ] = await Promise.all([
    getMedicalHistoryData(supabase, patient.id),
    getAllergyRegistryData(supabase, patient.id),
    getMedicationRegistryData(supabase, patient.id),
    getEncounterRegistryData(supabase, patient.id),
    getLaboratoryRegistryData(supabase, patient.id),
    getMeasurementsRegistryData(supabase, patient.id),
    listDocumentLinksAndVersions(supabase, patient.id),
    listMedicalDocuments(
      supabase,
      {
        sortBy: "uploaded_desc",
        page: 1,
        pageSize: DOCUMENT_LIBRARY_PAGE_SIZE,
      },
      patient.id
    ),
  ]);

  if (!historyResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medical documents">
        {historyResult.error.message}
      </Alert>
    );
  }

  if (!documentsResult.ok) {
    return (
      <Alert variant="error" title="Unable to load medical documents">
        {documentsResult.error.message}
      </Alert>
    );
  }

  const conditions: PatientConditionOption[] = historyResult.data.conditions.map(
    (condition) => ({
      id: condition.id,
      conditionName: condition.condition_name,
      status: condition.status,
    })
  );

  const allergies: PatientAllergyOption[] = allergyResult.ok
    ? allergyResult.data.allergies.map((allergy) => ({
        id: allergy.id,
        allergenName: allergy.allergen_name,
        severity: allergy.severity,
        status: allergy.status,
      }))
    : [];

  const medications: PatientMedicationOption[] = medicationResult.ok
    ? medicationResult.data.medications.map((med) => ({
        id: med.id,
        medicationName: med.medication_name,
        status: med.status,
      }))
    : [];

  const encounters: PatientEncounterOption[] = encounterResult.ok
    ? encounterResult.data.encounters
        .filter((e) => e.status !== "entered_in_error")
        .map((enc) => ({
          id: enc.id,
          title: enc.title,
          encounterDate: enc.encounter_date,
        }))
    : [];

  const labResults: PatientLabResultOption[] = labResult.ok
    ? labResult.data.results.map((item) => ({
        id: item.id,
        testName: item.test_name,
        testDate: item.test_date,
      }))
    : [];

  const measurements: PatientMeasurementOption[] = measurementResult.ok
    ? measurementResult.data.measurements.map((item) => ({
        id: item.id,
        measurementType: item.measurement_type,
        measuredAt: item.measured_at,
      }))
    : [];

  const validEncounterId =
    params.encounterId &&
    encounters.some((enc) => enc.id === params.encounterId)
      ? params.encounterId
      : undefined;

  const validMedicationId =
    params.medicationId &&
    medications.some((med) => med.id === params.medicationId)
      ? params.medicationId
      : undefined;

  const validLabResultId =
    params.labResultId &&
    labResults.some((item) => item.id === params.labResultId)
      ? params.labResultId
      : undefined;

  const validMeasurementId =
    params.measurementId &&
    measurements.some((item) => item.id === params.measurementId)
      ? params.measurementId
      : undefined;

  const initialEnhancements = enhancementsResult.ok
    ? enhancementsResult.data
    : {
        linksByDocument: {},
        versionsByDocument: {},
        enhancedTablesAvailable: { links: false, versions: false },
      };

  let initialPreviewDoc = null;
  let initialPreviewAccess = null;
  if (params.documentId) {
    const docResult = await getMedicalDocumentById(
      supabase,
      params.documentId,
      patient.id
    );
    if (docResult.ok) {
      initialPreviewDoc = docResult.data;
      const accessRes = await createDocumentSignedUrl(
        supabase,
        docResult.data.id,
        { download: false, expectedUserId: patient.id }
      );
      if (accessRes.ok) {
        initialPreviewAccess = accessRes.data;
      }
    }
  }

  return (
    <DocumentLibraryWorkspace
      key={`${validEncounterId ?? "all"}-${validMedicationId ?? "all"}-${validLabResultId ?? "all"}-${validMeasurementId ?? "all"}-${initialPreviewDoc?.id ?? "none"}`}
      initialDocuments={documentsResult.data}
      conditions={conditions}
      allergies={allergies}
      medications={medications}
      encounters={encounters}
      labResults={labResults}
      measurements={measurements}
      initialEnhancements={initialEnhancements}
      initialEncounterId={validEncounterId}
      initialMedicationId={validMedicationId}
      initialLabResultId={validLabResultId}
      initialMeasurementId={validMeasurementId}
      initialPreviewDoc={initialPreviewDoc}
      initialPreviewAccess={initialPreviewAccess}
    />
  );
}
