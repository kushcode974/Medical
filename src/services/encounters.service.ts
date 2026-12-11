import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import { isActiveEncounterStatus } from "@/lib/utils/format";
import {
  encounterConditionLinkSchema,
  encounterCreateSchema,
  encounterFilterSchema,
  encounterMedicationCorrectionSchema,
  encounterMedicationEventCreateSchema,
  encounterUpdateSchema,
  type EncounterFilterInput,
  type ValidatedEncounterConditionLinkInput,
  type ValidatedEncounterInput,
  type ValidatedEncounterMedicationCorrectionInput,
  type ValidatedEncounterMedicationEventInput,
} from "@/lib/validations/encounters";
import { type MedicalDocumentSummary } from "@/services/medical-documents.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import {
  listPatientAuditHistory,
  type AuditServiceResult,
  type PatientAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type {
  ConditionCategory,
  ConditionStatus,
  Database,
  EncounterConditionRelationshipType,
  MedicalEncounterConditionRow,
  MedicalEncounterInsert,
  MedicalEncounterMedicationInsert,
  MedicalEncounterMedicationRow,
  MedicalEncounterRow,
  MedicalEncounterUpdate,
  MedicationRoute,
  MedicationStatus,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface EncounterConditionOption {
  id: string;
  condition_name: string;
  status: ConditionStatus;
  category: ConditionCategory;
}

export interface EncounterMedicationOption {
  id: string;
  medication_name: string;
  generic_name: string | null;
  strength: string | null;
  strength_unit: string | null;
  dosage_amount: string | null;
  dosage_unit: string | null;
  frequency: string | null;
  route: MedicationRoute | null;
  status: MedicationStatus;
}

export interface AnnotatedEncounterMedicationEvent {
  event: MedicalEncounterMedicationRow;
  supersededByEventId: string | null;
  isSuperseded: boolean;
  isRetracted: boolean;
  isEffectiveActive: boolean;
  canCorrectOrRetract: boolean;
}

export interface EncounterRegistryData {
  profile: PatientProfileRow;
  encounters: MedicalEncounterRow[];
  conditionLinks: MedicalEncounterConditionRow[];
  medicationEvents: MedicalEncounterMedicationRow[];
  conditions: EncounterConditionOption[];
  medications: EncounterMedicationOption[];
  documents: MedicalDocumentSummary[];
  conditionLinksByEncounter: Record<string, MedicalEncounterConditionRow[]>;
  medicationEventsByEncounter: Record<string, MedicalEncounterMedicationRow[]>;
  linkedDocumentsByEncounter: Record<string, MedicalDocumentSummary[]>;
  linkedMeasurementsByEncounter: Record<string, PatientMeasurementRow[]>;
  linkedLabResultsByEncounter: Record<string, PatientLaboratoryResultRow[]>;
  summary: {
    totalCount: number;
    activeCount: number;
    plannedCount: number;
    inProgressCount: number;
    completedCount: number;
    cancelledCount: number;
    archivedCount: number;
    enteredInErrorCount: number;
    verifiedCount: number;
    unverifiedCount: number;
    mostRecentEncounter: MedicalEncounterRow | null;
  };
}

/**
 * Resolves effective, superseded, and entered-in-error states over an append-only
 * list of encounter medication events without mutating or losing history.
 */
export function resolveEncounterMedicationEventStates(
  events: MedicalEncounterMedicationRow[]
): AnnotatedEncounterMedicationEvent[] {
  const sorted = [...events].sort((a, b) => {
    const timeDiff = Date.parse(b.event_at) - Date.parse(a.event_at);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    if (b.event_sequence !== a.event_sequence) {
      return b.event_sequence - a.event_sequence;
    }
    return b.created_at.localeCompare(a.created_at);
  });

  const successorByTarget = new Map<string, MedicalEncounterMedicationRow>();
  for (const evt of sorted) {
    if (evt.supersedes_event_id && !successorByTarget.has(evt.supersedes_event_id)) {
      successorByTarget.set(evt.supersedes_event_id, evt);
    }
  }

  const voidedTargets = new Set<string>();
  for (const evt of sorted) {
    if (evt.change_type === "entered_in_error" && evt.supersedes_event_id) {
      voidedTargets.add(evt.supersedes_event_id);
    }
  }

  return sorted.map((evt) => {
    const successor = successorByTarget.get(evt.id) ?? null;
    const isSuperseded = successor !== null;
    const isRetracted =
      evt.change_type === "entered_in_error" || voidedTargets.has(evt.id);
    const isEffectiveActive = !isSuperseded && !isRetracted;
    const canCorrectOrRetract =
      !isSuperseded && evt.change_type !== "entered_in_error";

    return {
      event: evt,
      supersededByEventId: successor?.id ?? null,
      isSuperseded,
      isRetracted,
      isEffectiveActive,
      canCorrectOrRetract,
    };
  });
}

export function filterAndSortEncounters(
  encounters: MedicalEncounterRow[],
  rawFilter?: Partial<EncounterFilterInput>
): MedicalEncounterRow[] {
  const parsed = encounterFilterSchema.safeParse(rawFilter ?? {});
  const filter: EncounterFilterInput = parsed.success
    ? parsed.data
    : {
        query: "",
        status: "all",
        encounterType: "all",
        includeArchived: false,
        sortBy: "date_desc",
      };

  const q = filter.query.trim().toLowerCase();

  const filtered = encounters.filter((item) => {
    if (filter.status !== "all") {
      if (item.status !== filter.status) {
        return false;
      }
    } else if (!filter.includeArchived && !isActiveEncounterStatus(item.status)) {
      return false;
    }

    if (
      filter.encounterType !== "all" &&
      item.encounter_type !== filter.encounterType
    ) {
      return false;
    }

    if (q.length > 0) {
      const searchable = [
        item.title,
        item.facility_name,
        item.department,
        item.clinician_name,
        item.clinician_specialty,
        item.reason_for_visit,
        item.chief_complaint,
        item.symptoms,
        item.clinical_summary,
      ]
        .filter((part): part is string => Boolean(part))
        .join(" ")
        .toLowerCase();

      if (!searchable.includes(q)) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filter.sortBy) {
      case "date_asc":
        return (
          a.encounter_date.localeCompare(b.encounter_date) ||
          a.created_at.localeCompare(b.created_at)
        );
      case "updated_desc":
        return b.updated_at.localeCompare(a.updated_at);
      case "title_asc":
        return a.title.localeCompare(b.title);
      case "date_desc":
      default:
        return (
          b.encounter_date.localeCompare(a.encounter_date) ||
          b.created_at.localeCompare(a.created_at)
        );
    }
  });
}

export async function getEncounterRegistryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<EncounterRegistryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [
      encountersRes,
      conditionLinksRes,
      medicationEventsRes,
      conditionsRes,
      medicationsRes,
      documentsRes,
      linkedMeasurements,
      linkedLabResults,
    ] = await Promise.all([
      supabase
        .from("medical_encounters")
        .select("*")
        .eq("patient_id", profile.id)
        .order("encounter_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("medical_encounter_conditions")
        .select("*")
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("medical_encounter_medications")
        .select("*")
        .eq("patient_id", profile.id)
        .order("event_at", { ascending: false })
        .order("event_sequence", { ascending: false }),
      supabase
        .from("medical_conditions")
        .select("id, condition_name, status, category")
        .eq("patient_id", profile.id)
        .order("condition_name", { ascending: true }),
      supabase
        .from("patient_medications")
        .select(
          "id, medication_name, generic_name, strength, strength_unit, dosage_amount, dosage_unit, frequency, route, status"
        )
        .eq("patient_id", profile.id)
        .order("medication_name", { ascending: true }),
      supabase
        .from("medical_documents")
        .select(
          "id, patient_id, related_condition_id, related_allergy_id, related_medication_id, related_encounter_id, title, category, original_filename, mime_type, file_size, document_date, issuing_organization, issuing_authority, description, source, verification_status, verified_by, verified_at, verification_notes, created_at, updated_at"
        )
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false }),
      (async (): Promise<PatientMeasurementRow[]> => {
        try {
          const res = await supabase
            .from("patient_measurements")
            .select("*")
            .eq("patient_id", profile.id)
            .not("related_encounter_id", "is", null)
            .order("measured_at", { ascending: false })
            .limit(150);
          return res.error ? [] : (res.data ?? []);
        } catch {
          return [];
        }
      })(),
      (async (): Promise<PatientLaboratoryResultRow[]> => {
        try {
          const res = await supabase
            .from("patient_laboratory_results")
            .select("*")
            .eq("patient_id", profile.id)
            .not("related_encounter_id", "is", null)
            .order("test_date", { ascending: false })
            .limit(150);
          return res.error ? [] : (res.data ?? []);
        } catch {
          return [];
        }
      })(),
    ]);

    const firstError =
      encountersRes.error ??
      conditionLinksRes.error ??
      medicationEventsRes.error ??
      conditionsRes.error ??
      medicationsRes.error ??
      documentsRes.error;

    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    const encounters = encountersRes.data ?? [];
    const conditionLinks = conditionLinksRes.data ?? [];
    const medicationEvents = medicationEventsRes.data ?? [];
    const conditions = conditionsRes.data ?? [];
    const medications = medicationsRes.data ?? [];
    const documents = (documentsRes.data ?? []) as MedicalDocumentSummary[];

    const conditionLinksByEncounter: Record<
      string,
      MedicalEncounterConditionRow[]
    > = {};
    for (const link of conditionLinks) {
      const list = conditionLinksByEncounter[link.encounter_id] ?? [];
      list.push(link);
      conditionLinksByEncounter[link.encounter_id] = list;
    }

    const medicationEventsByEncounter: Record<
      string,
      MedicalEncounterMedicationRow[]
    > = {};
    for (const evt of medicationEvents) {
      const list = medicationEventsByEncounter[evt.encounter_id] ?? [];
      list.push(evt);
      medicationEventsByEncounter[evt.encounter_id] = list;
    }

    const linkedDocumentsByEncounter: Record<string, MedicalDocumentSummary[]> =
      {};
    for (const doc of documents) {
      if (!doc.related_encounter_id) {
        continue;
      }
      const list = linkedDocumentsByEncounter[doc.related_encounter_id] ?? [];
      list.push(doc);
      linkedDocumentsByEncounter[doc.related_encounter_id] = list;
    }

    const linkedMeasurementsByEncounter: Record<
      string,
      PatientMeasurementRow[]
    > = {};
    for (const meas of linkedMeasurements) {
      if (!meas.related_encounter_id) {
        continue;
      }
      const list =
        linkedMeasurementsByEncounter[meas.related_encounter_id] ?? [];
      list.push(meas);
      linkedMeasurementsByEncounter[meas.related_encounter_id] = list;
    }

    const linkedLabResultsByEncounter: Record<
      string,
      PatientLaboratoryResultRow[]
    > = {};
    for (const lab of linkedLabResults) {
      if (!lab.related_encounter_id) {
        continue;
      }
      const list = linkedLabResultsByEncounter[lab.related_encounter_id] ?? [];
      list.push(lab);
      linkedLabResultsByEncounter[lab.related_encounter_id] = list;
    }

    const activeEncounters = encounters.filter((item) =>
      isActiveEncounterStatus(item.status)
    );

    return {
      ok: true,
      data: {
        profile,
        encounters,
        conditionLinks,
        medicationEvents,
        conditions,
        medications,
        documents,
        conditionLinksByEncounter,
        medicationEventsByEncounter,
        linkedDocumentsByEncounter,
        linkedMeasurementsByEncounter,
        linkedLabResultsByEncounter,
        summary: {
          totalCount: encounters.length,
          activeCount: activeEncounters.length,
          plannedCount: encounters.filter((e) => e.status === "planned").length,
          inProgressCount: encounters.filter((e) => e.status === "in_progress")
            .length,
          completedCount: encounters.filter((e) => e.status === "completed")
            .length,
          cancelledCount: encounters.filter((e) => e.status === "cancelled")
            .length,
          archivedCount: encounters.filter((e) => e.status === "archived")
            .length,
          enteredInErrorCount: encounters.filter(
            (e) => e.status === "entered_in_error"
          ).length,
          verifiedCount: encounters.filter(
            (e) => e.verification_status === "verified"
          ).length,
          unverifiedCount: encounters.filter(
            (e) => e.verification_status !== "verified"
          ).length,
          mostRecentEncounter: activeEncounters[0] ?? encounters[0] ?? null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createEncounterEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  rawInput: ValidatedEncounterInput | Record<string, unknown>
): Promise<DbResult<MedicalEncounterRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    rawInput as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceResult.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const parsed = encounterCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          parsed.error.issues[0]?.message ??
          "Please review the encounter details.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const input = parsed.data;
  const insertPayload: MedicalEncounterInsert = {
    patient_id: profileResult.data.id,
    encounter_type: input.encounterType,
    title: input.title,
    encounter_date: input.encounterDate,
    encounter_end_date: input.encounterEndDate,
    admission_date: input.admissionDate,
    discharge_date: input.dischargeDate,
    status: input.status,
    facility_name: input.facilityName,
    department: input.department,
    clinician_name: input.clinicianName,
    clinician_specialty: input.clinicianSpecialty,
    reason_for_visit: input.reasonForVisit,
    chief_complaint: input.chiefComplaint,
    symptoms: input.symptoms,
    clinical_summary: input.clinicalSummary,
    treatment_summary: input.treatmentSummary,
    outcome_notes: input.outcomeNotes,
    follow_up_instructions: input.followUpInstructions,
    follow_up_date: input.followUpDate,
    patient_notes: input.patientNotes,
    source: provenanceResult.source,
    source_details: input.sourceDetails,
    verification_status: provenanceResult.verificationStatus,
  };

  try {
    const { data, error } = await supabase
      .from("medical_encounters")
      .insert(insertPayload)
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

export async function updateEncounterEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  encounterId: string,
  rawInput: ValidatedEncounterInput | Record<string, unknown>
): Promise<DbResult<MedicalEncounterRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    rawInput as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceResult.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const parsed = encounterUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          parsed.error.issues[0]?.message ??
          "Please review the encounter details.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_encounters")
      .select("id, patient_id, status, source, verification_status")
      .eq("id", encounterId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "The medical encounter could not be found in your account.",
        },
      };
    }

    if (existing.status === "entered_in_error") {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "Encounters marked Entered in Error cannot be edited or reactivated. Record a new encounter instead.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      existingLifecycleStatus: existing.status,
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

    const input = parsed.data;
    const updatePayload: MedicalEncounterUpdate = {
      encounter_type: input.encounterType,
      title: input.title,
      encounter_date: input.encounterDate,
      encounter_end_date: input.encounterEndDate,
      admission_date: input.admissionDate,
      discharge_date: input.dischargeDate,
      status: input.status,
      facility_name: input.facilityName,
      department: input.department,
      clinician_name: input.clinicianName,
      clinician_specialty: input.clinicianSpecialty,
      reason_for_visit: input.reasonForVisit,
      chief_complaint: input.chiefComplaint,
      symptoms: input.symptoms,
      clinical_summary: input.clinicalSummary,
      treatment_summary: input.treatmentSummary,
      outcome_notes: input.outcomeNotes,
      follow_up_instructions: input.followUpInstructions,
      follow_up_date: input.followUpDate,
      patient_notes: input.patientNotes,
      source_details: input.sourceDetails,
      source: resolvePreservedSourceOnUpdate(
        existing.source,
        input.source,
        provenanceResult.source
      ),
    };

    const { data, error } = await supabase
      .from("medical_encounters")
      .update(updatePayload)
      .eq("id", encounterId)
      .eq("patient_id", profileResult.data.id)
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

export async function transitionEncounterStatus(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  encounterId: string,
  nextStatus: "archived" | "entered_in_error" | "completed"
): Promise<DbResult<MedicalEncounterRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_encounters")
      .select("id, status, source, verification_status")
      .eq("id", encounterId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "The medical encounter could not be found in your account.",
        },
      };
    }

    if (existing.status === "entered_in_error") {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "Encounters marked Entered in Error cannot change status. Create a new corrected encounter instead.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      existingLifecycleStatus: existing.status,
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
      .from("medical_encounters")
      .update({ status: nextStatus })
      .eq("id", encounterId)
      .eq("patient_id", profileResult.data.id)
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

export async function deleteUnlinkedEncounterEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  encounterId: string
): Promise<DbResult<{ deletedId: string }>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const [condLinksRes, medEventsRes] = await Promise.all([
      supabase
        .from("medical_encounter_conditions")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profileResult.data.id)
        .eq("encounter_id", encounterId),
      supabase
        .from("medical_encounter_medications")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profileResult.data.id)
        .eq("encounter_id", encounterId),
    ]);

    if (condLinksRes.error || medEventsRes.error) {
      return {
        ok: false,
        error: mapDatabaseError(condLinksRes.error ?? medEventsRes.error),
      };
    }

    if ((medEventsRes.count ?? 0) > 0) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "Encounters with medication lifecycle events cannot be physically deleted. Archive the encounter or mark it Entered in Error instead.",
        },
      };
    }

    if ((condLinksRes.count ?? 0) > 0) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "Unlink associated conditions first, or archive / mark the encounter Entered in Error to preserve history.",
        },
      };
    }

    const docsRes = await supabase
      .from("medical_documents")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", profileResult.data.id)
      .eq("related_encounter_id", encounterId);

    if (docsRes.error) {
      return {
        ok: false,
        error: mapDatabaseError(docsRes.error),
      };
    }

    if ((docsRes.count ?? 0) > 0) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "Unlink associated medical documents first, or archive / mark the encounter Entered in Error to preserve history.",
        },
      };
    }

    const { data: existingEnc, error: existingErr } = await supabase
      .from("medical_encounters")
      .select("id, status, source, verification_status")
      .eq("id", encounterId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (existingErr) {
      return { ok: false, error: mapDatabaseError(existingErr) };
    }
    if (!existingEnc) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "The medical encounter could not be found in your account.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existingEnc.source,
      existingVerificationStatus: existingEnc.verification_status,
      existingLifecycleStatus: existingEnc.status,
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

    const { error } = await supabase
      .from("medical_encounters")
      .delete()
      .eq("id", encounterId)
      .eq("patient_id", profileResult.data.id);

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data: { deletedId: encounterId } };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function linkConditionToEncounter(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  rawInput: ValidatedEncounterConditionLinkInput | Record<string, unknown>
): Promise<DbResult<MedicalEncounterConditionRow>> {
  const parsed = encounterConditionLinkSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          parsed.error.issues[0]?.message ??
          "Invalid condition link information.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const input = parsed.data;
  try {
    const [encRes, condRes] = await Promise.all([
      supabase
        .from("medical_encounters")
        .select("id, patient_id")
        .eq("id", input.encounterId)
        .eq("patient_id", profileResult.data.id)
        .maybeSingle(),
      supabase
        .from("medical_conditions")
        .select("id, patient_id")
        .eq("id", input.conditionId)
        .eq("patient_id", profileResult.data.id)
        .maybeSingle(),
    ]);

    if (encRes.error || condRes.error) {
      return {
        ok: false,
        error: mapDatabaseError(encRes.error ?? condRes.error),
      };
    }

    if (!encRes.data || encRes.data.patient_id !== profileResult.data.id) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message: "The selected medical encounter does not belong to your account.",
        },
      };
    }

    if (!condRes.data || condRes.data.patient_id !== profileResult.data.id) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message: "The selected medical condition does not belong to your account.",
        },
      };
    }

    const { data, error } = await supabase
      .from("medical_encounter_conditions")
      .insert({
        patient_id: profileResult.data.id,
        encounter_id: input.encounterId,
        condition_id: input.conditionId,
        relationship_type: input.relationshipType,
        clinical_notes: input.clinicalNotes,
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

export async function updateEncounterConditionLink(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  linkId: string,
  input: {
    relationshipType: EncounterConditionRelationshipType;
    clinicalNotes: string | null;
  }
): Promise<DbResult<MedicalEncounterConditionRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data, error } = await supabase
      .from("medical_encounter_conditions")
      .update({
        relationship_type: input.relationshipType,
        clinical_notes: input.clinicalNotes,
      })
      .eq("id", linkId)
      .eq("patient_id", profileResult.data.id)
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

export async function unlinkConditionFromEncounter(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  linkId: string
): Promise<DbResult<{ deletedId: string }>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { error } = await supabase
      .from("medical_encounter_conditions")
      .delete()
      .eq("id", linkId)
      .eq("patient_id", profileResult.data.id);

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data: { deletedId: linkId } };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createEncounterMedicationEvent(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  rawInput: ValidatedEncounterMedicationEventInput | Record<string, unknown>
): Promise<DbResult<MedicalEncounterMedicationRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    rawInput as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceResult.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const parsed = encounterMedicationEventCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          parsed.error.issues[0]?.message ??
          "Invalid medication event payload.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const input = parsed.data;
  try {
    const [encRes, medRes] = await Promise.all([
      supabase
        .from("medical_encounters")
        .select("id, patient_id, status")
        .eq("id", input.encounterId)
        .eq("patient_id", profileResult.data.id)
        .maybeSingle(),
      supabase
        .from("patient_medications")
        .select("id, patient_id")
        .eq("id", input.medicationId)
        .eq("patient_id", profileResult.data.id)
        .maybeSingle(),
    ]);

    if (encRes.error || medRes.error) {
      return {
        ok: false,
        error: mapDatabaseError(encRes.error ?? medRes.error),
      };
    }

    if (!encRes.data || encRes.data.patient_id !== profileResult.data.id) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message: "The selected medical encounter does not belong to your account.",
        },
      };
    }

    if (encRes.data.status === "entered_in_error") {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "New clinical medication events cannot be logged on an encounter marked Entered in Error.",
        },
      };
    }

    if (!medRes.data || medRes.data.patient_id !== profileResult.data.id) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message: "The selected medication does not belong to your account.",
        },
      };
    }

    // event_sequence omitted (0 default) -> database BEFORE INSERT trigger serializes & assigns sequentially.
    const insertPayload: MedicalEncounterMedicationInsert = {
      patient_id: profileResult.data.id,
      encounter_id: input.encounterId,
      medication_id: input.medicationId,
      change_type: input.changeType,
      dosage_snapshot: input.dosageSnapshot,
      frequency_snapshot: input.frequencySnapshot,
      route_snapshot: input.routeSnapshot,
      status_snapshot: input.statusSnapshot,
      change_notes: input.changeNotes,
      event_at: new Date(input.eventAt).toISOString(),
      source: provenanceResult.source,
      source_details: input.sourceDetails,
      verification_status: provenanceResult.verificationStatus,
    };

    const { data, error } = await supabase
      .from("medical_encounter_medications")
      .insert(insertPayload)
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

