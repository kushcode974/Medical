import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import { isCurrentMedicationStatus } from "@/lib/utils/format";
import {
  isAllowedMedicationTransition,
  type MedicationFilterInput,
  type ValidatedMedicationInput,
} from "@/lib/validations/medications";
import {
  resolveEncounterMedicationEventStates,
  type AnnotatedEncounterMedicationEvent,
} from "@/services/encounters.service";
import type { SafeLinkedDocumentSummary } from "@/services/medical-history.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import {
  listPatientAuditHistory,
  type AuditServiceResult,
  type PatientAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type {
  AuditEventType,
  ConditionCategory,
  ConditionStatus,
  Database,
  MedicalEncounterMedicationRow,
  MedicalEncounterRow,
  MedicationStatus,
  PatientMedicationRow,
  PatientMedicationUpdate,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface MedicationConditionOption {
  id: string;
  condition_name: string;
  status: ConditionStatus;
  category: ConditionCategory;
}

export type MedicationEncounterSummary = Pick<
  MedicalEncounterRow,
  | "id"
  | "title"
  | "encounter_type"
  | "encounter_date"
  | "status"
  | "facility_name"
  | "clinician_name"
>;

export interface OriginatingEncounterInfo {
  encounter: MedicationEncounterSummary;
  event: MedicalEncounterMedicationRow;
}

export interface MedicationRegimenChangeField {
  label: string;
  previousValue: string | null;
  newValue: string | null;
}

export interface MedicationRegimenChangeItem {
  occurredAt: string;
  eventType: AuditEventType;
  actorRoleLabel: string;
  sourceLabel: string | null;
  verificationLabel: string | null;
  changeSummary: string;
  fieldsChanged: MedicationRegimenChangeField[];
}

export interface MedicationRegistryData {
  profile: PatientProfileRow;
  medications: PatientMedicationRow[];
  conditions: MedicationConditionOption[];
  documents: SafeLinkedDocumentSummary[];
  linkedDocumentsByMedication: Record<string, SafeLinkedDocumentSummary[]>;
  encountersById: Record<string, MedicationEncounterSummary>;
  encounterEventsByMedication: Record<
    string,
    AnnotatedEncounterMedicationEvent[]
  >;
  originatingEncounterByMedication: Record<string, OriginatingEncounterInfo>;
  summary: {
    totalCount: number;
    currentCount: number;
    activeCount: number;
    prescribedCount: number;
    modifiedCount: number;
    onHoldCount: number;
    completedCount: number;
    discontinuedCount: number;
    historicalCount: number;
    verifiedCount: number;
    unverifiedCount: number;
    mostRecentlyUpdated: PatientMedicationRow | null;
  };
}

const REGIMEN_AUDIT_FIELDS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "strength", label: "Strength" },
  { key: "strength_unit", label: "Strength unit" },
  { key: "dosage_amount", label: "Dosage" },
  { key: "dosage_unit", label: "Dosage unit" },
  { key: "frequency", label: "Frequency" },
  { key: "route", label: "Route" },
  { key: "instructions", label: "Instructions" },
  { key: "prescribing_clinician", label: "Prescribing clinician" },
  { key: "prescribing_organization", label: "Clinic / pharmacy" },
  { key: "start_date", label: "Start date" },
  { key: "end_date", label: "End date" },
  { key: "status", label: "Status" },
  { key: "discontinuation_reason", label: "Stop / change reason" },
];

function stringifyAuditFieldValue(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === "number" || typeof val === "boolean") {
    return String(val);
  }
  return null;
}

/**
 * Extracts structured prescription, dosage, frequency, prescriber, and status transitions
 * from a medication's immutable audit history without inventing changes.
 */
