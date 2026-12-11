import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import type { MedicalConditionInput } from "@/lib/validations/onboarding";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type {
  ConditionCategory,
  ConditionSeverity,
  ConditionStatus,
  Database,
  DocumentCategory,
  DocumentMimeType,
  FamilyMedicalHistoryRow,
  MedicalConditionRow,
  MedicationRoute,
  MedicationStatus,
  PatientProfileRow,
  RecordSource,
  VerificationStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export type MedicalHistorySort =
  | "diagnosis_date_desc"
  | "diagnosis_date_asc"
  | "updated_desc";

export interface MedicalHistoryFilter {
  query?: string;
  status?: ConditionStatus | "all";
  category?: ConditionCategory | "all";
  severity?: ConditionSeverity | "all";
  verification?: VerificationStatus | "all";
  sortBy?: MedicalHistorySort;
}

export interface TimelineConditionItem {
  condition: MedicalConditionRow;
  sortDate: string;
  dateSource: "diagnosis_date" | "recorded_fallback";
}

export interface SafeLinkedDocumentSummary {
  id: string;
  title: string;
  category: DocumentCategory;
  document_date: string | null;
  mime_type: DocumentMimeType;
  file_size: number;
  source: RecordSource;
  verification_status: VerificationStatus;
  created_at: string;
}

export interface SafeLinkedMedicationSummary {
  id: string;
  medication_name: string;
  strength: string | null;
  strength_unit: string | null;
  dosage_amount: string | null;
  dosage_unit: string | null;
  route: MedicationRoute | null;
  frequency: string | null;
  status: MedicationStatus;
  start_date: string | null;
  end_date: string | null;
  source: RecordSource;
  verification_status: VerificationStatus;
}

export interface MedicalHistoryData {
  profile: PatientProfileRow;
  conditions: MedicalConditionRow[];
  familyHistory: FamilyMedicalHistoryRow[];
  linkedDocumentsByCondition: Record<string, SafeLinkedDocumentSummary[]>;
  linkedMedicationsByCondition: Record<string, SafeLinkedMedicationSummary[]>;
  summary: {
    totalConditions: number;
    activeConditions: number;
    historicalConditions: number;
    underInvestigationConditions: number;
    resolvedConditions: number;
    patientReportedCount: number;
    verifiedCount: number;
    mostRecentlyUpdated: MedicalConditionRow | null;
  };
}

function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findPotentialDuplicateConditions(
  conditions: MedicalConditionRow[],
  candidateName: string,
  excludeConditionId?: string
): MedicalConditionRow[] {
  const normalizedCandidate = normalizeMatchText(candidateName);
  if (normalizedCandidate.length < 2) {
    return [];
  }

  return conditions.filter((item) => {
    if (excludeConditionId && item.id === excludeConditionId) {
      return false;
    }
    const existingNormalized = normalizeMatchText(item.condition_name);
    if (!existingNormalized) {
      return false;
    }
    if (existingNormalized === normalizedCandidate) {
      return true;
    }
    if (
      normalizedCandidate.length >= 4 &&
      existingNormalized.length >= 4 &&
      (existingNormalized.includes(normalizedCandidate) ||
        normalizedCandidate.includes(existingNormalized))
    ) {
      return true;
    }
    return false;
  });
}

export function filterAndSortConditions(
  conditions: MedicalConditionRow[],
  filter: MedicalHistoryFilter
): MedicalConditionRow[] {
  const normalizedQuery = (filter.query ?? "").trim().toLowerCase();
  const statusFilter = filter.status ?? "all";
  const categoryFilter = filter.category ?? "all";
  const severityFilter = filter.severity ?? "all";
  const verificationFilter = filter.verification ?? "all";
  const sortBy = filter.sortBy ?? "updated_desc";

  const filtered = conditions.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) {
      return false;
    }
    if (categoryFilter !== "all" && (item.category ?? "other") !== categoryFilter) {
      return false;
    }
    if (severityFilter !== "all" && (item.severity ?? "unknown") !== severityFilter) {
      return false;
    }
    if (
      verificationFilter !== "all" &&
      item.verification_status !== verificationFilter
    ) {
      return false;
    }
    if (normalizedQuery.length > 0) {
      const searchable = [
        item.condition_name,
        item.description,
        item.medical_code,
        item.symptoms,
        item.diagnosing_clinician,
        item.healthcare_organization,
        item.treatment_notes,
        item.related_medications_summary,
        item.related_encounters_summary,
      ]
        .filter((v): v is string => typeof v === "string" && v.length > 0)
        .join(" ")
        .toLowerCase();

      if (!searchable.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === "updated_desc") {
      return b.updated_at.localeCompare(a.updated_at);
    }
    const dateA = a.diagnosis_date ?? "";
    const dateB = b.diagnosis_date ?? "";

    // Always place records with an explicit diagnosis_date ahead of undated entries when sorting by diagnosis date.
    if (dateA && !dateB) return -1;
    if (!dateA && dateB) return 1;
    if (dateA && dateB) {
      return sortBy === "diagnosis_date_asc"
        ? dateA.localeCompare(dateB)
        : dateB.localeCompare(dateA);
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
}

export function buildConditionTimeline(
  conditions: MedicalConditionRow[]
): TimelineConditionItem[] {
  const items: TimelineConditionItem[] = conditions.map((condition) => {
    if (condition.diagnosis_date) {
      return {
        condition,
        sortDate: condition.diagnosis_date,
        dateSource: "diagnosis_date",
      };
    }
    return {
      condition,
      sortDate: condition.created_at.slice(0, 10),
      dateSource: "recorded_fallback",
    };
  });

  return items.sort((a, b) => {
    const cmp = b.sortDate.localeCompare(a.sortDate);
    if (cmp !== 0) {
      return cmp;
    }
    return b.condition.updated_at.localeCompare(a.condition.updated_at);
  });
}

export async function getMedicalHistoryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<MedicalHistoryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [conditionsRes, familyRes, docsRes, medsRes] = await Promise.all([
      supabase
        .from("medical_conditions")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("family_medical_history")
        .select("*")
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("medical_documents")
        .select(
          "id, title, category, document_date, mime_type, file_size, source, verification_status, created_at, related_condition_id"
        )
        .eq("patient_id", profile.id)
        .not("related_condition_id", "is", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("patient_medications")
        .select(
          "id, medication_name, strength, strength_unit, dosage_amount, dosage_unit, route, frequency, status, start_date, end_date, source, verification_status, related_condition_id"
        )
        .eq("patient_id", profile.id)
        .not("related_condition_id", "is", null)
        .order("updated_at", { ascending: false }),
    ]);

    const firstError =
      conditionsRes.error ?? familyRes.error ?? docsRes.error ?? medsRes.error;
    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    const conditions = conditionsRes.data ?? [];
    const familyHistory = familyRes.data ?? [];
    const linkedDocumentsByCondition: Record<
      string,
      SafeLinkedDocumentSummary[]
    > = {};

    for (const doc of docsRes.data ?? []) {
      const condId = doc.related_condition_id;
      if (!condId) {
        continue;
      }
      if (!linkedDocumentsByCondition[condId]) {
        linkedDocumentsByCondition[condId] = [];
      }
      linkedDocumentsByCondition[condId].push({
        id: doc.id,
        title: doc.title,
        category: doc.category,
        document_date: doc.document_date,
        mime_type: doc.mime_type,
        file_size: doc.file_size,
        source: doc.source,
        verification_status: doc.verification_status,
        created_at: doc.created_at,
      });
    }

    const linkedMedicationsByCondition: Record<
      string,
      SafeLinkedMedicationSummary[]
    > = {};

    for (const med of medsRes.data ?? []) {
      const condId = med.related_condition_id;
      if (!condId) {
        continue;
      }
      if (!linkedMedicationsByCondition[condId]) {
        linkedMedicationsByCondition[condId] = [];
      }
      linkedMedicationsByCondition[condId].push({
        id: med.id,
        medication_name: med.medication_name,
        strength: med.strength,
        strength_unit: med.strength_unit,
        dosage_amount: med.dosage_amount,
        dosage_unit: med.dosage_unit,
        route: med.route,
        frequency: med.frequency,
        status: med.status,
        start_date: med.start_date,
        end_date: med.end_date,
        source: med.source,
        verification_status: med.verification_status,
      });
    }

    return {
      ok: true,
      data: {
        profile,
        conditions,
        familyHistory,
        linkedDocumentsByCondition,
        linkedMedicationsByCondition,
        summary: {
          totalConditions: conditions.length,
          activeConditions: conditions.filter((c) => c.status === "active")
            .length,
          historicalConditions: conditions.filter(
            (c) => c.status === "historical"
          ).length,
          underInvestigationConditions: conditions.filter(
            (c) => c.status === "under_investigation"
          ).length,
          resolvedConditions: conditions.filter((c) => c.status === "resolved")
            .length,
          patientReportedCount: conditions.filter(
            (c) => c.source === "patient_reported"
          ).length,
          verifiedCount: conditions.filter(
            (c) => c.verification_status === "verified"
          ).length,
          mostRecentlyUpdated: conditions[0] ?? null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createConditionEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: MedicalConditionInput
): Promise<DbResult<MedicalConditionRow>> {
  const provenanceCheck = validatePatientProvenanceInput(
    input as unknown as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceCheck.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceCheck.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceCheck.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    // New patient-entered records are always unverified and restricted to patient-allowed sources.
    const { data, error } = await supabase
      .from("medical_conditions")
      .insert({
        patient_id: profile.id,
        condition_name: input.conditionName,
        description: input.description ?? null,
        medical_code: input.medicalCode ?? null,
        category: input.category ?? "other",
        diagnosis_date: input.diagnosisDate ?? null,
        status: input.status,
        severity: input.severity ?? "unknown",
        symptoms: input.symptoms ?? null,
        diagnosing_clinician: input.diagnosingClinician ?? null,
        healthcare_organization: input.healthcareOrganization ?? null,
        treatment_notes: input.treatmentNotes ?? null,
        related_medications_summary: input.relatedMedicationsSummary ?? null,
        related_encounters_summary: input.relatedEncountersSummary ?? null,
        source: provenanceCheck.source,
        verification_status: "unverified",
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateConditionEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  conditionId: string,
  input: MedicalConditionInput
): Promise<DbResult<MedicalConditionRow>> {
  const provenanceCheck = validatePatientProvenanceInput(
    input as unknown as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceCheck.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceCheck.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceCheck.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_conditions")
      .select("*")
      .eq("id", conditionId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }

    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Medical condition record not found.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "edit",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const nextSource = resolvePreservedSourceOnUpdate(
      existing.source,
      input.source,
      provenanceCheck.source
    );

    // Patient edits preserve existing provenance unless explicitly changed to another allowed source,
    // and invalidate prior clinical verification.
    const { data, error } = await supabase
      .from("medical_conditions")
      .update({
        condition_name: input.conditionName,
        description: input.description ?? null,
        medical_code: input.medicalCode ?? null,
        category: input.category ?? existing.category ?? "other",
        diagnosis_date: input.diagnosisDate ?? null,
        status: input.status,
        severity: input.severity ?? existing.severity ?? "unknown",
        symptoms: input.symptoms ?? null,
        diagnosing_clinician: input.diagnosingClinician ?? null,
        healthcare_organization: input.healthcareOrganization ?? null,
        treatment_notes: input.treatmentNotes ?? null,
        related_medications_summary: input.relatedMedicationsSummary ?? null,
        related_encounters_summary: input.relatedEncountersSummary ?? null,
        source: nextSource,
        verification_status: "unverified",
        verified_by: null,
        verified_at: null,
        verification_notes: null,
      })
      .eq("id", conditionId)
      .eq("patient_id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateConditionStatusEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  conditionId: string,
  nextStatus: ConditionStatus
): Promise<DbResult<MedicalConditionRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_conditions")
      .select("*")
      .eq("id", conditionId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }

    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Medical condition record not found.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "status_change",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const { data, error } = await supabase
      .from("medical_conditions")
      .update({
        status: nextStatus,
        verification_status: "unverified",
        verified_by: null,
        verified_at: null,
        verification_notes: null,
      })
      .eq("id", conditionId)
      .eq("patient_id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function deleteConditionEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  conditionId: string
): Promise<DbResult<{ deletedId: string }>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_conditions")
      .select("id, source, verification_status")
      .eq("id", conditionId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Medical condition record not found.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "delete",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const { data: deletedRows, error } = await supabase
      .from("medical_conditions")
      .delete()
      .eq("id", conditionId)
      .eq("patient_id", profile.id)
      .select("id");

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    if (!deletedRows || deletedRows.length === 0) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Medical condition record not found.",
        },
      };
    }

    return { ok: true, data: { deletedId: conditionId } };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