export async function correctEncounterMedicationEvent(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  rawInput:
    | ValidatedEncounterMedicationCorrectionInput
    | Record<string, unknown>
): Promise<DbResult<MedicalEncounterMedicationRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    rawInput as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceResult.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const parsed = encounterMedicationCorrectionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          parsed.error.issues[0]?.message ??
          "Invalid medication event correction details.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const input = parsed.data;
  try {
    const { data: target, error: targetError } = await supabase
      .from("medical_encounter_medications")
      .select("*")
      .eq("id", input.supersedesEventId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (targetError) {
      return { ok: false, error: mapDatabaseError(targetError) };
    }

    if (!target || target.patient_id !== profileResult.data.id) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The target medication event could not be found in your patient account.",
        },
      };
    }

    if (
      target.encounter_id !== input.encounterId ||
      target.medication_id !== input.medicationId
    ) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "A correction must reference the same encounter and medication as the original event.",
        },
      };
    }

    if (target.change_type === "entered_in_error") {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "An event already marked Entered in Error cannot be superseded.",
        },
      };
    }

    const { data: existingSup, error: existingSupError } = await supabase
      .from("medical_encounter_medications")
      .select("id")
      .eq("supersedes_event_id", target.id)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (existingSupError) {
      return { ok: false, error: mapDatabaseError(existingSupError) };
    }

    if (existingSup) {
      return {
        ok: false,
        error: {
          code: "duplicate_record",
          message: "This medication event has already been superseded.",
        },
      };
    }

    const requestedTime = Date.parse(input.eventAt);
    const targetTime = Date.parse(target.event_at);
    const effectiveEventAt =
      requestedTime >= targetTime
        ? new Date(requestedTime).toISOString()
        : new Date(targetTime).toISOString();

    const insertPayload: MedicalEncounterMedicationInsert = {
      patient_id: profileResult.data.id,
      encounter_id: input.encounterId,
      medication_id: input.medicationId,
      change_type: input.correctionKind,
      dosage_snapshot:
        input.correctionKind === "entered_in_error"
          ? null
          : input.dosageSnapshot,
      frequency_snapshot:
        input.correctionKind === "entered_in_error"
          ? null
          : input.frequencySnapshot,
      route_snapshot:
        input.correctionKind === "entered_in_error"
          ? null
          : input.routeSnapshot,
      status_snapshot:
        input.correctionKind === "entered_in_error"
          ? null
          : input.statusSnapshot,
      change_notes: input.changeNotes,
      event_at: effectiveEventAt,
      supersedes_event_id: target.id,
      source: provenanceResult.source,
      verification_status: provenanceResult.verificationStatus,
    };

    const { data, error } = await supabase
      .from("medical_encounter_medications")
      .insert(insertPayload)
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

const ENCOUNTER_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function getEncounterAuditHistory(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  encounterId?: string
): Promise<AuditServiceResult<PatientAuditHistoryItem[]>> {
  const trimmedEncounterId = encounterId?.trim();
  if (trimmedEncounterId && !ENCOUNTER_UUID_REGEX.test(trimmedEncounterId)) {
    return {
      ok: false,
      error: {
        code: "database_error",
        message: "Invalid encounter reference for audit history.",
      },
    };
  }

  return listPatientAuditHistory(supabase, {
    entityType: "medical_encounter",
    entityId: trimmedEncounterId || undefined,
    limit: trimmedEncounterId ? 25 : 30,
    expectedUserId: verifiedUserId,
  });
}