export function extractMedicationRegimenChanges(
  items: PatientAuditHistoryItem[]
): MedicationRegimenChangeItem[] {
  const results: MedicationRegimenChangeItem[] = [];

  for (const item of items) {
    if (item.entityType !== "medication") continue;

    const fieldsChanged: MedicationRegimenChangeField[] = [];
    const prevObj = item.previousValues ?? {};
    const nextObj = item.newValues ?? {};

    for (const field of REGIMEN_AUDIT_FIELDS) {
      const prevStr = stringifyAuditFieldValue(prevObj[field.key]);
      const nextStr = stringifyAuditFieldValue(nextObj[field.key]);

      if (item.eventType === "created") {
        if (nextStr !== null) {
          fieldsChanged.push({
            label: field.label,
            previousValue: null,
            newValue: nextStr,
          });
        }
      } else if (prevStr !== nextStr) {
        fieldsChanged.push({
          label: field.label,
          previousValue: prevStr,
          newValue: nextStr,
        });
      }
    }

    if (
      fieldsChanged.length > 0 ||
      item.eventType === "created" ||
      item.eventType === "status_changed"
    ) {
      results.push({
        occurredAt: item.occurredAt,
        eventType: item.eventType,
        actorRoleLabel: item.actorRoleLabel,
        sourceLabel: item.newSourceLabel,
        verificationLabel: item.newVerificationLabel,
        changeSummary: item.changeSummary,
        fieldsChanged,
      });
    }
  }

  return results;
}

function normalizeMedicationMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Surfaces potential duplicate medications without blocking legitimate entries or auto-merging.
 */
export function findPotentialDuplicateMedications(
  medications: PatientMedicationRow[],
  candidateName: string,
  excludeMedicationId?: string
): PatientMedicationRow[] {
  const normalizedCandidate = normalizeMedicationMatch(candidateName);
  if (normalizedCandidate.length < 2) {
    return [];
  }

  return medications.filter((item) => {
    if (excludeMedicationId && item.id === excludeMedicationId) {
      return false;
    }

    const candidates = [item.medication_name, item.generic_name, item.brand_name]
      .filter((v): v is string => Boolean(v))
      .map(normalizeMedicationMatch);

    return candidates.some((existing) => {
      if (!existing) return false;
      if (existing === normalizedCandidate) return true;
      if (normalizedCandidate.length >= 4 && existing.includes(normalizedCandidate)) {
        return true;
      }
      if (existing.length >= 4 && normalizedCandidate.includes(existing)) {
        return true;
      }
      return false;
    });
  });
}

export function filterAndSortMedications(
  medications: PatientMedicationRow[],
  filter: Partial<MedicationFilterInput>
): PatientMedicationRow[] {
  const query = (filter.query ?? "").trim().toLowerCase();
  const status = filter.status ?? "all";
  const category = filter.category ?? "all";
  const medicationType = filter.medicationType ?? "all";
  const sortBy = filter.sortBy ?? "updated_desc";

  const filtered = medications.filter((med) => {
    if (status === "current" && !isCurrentMedicationStatus(med.status)) {
      return false;
    }
    if (status === "historical" && isCurrentMedicationStatus(med.status)) {
      return false;
    }
    if (
      status !== "all" &&
      status !== "current" &&
      status !== "historical" &&
      med.status !== status
    ) {
      return false;
    }

    if (category !== "all" && med.medication_category !== category) {
      return false;
    }

    if (medicationType !== "all" && med.medication_type !== medicationType) {
      return false;
    }

    if (query.length > 0) {
      const searchable = [
        med.medication_name,
        med.generic_name,
        med.brand_name,
        med.indication,
        med.prescribing_clinician,
        med.prescribing_organization,
        med.instructions,
      ]
        .filter((v): v is string => Boolean(v))
        .join(" ")
        .toLowerCase();

      if (!searchable.includes(query)) {
        return false;
      }
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sortBy === "name_asc") {
      return a.medication_name.localeCompare(b.medication_name);
    }
    if (sortBy === "start_date_desc") {
      const aDate = a.start_date ?? "";
      const bDate = b.start_date ?? "";
      if (aDate !== bDate) {
        return bDate.localeCompare(aDate);
      }
    }
    return b.updated_at.localeCompare(a.updated_at);
  });

  return sorted;
}

