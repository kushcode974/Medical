import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbError, type DbResult } from "@/lib/db/errors";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import { isCurrentMedicationStatus } from "@/lib/utils/format";
import type {
  Database,
  EmergencyContactRow,
  MedicalConditionRow,
  MedicalDocumentRow,
  MedicalEncounterRow,
  PatientAllergyRow,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
  PatientMedicationRow,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export type PortalOverviewEncounterItem = Pick<
  MedicalEncounterRow,
  | "id"
  | "title"
  | "encounter_type"
  | "encounter_date"
  | "status"
  | "facility_name"
  | "clinician_name"
  | "source"
  | "verification_status"
  | "updated_at"
>;

export type PortalOverviewDocumentItem = Pick<
  MedicalDocumentRow,
  | "id"
  | "title"
  | "category"
  | "original_filename"
  | "mime_type"
  | "file_size"
  | "document_date"
  | "issuing_organization"
  | "created_at"
>;

export type PortalOverviewAllergyItem = Pick<
  PatientAllergyRow,
  | "id"
  | "allergen_name"
  | "allergen_category"
  | "reaction_type"
  | "severity"
  | "status"
  | "known_trigger"
  | "source"
  | "verification_status"
  | "updated_at"
>;

export type PortalOverviewMedicationItem = Pick<
  PatientMedicationRow,
  | "id"
  | "medication_name"
  | "medication_category"
  | "medication_type"
  | "strength"
  | "strength_unit"
  | "dosage_amount"
  | "dosage_unit"
  | "route"
  | "frequency"
  | "status"
  | "start_date"
  | "source"
  | "verification_status"
  | "updated_at"
>;

export type PortalOverviewMeasurementItem = Pick<
  PatientMeasurementRow,
  | "id"
  | "measurement_category"
  | "measurement_type"
  | "measurement_label"
  | "numeric_value"
  | "secondary_value"
  | "unit"
  | "reference_range_text"
  | "measured_at"
  | "source"
  | "verification_status"
>;

export type PortalOverviewLabItem = Pick<
  PatientLaboratoryResultRow,
  | "id"
  | "test_name"
  | "test_category"
  | "result_type"
  | "numeric_value"
  | "result_text"
  | "qualitative_value"
  | "unit"
  | "reference_range_text"
  | "abnormal_flag"
  | "test_date"
  | "performing_laboratory"
  | "source"
  | "verification_status"
>;

export interface PortalOverviewData {
  profile: PatientProfileRow;
  conditions: Pick<
    MedicalConditionRow,
    | "id"
    | "condition_name"
    | "category"
    | "severity"
    | "status"
    | "diagnosis_date"
    | "source"
    | "verification_status"
    | "created_at"
    | "updated_at"
  >[];
  conditionsCount: number;
  activeConditionsCount: number;
  mostRecentlyUpdatedCondition: Pick<
    MedicalConditionRow,
    "id" | "condition_name" | "status" | "updated_at"
  > | null;
  allergies: PortalOverviewAllergyItem[];
  allergiesCount: number;
  activeAllergiesCount: number;
  lifeThreateningAllergiesCount: number;
  medications: PortalOverviewMedicationItem[];
  medicationsCount: number;
  currentMedicationsCount: number;
  historicalMedicationsCount: number;
  emergencyContacts: Pick<
    EmergencyContactRow,
    "id" | "contact_name" | "relationship" | "phone_number" | "is_secondary"
  >[];
  emergencyContactsCount: number;
  familyHistoryCount: number;
  documents: PortalOverviewDocumentItem[];
  documentsCount: number;
  encounters: PortalOverviewEncounterItem[];
  encountersCount: number;
  measurements: PortalOverviewMeasurementItem[];
  measurementsCount: number;
  laboratoryResults: PortalOverviewLabItem[];
  laboratoryResultsCount: number;
  abnormalLabResultsCount: number;
  modulesAvailable: {
    encounters: boolean;
    measurements: boolean;
    laboratory: boolean;
  };
  partialError?: DbError;
}

/**
 * Fetches real, RLS-scoped patient portal overview data for the authenticated user.
 * Never invents sample records or queries data without verified user_id -> patient_id ownership.
 */
export async function getPortalOverviewData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<PortalOverviewData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [
      conditionsRes,
      activeConditionsRes,
      allergiesRes,
      activeAllergiesRes,
      lifeThreateningAllergiesRes,
      medicationsRes,
      allMedStatusesRes,
      contactsRes,
      familyRes,
      documentsRes,
    ] = await Promise.all([
      supabase
        .from("medical_conditions")
        .select(
          "id, condition_name, category, severity, status, diagnosis_date, source, verification_status, created_at, updated_at",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false })
        .limit(5),
      supabase
        .from("medical_conditions")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profile.id)
        .eq("status", "active"),
      supabase
        .from("patient_allergies")
        .select(
          "id, allergen_name, allergen_category, reaction_type, severity, status, known_trigger, source, verification_status, updated_at",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false })
        .limit(5),
      supabase
        .from("patient_allergies")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profile.id)
        .in("status", ["active", "under_investigation"]),
      supabase
        .from("patient_allergies")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profile.id)
        .eq("severity", "life_threatening"),
      supabase
        .from("patient_medications")
        .select(
          "id, medication_name, medication_category, medication_type, strength, strength_unit, dosage_amount, dosage_unit, route, frequency, status, start_date, source, verification_status, updated_at",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false })
        .limit(5),
      supabase
        .from("patient_medications")
        .select("status")
        .eq("patient_id", profile.id),
      supabase
        .from("emergency_contacts")
        .select(
          "id, contact_name, relationship, phone_number, is_secondary",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .order("is_secondary", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(5),
      supabase
        .from("family_medical_history")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profile.id),
      supabase
        .from("medical_documents")
        .select(
          "id, title, category, original_filename, mime_type, file_size, document_date, issuing_organization, created_at",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

    const firstError =
      conditionsRes.error ??
      activeConditionsRes.error ??
      allergiesRes.error ??
      activeAllergiesRes.error ??
      lifeThreateningAllergiesRes.error ??
      medicationsRes.error ??
      allMedStatusesRes.error ??
      contactsRes.error ??
      familyRes.error ??
      documentsRes.error;

    const medicationStatuses = allMedStatusesRes.data ?? [];
    const currentMedicationsCount = medicationStatuses.filter((row) =>
      isCurrentMedicationStatus(row.status)
    ).length;
    const historicalMedicationsCount =
      medicationStatuses.length - currentMedicationsCount;

    let encounters: PortalOverviewEncounterItem[] = [];
    let encountersCount = 0;
    let encountersAvailable = false;
    try {
      const encountersRes = await supabase
        .from("medical_encounters")
        .select(
          "id, title, encounter_type, encounter_date, status, facility_name, clinician_name, source, verification_status, updated_at",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .not("status", "in", "(archived,entered_in_error)")
        .order("encounter_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(5);
      if (!encountersRes.error) {
        encounters = encountersRes.data ?? [];
        encountersCount = encountersRes.count ?? encounters.length;
        encountersAvailable = true;
      }
    } catch {
      encounters = [];
      encountersCount = 0;
    }

    let measurements: PortalOverviewMeasurementItem[] = [];
    let measurementsCount = 0;
    let measurementsAvailable = false;
    try {
      const measRes = await supabase
        .from("patient_measurements")
        .select(
          "id, measurement_category, measurement_type, measurement_label, numeric_value, secondary_value, unit, reference_range_text, measured_at, source, verification_status",
          { count: "exact" }
        )
        .eq("patient_id", profile.id)
        .order("measured_at", { ascending: false })
        .limit(5);
      if (!measRes.error) {
        measurements = measRes.data ?? [];
        measurementsCount = measRes.count ?? measurements.length;
        measurementsAvailable = true;
      }
    } catch {
      measurements = [];
      measurementsCount = 0;
    }

    let laboratoryResults: PortalOverviewLabItem[] = [];
    let laboratoryResultsCount = 0;
    let abnormalLabResultsCount = 0;
    let laboratoryAvailable = false;
    try {
      const [labRes, abnormalLabRes] = await Promise.all([
        supabase
          .from("patient_laboratory_results")
          .select(
            "id, test_name, test_category, result_type, numeric_value, result_text, qualitative_value, unit, reference_range_text, abnormal_flag, test_date, performing_laboratory, source, verification_status",
            { count: "exact" }
          )
          .eq("patient_id", profile.id)
          .order("test_date", { ascending: false })
          .limit(5),
        supabase
          .from("patient_laboratory_results")
          .select("id", { count: "exact", head: true })
          .eq("patient_id", profile.id)
          .in("abnormal_flag", ["low", "high", "critical_low", "critical_high", "abnormal"]),
      ]);
      if (!labRes.error) {
        laboratoryResults = labRes.data ?? [];
        laboratoryResultsCount = labRes.count ?? laboratoryResults.length;
        abnormalLabResultsCount = abnormalLabRes.error
          ? 0
          : (abnormalLabRes.count ?? 0);
        laboratoryAvailable = true;
      }
    } catch {
      laboratoryResults = [];
      laboratoryResultsCount = 0;
      abnormalLabResultsCount = 0;
    }

    const conditions = conditionsRes.data ?? [];
    const latest = conditions[0]
      ? {
          id: conditions[0].id,
          condition_name: conditions[0].condition_name,
          status: conditions[0].status,
          updated_at: conditions[0].updated_at,
        }
      : null;

    return {
      ok: true,
      data: {
        profile,
        conditions,
        conditionsCount: conditionsRes.count ?? 0,
        activeConditionsCount: activeConditionsRes.count ?? 0,
        mostRecentlyUpdatedCondition: latest,
        allergies: allergiesRes.data ?? [],
        allergiesCount: allergiesRes.count ?? 0,
        activeAllergiesCount: activeAllergiesRes.count ?? 0,
        lifeThreateningAllergiesCount: lifeThreateningAllergiesRes.count ?? 0,
        medications: medicationsRes.data ?? [],
        medicationsCount: medicationsRes.count ?? 0,
        currentMedicationsCount,
        historicalMedicationsCount,
        emergencyContacts: contactsRes.data ?? [],
        emergencyContactsCount: contactsRes.count ?? 0,
        familyHistoryCount: familyRes.count ?? 0,
        documents: documentsRes.data ?? [],
        documentsCount: documentsRes.count ?? 0,
        encounters,
        encountersCount,
        measurements,
        measurementsCount,
        laboratoryResults,
        laboratoryResultsCount,
        abnormalLabResultsCount,
        modulesAvailable: {
          encounters: encountersAvailable,
          measurements: measurementsAvailable,
          laboratory: laboratoryAvailable,
        },
        ...(firstError ? { partialError: mapDatabaseError(firstError) } : {}),
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