async function assertPatientOwnsRelatedEntities(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedConditionId: string | null,
  relatedDocumentId: string | null
): Promise<DbResult<true>> {
  if (relatedConditionId) {
    const { data, error } = await supabase
      .from("medical_conditions")
      .select("id")
      .eq("id", relatedConditionId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected medical condition does not belong to your MedPass account.",
        },
      };
    }
  }

  if (relatedDocumentId) {
    const { data, error } = await supabase
      .from("medical_documents")
      .select("id")
      .eq("id", relatedDocumentId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected medical document does not belong to your MedPass account.",
        },
      };
    }
  }

  return { ok: true, data: true };
}

export async function getMedicationRegistryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<MedicationRegistryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [medsRes, conditionsRes, docsRes, encEventsRes, encountersRes] =
      await Promise.all([
        supabase
          .from("patient_medications")
          .select("*")
          .eq("patient_id", profile.id)
          .order("updated_at", { ascending: false }),
        supabase
          .from("medical_conditions")
          .select("id, condition_name, status, category")
          .eq("patient_id", profile.id)
          .order("condition_name", { ascending: true }),
        supabase
          .from("medical_documents")
          .select(
            "id, title, category, document_date, mime_type, file_size, source, verification_status, created_at, related_medication_id"
          )
          .eq("patient_id", profile.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("medical_encounter_medications")
          .select("*")
          .eq("patient_id", profile.id)
          .order("event_at", { ascending: false })
          .order("event_sequence", { ascending: false }),
        supabase
          .from("medical_encounters")
          .select(
            "id, title, encounter_type, encounter_date, status, facility_name, clinician_name"
          )
          .eq("patient_id", profile.id)
          .order("encounter_date", { ascending: false }),
      ]);

    const firstError =
      medsRes.error ??
      conditionsRes.error ??
      docsRes.error ??
      encEventsRes.error ??
      encountersRes.error;
    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    const medications = medsRes.data ?? [];
    const conditions = (conditionsRes.data ?? []) as MedicationConditionOption[];
    const docRows = docsRes.data ?? [];
    const rawEncMedEvents = encEventsRes.data ?? [];
    const encounterRows = (encountersRes.data ?? []) as MedicationEncounterSummary[];

    const encountersById: Record<string, MedicationEncounterSummary> = {};
    for (const enc of encounterRows) {
      encountersById[enc.id] = enc;
    }

    const groupedEncEvents = new Map<string, MedicalEncounterMedicationRow[]>();
    for (const evt of rawEncMedEvents) {
      const bucket = groupedEncEvents.get(evt.medication_id) ?? [];
      bucket.push(evt);
      groupedEncEvents.set(evt.medication_id, bucket);
    }

    const encounterEventsByMedication: Record<
      string,
      AnnotatedEncounterMedicationEvent[]
    > = {};
    const originatingEncounterByMedication: Record<
      string,
      OriginatingEncounterInfo
    > = {};

    for (const [medId, rawList] of groupedEncEvents) {
      // Group per encounter before resolving supersession chains so cross-encounter
      // sequences don't interfere, then order chronologically newest-first overall.
      const perEncounter = new Map<string, MedicalEncounterMedicationRow[]>();
      for (const evt of rawList) {
        const list = perEncounter.get(evt.encounter_id) ?? [];
        list.push(evt);
        perEncounter.set(evt.encounter_id, list);
      }

      const combined: AnnotatedEncounterMedicationEvent[] = [];
      for (const [, encList] of perEncounter) {
        combined.push(...resolveEncounterMedicationEventStates(encList));
      }

      combined.sort((a, b) => {
        const tDiff =
          Date.parse(b.event.event_at) - Date.parse(a.event.event_at);
        if (tDiff !== 0) return tDiff;
        if (b.event.event_sequence !== a.event.event_sequence) {
          return b.event.event_sequence - a.event.event_sequence;
        }
        return b.event.created_at.localeCompare(a.event.created_at);
      });

      encounterEventsByMedication[medId] = combined;

      // Determine originating encounter from non-retracted visit events:
      // prefer earliest 'prescribed' or 'started' event, otherwise earliest recorded visit event.
      const validEvents = combined.filter(
        (item) =>
          !item.isRetracted &&
          item.event.change_type !== "entered_in_error" &&
          encountersById[item.event.encounter_id]
      );
      if (validEvents.length > 0) {
        const introducing = validEvents.filter(
          (item) =>
            item.event.change_type === "prescribed" ||
            item.event.change_type === "started"
        );
        const candidates = introducing.length > 0 ? introducing : validEvents;
        const earliest = [...candidates].sort((a, b) => {
          const tDiff =
            Date.parse(a.event.event_at) - Date.parse(b.event.event_at);
          if (tDiff !== 0) return tDiff;
          return a.event.event_sequence - b.event.event_sequence;
        })[0];

        if (earliest) {
          const enc = encountersById[earliest.event.encounter_id];
          if (enc) {
            originatingEncounterByMedication[medId] = {
              encounter: enc,
              event: earliest.event,
            };
          }
        }
      }
    }

    const documents: SafeLinkedDocumentSummary[] = docRows.map((doc) => ({
      id: doc.id,
      title: doc.title,
      category: doc.category,
      document_date: doc.document_date,
      mime_type: doc.mime_type,
      file_size: doc.file_size,
      source: doc.source,
      verification_status: doc.verification_status,
      created_at: doc.created_at,
    }));

    const documentsById = new Map<string, SafeLinkedDocumentSummary>(
      documents.map((doc) => [doc.id, doc])
    );

    const linkedDocumentsByMedication: Record<string, SafeLinkedDocumentSummary[]> =
      {};

    const addLinkedDocument = (
      medicationId: string,
      docSummary: SafeLinkedDocumentSummary
    ) => {
      if (!linkedDocumentsByMedication[medicationId]) {
        linkedDocumentsByMedication[medicationId] = [];
      }
      if (
        !linkedDocumentsByMedication[medicationId].some(
          (item) => item.id === docSummary.id
        )
      ) {
        linkedDocumentsByMedication[medicationId].push(docSummary);
      }
    };

    for (const doc of docRows) {
      if (!doc.related_medication_id) continue;
      const summary = documentsById.get(doc.id);
      if (summary) {
        addLinkedDocument(doc.related_medication_id, summary);
      }
    }

    for (const med of medications) {
      if (!med.related_document_id) continue;
      const summary = documentsById.get(med.related_document_id);
      if (summary) {
        addLinkedDocument(med.id, summary);
      }
    }

    const currentCount = medications.filter((m) =>
      isCurrentMedicationStatus(m.status)
    ).length;
    const activeCount = medications.filter((m) => m.status === "active").length;
    const prescribedCount = medications.filter(
      (m) => m.status === "prescribed"
    ).length;
    const modifiedCount = medications.filter(
      (m) => m.status === "modified"
    ).length;
    const onHoldCount = medications.filter((m) => m.status === "on_hold").length;
    const completedCount = medications.filter(
      (m) => m.status === "completed"
    ).length;
    const discontinuedCount = medications.filter(
      (m) => m.status === "discontinued"
    ).length;
    const historicalCount = completedCount + discontinuedCount;
    const verifiedCount = medications.filter(
      (m) => m.verification_status === "verified"
    ).length;
    const unverifiedCount = medications.length - verifiedCount;

    return {
      ok: true,
      data: {
        profile,
        medications,
        conditions,
        documents,
        linkedDocumentsByMedication,
        encountersById,
        encounterEventsByMedication,
        originatingEncounterByMedication,
        summary: {
          totalCount: medications.length,
          currentCount,
          activeCount,
          prescribedCount,
          modifiedCount,
          onHoldCount,
          completedCount,
          discontinuedCount,
          historicalCount,
          verifiedCount,
          unverifiedCount,
          mostRecentlyUpdated: medications[0] ?? null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createMedicationEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: ValidatedMedicationInput
): Promise<DbResult<PatientMedicationRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    input.source ? { source: input.source } : {},
    {
      defaultSource: "patient_reported",
    }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const ownershipResult = await assertPatientOwnsRelatedEntities(
    supabase,
    profileResult.data.id,
    input.relatedConditionId,
    input.relatedDocumentId
  );
  if (!ownershipResult.ok) {
    return ownershipResult;
  }

  try {
    const { data, error } = await supabase
      .from("patient_medications")
      .insert({
        patient_id: profileResult.data.id,
        medication_name: input.medicationName,
        generic_name: input.genericName,
        brand_name: input.brandName,
        medication_category: input.medicationCategory,
        medication_type: input.medicationType,
        strength: input.strength,
        strength_unit: input.strengthUnit,
        dosage_amount: input.dosageAmount,
        dosage_unit: input.dosageUnit,
        route: input.route,
        frequency: input.frequency,
        instructions: input.instructions,
        administration_notes: input.administrationNotes,
        start_date: input.startDate,
        end_date: input.endDate,
        adherence_notes: input.adherenceNotes,
        related_condition_id: input.relatedConditionId,
        related_document_id: input.relatedDocumentId,
        indication: input.indication,
        prescribing_clinician: input.prescribingClinician,
        prescribing_organization: input.prescribingOrganization,
        status: input.status,
        discontinuation_reason: input.discontinuationReason,
        source: provenanceResult.source,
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

export async function updateMedicationEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  medicationId: string,
  input: ValidatedMedicationInput
): Promise<DbResult<PatientMedicationRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    input.source ? { source: input.source } : {},
    {
      defaultSource: "patient_reported",
    }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medications")
      .select("id, status, source, verification_status")
      .eq("id", medicationId)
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
          message: "The medication record could not be found in your MedPass account.",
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

    if (!isAllowedMedicationTransition(existing.status, input.status)) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            existing.status === "completed" || existing.status === "discontinued"
              ? `Completed or discontinued medication records cannot change back to ${input.status}. Record a new medication entry instead.`
              : `Medication status cannot transition from ${existing.status} to ${input.status}.`,
        },
      };
    }

    const ownershipResult = await assertPatientOwnsRelatedEntities(
      supabase,
      profileResult.data.id,
      input.relatedConditionId,
      input.relatedDocumentId
    );
    if (!ownershipResult.ok) {
      return ownershipResult;
    }

    // Strictly includes only the 24 columns permitted by Migration 0007 column-level UPDATE grant.
    const updatePayload: PatientMedicationUpdate = {
      medication_name: input.medicationName,
      generic_name: input.genericName,
      brand_name: input.brandName,
      medication_category: input.medicationCategory,
      medication_type: input.medicationType,
      strength: input.strength,
      strength_unit: input.strengthUnit,
      dosage_amount: input.dosageAmount,
      dosage_unit: input.dosageUnit,
      route: input.route,
      frequency: input.frequency,
      instructions: input.instructions,
      administration_notes: input.administrationNotes,
      start_date: input.startDate,
      end_date: input.endDate,
      adherence_notes: input.adherenceNotes,
      related_condition_id: input.relatedConditionId,
      related_document_id: input.relatedDocumentId,
      indication: input.indication,
      prescribing_clinician: input.prescribingClinician,
      prescribing_organization: input.prescribingOrganization,
      status: input.status,
      discontinuation_reason: input.discontinuationReason,
      source: resolvePreservedSourceOnUpdate(
        existing.source,
        input.source,
        provenanceResult.source
      ),
    };

    const { data, error } = await supabase
      .from("patient_medications")
      .update(updatePayload)
      .eq("id", medicationId)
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

export async function changeMedicationStatus(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  medicationId: string,
  input: {
    status: MedicationStatus;
    effectiveDate?: string | null;
    endDate: string | null;
    actionNote?: string | null;
    discontinuationReason: string | null;
  }
): Promise<DbResult<PatientMedicationRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medications")
      .select(
        "id, status, source, verification_status, start_date, end_date, adherence_notes, discontinuation_reason"
      )
      .eq("id", medicationId)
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
          message:
            "The medication record could not be found in your MedPass account.",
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

    if (existing.status === "on_hold" && input.status === "on_hold") {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: "This medication is already paused.",
        },
      };
    }

    if (!isAllowedMedicationTransition(existing.status, input.status)) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            existing.status === "completed" || existing.status === "discontinued"
              ? `Completed or discontinued medication records cannot change back to ${input.status}. Record a new medication entry instead.`
              : `Medication status cannot transition from ${existing.status} to ${input.status}.`,
        },
      };
    }

    const chosenActionDate = input.effectiveDate ?? input.endDate;
    if (
      existing.start_date &&
      chosenActionDate &&
      chosenActionDate < existing.start_date
    ) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message:
            "Lifecycle action date cannot be earlier than the recorded start date.",
        },
      };
    }

    const isTerminalTarget =
      input.status === "completed" || input.status === "discontinued";
    const resolvedEndDate = isTerminalTarget
      ? chosenActionDate ?? existing.end_date
      : existing.end_date;

    if (
      existing.start_date &&
      resolvedEndDate &&
      resolvedEndDate < existing.start_date
    ) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: "End date cannot be earlier than the recorded start date.",
        },
      };
    }

    const noteText =
      (input.actionNote && input.actionNote.trim()) ||
      (input.discontinuationReason && input.discontinuationReason.trim()) ||
      null;

    // For pause ('on_hold') or resume ('active' from 'on_hold'), preserve non-terminal status
    // without setting end_date, and log the dated pause/resume entry into adherence_notes.
    let nextAdherenceNotes: string | undefined;
    if (
      (input.status === "on_hold" ||
        (existing.status === "on_hold" && input.status === "active")) &&
      (chosenActionDate || noteText)
    ) {
      const actionLabel = input.status === "on_hold" ? "Paused" : "Resumed";
      const dateSegment = chosenActionDate ? ` (${chosenActionDate})` : "";
      const entryLine = `${actionLabel}${dateSegment}${
        noteText ? `: ${noteText}` : ""
      }`;
      const existingNotes = existing.adherence_notes?.trim() ?? "";
      const combined = existingNotes
        ? `${entryLine}\n${existingNotes}`
        : entryLine;
      nextAdherenceNotes = combined.slice(0, 1000);
    }

    const resolvedStopReason =
      input.status === "discontinued" || input.status === "completed"
        ? noteText
        : undefined;

    const updatePayload: PatientMedicationUpdate = {
      status: input.status,
      ...(isTerminalTarget && resolvedEndDate !== null
        ? { end_date: resolvedEndDate }
        : {}),
      ...(resolvedStopReason !== undefined && resolvedStopReason !== null
        ? { discontinuation_reason: resolvedStopReason }
        : {}),
      ...(nextAdherenceNotes !== undefined
        ? { adherence_notes: nextAdherenceNotes }
        : {}),
    };

    const { data, error } = await supabase
      .from("patient_medications")
      .update(updatePayload)
      .eq("id", medicationId)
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

export async function deleteMedicationEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  medicationId: string
): Promise<DbResult<true>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medications")
      .select("id, source, verification_status")
      .eq("id", medicationId)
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
          message: "The medication record could not be found in your MedPass account.",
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

    const { data, error } = await supabase
      .from("patient_medications")
      .delete()
      .eq("id", medicationId)
      .eq("patient_id", profileResult.data.id)
      .select("id")
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }
    if (!data) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "The medication record could not be found in your MedPass account.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function getMedicationAuditHistory(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  medicationId: string,
  limit = 25
): Promise<AuditServiceResult<PatientAuditHistoryItem[]>> {
  return listPatientAuditHistory(supabase, {
    entityType: "medication",
    entityId: medicationId,
    limit,
    expectedUserId: verifiedUserId,
  });
}
