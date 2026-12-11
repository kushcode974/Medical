import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbError } from "@/lib/db/errors";
import {
  normalizeRecordSource,
  normalizeVerificationStatus,
} from "@/lib/provenance/provenance";
import {
  allergyDeclarationBadgeVariant,
  allergySeverityBadgeVariant,
  allergyStatusBadgeVariant,
  conditionStatusBadgeVariant,
  encounterMedicationChangeBadgeVariant,
  encounterStatusBadgeVariant,
  formatAllergyDeclarationStatus,
  formatAllergyReactionType,
  formatAllergySeverity,
  formatAllergyStatus,
  formatConditionCategory,
  formatConditionStatus,
  formatDateValue,
  formatDocumentCategory,
  formatEncounterMedicationChangeType,
  formatEncounterStatus,
  formatEncounterType,
  formatLabAbnormalFlag,
  formatLabQualitativeValue,
  formatLabTestCategory,
  formatMeasurementCategory,
  formatMeasurementType,
  formatMeasurementValueDisplay,
  formatMedicationCategory,
  formatMedicationRegimenSummary,
  formatMedicationStatus,
  formatRecordSource,
  formatVerificationStatus,
  labAbnormalFlagBadgeVariant,
  medicationStatusBadgeVariant,
  verificationStatusBadgeVariant,
} from "@/lib/utils/format";
import {
  computeTimelineDateRange,
  timelineFilterSchema,
  type TimelineCategoryFilter,
  type TimelineFilterInput,
} from "@/lib/validations/timeline";
import { resolveEncounterMedicationEventStates } from "@/services/encounters.service";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import { getPatientProfileByUserId } from "@/services/patient-profile.service";
import { toSafeAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  AllergyDeclarationStatus,
  AllergySeverity,
  AllergyStatus,
  AuditActorRole,
  AuditEntityType,
  AuditEventType,
  ConditionStatus,
  Database,
  MedicalConditionRow,
  MedicalEncounterMedicationRow,
  MedicalEncounterRow,
  MedicalRecordAuditLogRow,
  MedicationStatus,
  PatientAllergyRow,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
  PatientMedicationRow,
  PatientProfileRow,
  RecordSource,
  VerificationStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export const TIMELINE_DEFAULT_PAGE_SIZE = 25;
export const TIMELINE_FETCH_CAP_PER_MODULE = 250;

export type TimelineEventCategory = Exclude<TimelineCategoryFilter, "all">;

export type TimelineSourceModule =
  | "medical_encounters"
  | "patient_medications"
  | "medical_encounter_medications"
  | "medical_conditions"
  | "patient_allergies"
  | "patient_profiles"
  | "patient_measurements"
  | "patient_laboratory_results"
  | "medical_documents"
  | "medical_record_audit_logs";

export type TimelineDatePrecision =
  | "clinical_event_date"
  | "document_issue_date"
  | "upload_date"
  | "measurement_date"
  | "record_created_date"
  | "record_updated_date";

export type TimelineBadgeVariant =
  | "verified"
  | "info"
  | "caution"
  | "error"
  | "priority"
  | "neutral";

export interface UnifiedTimelineEvent {
  id: string;
  patientId: string;
  category: TimelineEventCategory;
  eventType: string;
  eventTypeLabel: string;
  title: string;
  summary: string | null;
  occurredDate: string | null;
  occurredAt: string | null;
  dateKind: TimelineDatePrecision;
  dateKindLabel: string;
  sourceModule: TimelineSourceModule;
  sourceRecordId: string;
  recordSource: RecordSource;
  sourceLabel: string;
  verificationStatus: VerificationStatus;
  verificationLabel: string;
  relatedEncounterId: string | null;
  relatedDocumentId: string | null;
  navigationHref: string;
  navigationLabel: string;
  isArchived: boolean;
  isEnteredInError: boolean;
  statusBadge?: {
    label: string;
    variant: TimelineBadgeVariant;
  };
  secondaryBadge?: {
    label: string;
    variant: TimelineBadgeVariant;
  };
  sequenceNumber: number | null;
  searchTokens: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface TimelineAuditRecord {
  entity_id: string | null;
  entity_type: AuditEntityType;
  event_type: AuditEventType;
  actor_role: AuditActorRole;
  previous_source: RecordSource | null;
  new_source: RecordSource | null;
  previous_verification_status: VerificationStatus | null;
  new_verification_status: VerificationStatus | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  change_summary: string;
  occurred_at: string;
}

export interface TimelineModuleCoverage {
  encounters: boolean;
  medications: boolean;
  conditions: boolean;
  allergies: boolean;
  profileMeasurements: boolean;
  longitudinalMeasurements: boolean;
  structuredLaboratory: boolean;
  documents: boolean;
  labCategoryDocumentsCount: number;
}

export interface TimelineServiceError {
  code:
    | "authentication_failure"
    | "patient_profile_not_found"
    | "invalid_request"
    | "database_error";
  message: string;
  causeCode?: DbError["code"];
}

export type TimelineServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: TimelineServiceError };

export interface TimelineCategoryCounts {
  all: number;
  encounters: number;
  medications: number;
  conditions: number;
  allergies: number;
  measurements: number;
  laboratory: number;
  documents: number;
}

export interface TimelineRegistryData {
  events: UnifiedTimelineEvent[];
  totalMatchingCount: number;
  totalRecordedCount: number;
  archivedOrErrorCount: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  categoryCounts: TimelineCategoryCounts;
  appliedFilter: TimelineFilterInput;
  moduleCoverage: TimelineModuleCoverage;
}

const SAFE_AUDIT_TIMELINE_COLUMNS =
  "entity_id, entity_type, event_type, actor_role, previous_source, new_source, previous_verification_status, new_verification_status, previous_values, new_values, change_summary, occurred_at";

const SAFE_DOCUMENT_TIMELINE_COLUMNS =
  "id, patient_id, related_condition_id, related_allergy_id, related_medication_id, related_encounter_id, title, category, original_filename, mime_type, file_size, document_date, issuing_organization, issuing_authority, description, source, verification_status, verified_by, verified_at, verification_notes, created_at, updated_at";

function normalizeKeyPart(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function normalizeSearchTokens(parts: (string | null | undefined)[]): string {
  return parts
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .toLowerCase();
}

function normalizeDateString(raw: string | null | undefined): string | null {
  if (!raw || raw.trim().length < 10) {
    return null;
  }
  const isoDate = raw.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return null;
  }
  return isoDate;
}

function normalizeTimestampString(
  raw: string | null | undefined
): string | null {
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00Z`;
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return new Date(parsed).toISOString();
}

function dateKindLabel(kind: TimelineDatePrecision): string {
  switch (kind) {
    case "clinical_event_date":
      return "Clinical Date";
    case "document_issue_date":
      return "Document Date";
    case "upload_date":
      return "Upload Date";
    case "measurement_date":
      return "Measurement Date";
    case "record_created_date":
      return "Recorded Date";
    case "record_updated_date":
      return "Updated Date";
  }
}

/**
 * Deduplicates timeline events cleanly by deterministic identifier without dropping
 * genuinely distinct historical entries (e.g. document issue date vs upload date).
 */
export function deduplicateTimelineEvents(
  events: UnifiedTimelineEvent[]
): UnifiedTimelineEvent[] {
  const seen = new Map<string, UnifiedTimelineEvent>();
  for (const event of events) {
    if (!seen.has(event.id)) {
      seen.set(event.id, event);
    }
  }
  return Array.from(seen.values());
}

/**
 * Sorts unified timeline events strictly descending by occurred timestamp.
 * Missing dates are placed safely after dated events without inventing timestamps,
 * and identical timestamps break ties deterministically via sequenceNumber -> date -> category -> title -> id.
 */
export function sortUnifiedTimelineEvents(
  events: UnifiedTimelineEvent[]
): UnifiedTimelineEvent[] {
  return [...events].sort((a, b) => {
    const aMs = a.occurredAt ? Date.parse(a.occurredAt) : Number.NaN;
    const bMs = b.occurredAt ? Date.parse(b.occurredAt) : Number.NaN;
    const aHasDate = !Number.isNaN(aMs);
    const bHasDate = !Number.isNaN(bMs);

    if (aHasDate && !bHasDate) return -1;
    if (!aHasDate && bHasDate) return 1;

    if (aHasDate && bHasDate && aMs !== bMs) {
      return bMs - aMs;
    }

    const aSeq = a.sequenceNumber ?? -1;
    const bSeq = b.sequenceNumber ?? -1;
    if (aSeq !== bSeq) {
      return bSeq - aSeq;
    }

    const dateCmp = (b.occurredDate ?? "").localeCompare(a.occurredDate ?? "");
    if (dateCmp !== 0) {
      return dateCmp;
    }

    const catCmp = a.category.localeCompare(b.category);
    if (catCmp !== 0) {
      return catCmp;
    }

    const titleCmp = a.title.localeCompare(b.title);
    if (titleCmp !== 0) {
      return titleCmp;
    }

    return a.id.localeCompare(b.id);
  });
}

/**
 * Normalizes stored patient-owned records across all implemented clinical modules
 * into a single non-duplicative chronological event stream preserving original provenance.
 */
export function normalizePatientTimelineEvents(params: {
  profile: PatientProfileRow;
  encounters?: MedicalEncounterRow[];
  encounterMedicationEvents?: MedicalEncounterMedicationRow[];
  conditions?: MedicalConditionRow[];
  allergies?: PatientAllergyRow[];
  medications?: PatientMedicationRow[];
  measurements?: PatientMeasurementRow[];
  laboratoryResults?: PatientLaboratoryResultRow[];
  documents?: MedicalDocumentSummary[];
  auditLogs?: TimelineAuditRecord[];
}): UnifiedTimelineEvent[] {
  const events: UnifiedTimelineEvent[] = [];
  const profile = params.profile;
  const encounters = params.encounters ?? [];
  const encounterMedicationEvents = params.encounterMedicationEvents ?? [];
  const conditions = params.conditions ?? [];
  const allergies = params.allergies ?? [];
  const medications = params.medications ?? [];
  const measurements = params.measurements ?? [];
  const laboratoryResults = params.laboratoryResults ?? [];
  const documents = params.documents ?? [];
  const auditLogs = params.auditLogs ?? [];

  const encounterById = new Map<string, MedicalEncounterRow>();
  for (const enc of encounters) {
    encounterById.set(enc.id, enc);
  }

  const medicationById = new Map<string, PatientMedicationRow>();
  for (const med of medications) {
    medicationById.set(med.id, med);
  }

  const conditionById = new Map<string, MedicalConditionRow>();
  for (const cond of conditions) {
    conditionById.set(cond.id, cond);
  }

  const allergyById = new Map<string, PatientAllergyRow>();
  for (const allergy of allergies) {
    allergyById.set(allergy.id, allergy);
  }

  const documentById = new Map<string, MedicalDocumentSummary>();
  for (const doc of documents) {
    documentById.set(doc.id, doc);
  }

  // Track audit-backed creation records to avoid duplicating undated records
  // that already emitted a 'created' trigger entry.
  const conditionCreatedAuditIds = new Set<string>();
  const conditionCreatedAuditNameDate = new Set<string>();
  const allergyCreatedAuditIds = new Set<string>();
  const allergyCreatedAuditNameDate = new Set<string>();
  const medicationCreatedAuditIds = new Set<string>();
  const medicationCreatedAuditNameDate = new Set<string>();

  // 1. Audit-backed status transitions, updates & undated creations
  auditLogs.forEach((rawAudit, idx) => {
    const safeAudit = toSafeAuditHistoryItem(
      rawAudit as Pick<
        MedicalRecordAuditLogRow,
        | "entity_type"
        | "event_type"
        | "actor_role"
        | "previous_source"
        | "new_source"
        | "previous_verification_status"
        | "new_verification_status"
        | "previous_values"
        | "new_values"
        | "change_summary"
        | "occurred_at"
      >
    );
    const occurredAt = normalizeTimestampString(rawAudit.occurred_at);
    const occurredDate = normalizeDateString(rawAudit.occurred_at);
    const entityId = rawAudit.entity_id ?? "";
    const recSource = normalizeRecordSource(
      rawAudit.new_source ?? "patient_reported"
    );
    const verStatus = normalizeVerificationStatus(
      rawAudit.new_verification_status ?? "unverified"
    );

    if (rawAudit.entity_type === "medical_encounter") {
      if (rawAudit.event_type === "created") {
        // Primary encounter visit entry is normalized from medical_encounters directly.
        return;
      }

      const linkedEncounter = entityId ? encounterById.get(entityId) : undefined;
      const encounterTitle =
        linkedEncounter?.title ??
        (typeof safeAudit.newValues?.title === "string"
          ? safeAudit.newValues.title
          : "Medical Encounter");
      const statusVal =
        typeof safeAudit.newValues?.status === "string"
          ? (safeAudit.newValues.status as MedicalEncounterRow["status"])
          : linkedEncounter?.status;
      const isArchived =
        linkedEncounter?.status === "archived" || statusVal === "archived";
      const isEnteredInError =
        linkedEncounter?.status === "entered_in_error" ||
        statusVal === "entered_in_error";

      const isStatusChange = rawAudit.event_type === "status_changed";
      events.push({
        id: `audit-enc-${rawAudit.event_type}-${entityId || idx}-${rawAudit.occurred_at}`,
        patientId: profile.id,
        category: "encounters",
        eventType: isStatusChange
          ? "encounter_status_changed"
          : "encounter_updated",
        eventTypeLabel: isStatusChange
          ? "Encounter Status Change"
          : "Encounter Updated",
        title: `${encounterTitle} — ${isStatusChange ? "Status Changed" : "Updated"}`,
        summary: safeAudit.changeSummary,
        occurredDate,
        occurredAt,
        dateKind: "record_updated_date",
        dateKindLabel: dateKindLabel("record_updated_date"),
        sourceModule: "medical_record_audit_logs",
        sourceRecordId: entityId || `audit-${idx}`,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: linkedEncounter ? linkedEncounter.id : null,
        relatedDocumentId: null,
        navigationHref: linkedEncounter
          ? `/portal/encounters?encounterId=${encodeURIComponent(linkedEncounter.id)}`
          : "/portal/encounters",
        navigationLabel: linkedEncounter
          ? "Open Visit Record"
          : "View Visit Records",
        isArchived,
        isEnteredInError,
        statusBadge: statusVal
          ? {
              label: formatEncounterStatus(statusVal),
              variant: encounterStatusBadgeVariant(statusVal),
            }
          : undefined,
        sequenceNumber: null,
        searchTokens: normalizeSearchTokens([
          encounterTitle,
          safeAudit.changeSummary,
          linkedEncounter?.facility_name,
          linkedEncounter?.clinician_name,
          linkedEncounter?.clinical_summary,
        ]),
        createdAt: occurredAt,
        updatedAt: occurredAt,
      });
      return;
    }

    if (rawAudit.entity_type === "medical_condition") {
      const linkedCondition = entityId ? conditionById.get(entityId) : undefined;
      const conditionName =
        linkedCondition?.condition_name ??
        (typeof safeAudit.newValues?.condition_name === "string"
          ? safeAudit.newValues.condition_name
          : safeAudit.changeSummary);
      const normName = normalizeKeyPart(conditionName);

      if (rawAudit.event_type === "created") {
        if (entityId) conditionCreatedAuditIds.add(entityId);
        if (normName && occurredDate) {
          conditionCreatedAuditNameDate.add(`${normName}|${occurredDate}`);
        }
        const statusVal =
          typeof safeAudit.newValues?.status === "string"
            ? (safeAudit.newValues.status as ConditionStatus)
            : linkedCondition?.status;
        events.push({
          id: `audit-cond-created-${entityId || idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "conditions",
          eventType: "condition_recorded",
          eventTypeLabel: "Condition Recorded",
          title: conditionName,
          summary: safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_created_date",
          dateKindLabel: dateKindLabel("record_created_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || `audit-cond-${idx}`,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: linkedCondition
            ? `/portal/medical-history?conditionId=${encodeURIComponent(linkedCondition.id)}`
            : "/portal/medical-history",
          navigationLabel: linkedCondition
            ? "View Condition"
            : "Open Health History",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: statusVal
            ? {
                label: formatConditionStatus(statusVal),
                variant: conditionStatusBadgeVariant(statusVal),
              }
            : undefined,
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            conditionName,
            safeAudit.changeSummary,
            linkedCondition?.medical_code,
            linkedCondition?.description,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      } else if (
        rawAudit.event_type === "status_changed" ||
        rawAudit.event_type === "updated"
      ) {
        const isStatus = rawAudit.event_type === "status_changed";
        const statusVal =
          typeof safeAudit.newValues?.status === "string"
            ? (safeAudit.newValues.status as ConditionStatus)
            : linkedCondition?.status;
        const prevStatus =
          typeof safeAudit.previousValues?.status === "string"
            ? formatConditionStatus(
                safeAudit.previousValues.status as ConditionStatus
              )
            : null;
        const nextStatus = statusVal ? formatConditionStatus(statusVal) : null;
        events.push({
          id: `audit-cond-${rawAudit.event_type}-${entityId || idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "conditions",
          eventType: isStatus ? "condition_status_changed" : "condition_updated",
          eventTypeLabel: isStatus
            ? "Condition Status Change"
            : "Condition Updated",
          title: `${conditionName} — ${isStatus ? "Status Changed" : "Details Updated"}`,
          summary:
            isStatus && prevStatus && nextStatus
              ? `Changed from ${prevStatus} to ${nextStatus}.`
              : safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_updated_date",
          dateKindLabel: dateKindLabel("record_updated_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || `audit-cond-${idx}`,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: linkedCondition
            ? `/portal/medical-history?conditionId=${encodeURIComponent(linkedCondition.id)}`
            : "/portal/medical-history",
          navigationLabel: linkedCondition
            ? "View Condition"
            : "Open Health History",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: statusVal
            ? {
                label: formatConditionStatus(statusVal),
                variant: conditionStatusBadgeVariant(statusVal),
              }
            : undefined,
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            conditionName,
            safeAudit.changeSummary,
            linkedCondition?.medical_code,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      }
      return;
    }

    if (rawAudit.entity_type === "allergy") {
      if (
        rawAudit.event_type === "status_changed" &&
        typeof safeAudit.newValues?.allergy_declaration_status === "string"
      ) {
        const nextDecl = safeAudit.newValues
          .allergy_declaration_status as AllergyDeclarationStatus;
        const prevDecl =
          typeof safeAudit.previousValues?.allergy_declaration_status === "string"
            ? formatAllergyDeclarationStatus(
                safeAudit.previousValues
                  .allergy_declaration_status as AllergyDeclarationStatus
              )
            : null;
        events.push({
          id: `audit-allergy-decl-${idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "allergies",
          eventType: "allergy_declaration_changed",
          eventTypeLabel: "Allergy Declaration",
          title: `Allergy Declaration: ${formatAllergyDeclarationStatus(nextDecl)}`,
          summary: prevDecl
            ? `Declaration updated from ${prevDecl} to ${formatAllergyDeclarationStatus(nextDecl)}.`
            : safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_updated_date",
          dateKindLabel: dateKindLabel("record_updated_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || profile.id,
          recordSource: "patient_reported",
          sourceLabel: "Patient Reported",
          verificationStatus: "unverified",
          verificationLabel: "Unverified",
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: "/portal/allergies",
          navigationLabel: "Open Allergies & Reactions",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: {
            label: formatAllergyDeclarationStatus(nextDecl),
            variant: allergyDeclarationBadgeVariant(nextDecl),
          },
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            "allergy declaration",
            formatAllergyDeclarationStatus(nextDecl),
            safeAudit.changeSummary,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
        return;
      }

      const linkedAllergy = entityId ? allergyById.get(entityId) : undefined;
      const allergenName =
        linkedAllergy?.allergen_name ??
        (typeof safeAudit.newValues?.allergen_name === "string"
          ? safeAudit.newValues.allergen_name
          : safeAudit.changeSummary);
      const normName = normalizeKeyPart(allergenName);
      const severityVal =
        typeof safeAudit.newValues?.severity === "string"
          ? (safeAudit.newValues.severity as AllergySeverity)
          : linkedAllergy?.severity;
      const statusVal =
        typeof safeAudit.newValues?.status === "string"
          ? (safeAudit.newValues.status as AllergyStatus)
          : linkedAllergy?.status;

      if (rawAudit.event_type === "created") {
        if (entityId) allergyCreatedAuditIds.add(entityId);
        if (normName && occurredDate) {
          allergyCreatedAuditNameDate.add(`${normName}|${occurredDate}`);
        }
        events.push({
          id: `audit-allergy-created-${entityId || idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "allergies",
          eventType: "allergy_recorded",
          eventTypeLabel: "Allergy Recorded",
          title: `Allergy / Reaction: ${allergenName}`,
          summary:
            [
              linkedAllergy?.reaction_type
                ? formatAllergyReactionType(linkedAllergy.reaction_type)
                : null,
              linkedAllergy?.symptoms,
            ]
              .filter(Boolean)
              .join(" • ") || safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_created_date",
          dateKindLabel: dateKindLabel("record_created_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || `audit-allergy-${idx}`,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: linkedAllergy
            ? `/portal/allergies?allergyId=${encodeURIComponent(linkedAllergy.id)}`
            : "/portal/allergies",
          navigationLabel: linkedAllergy ? "View Allergy" : "Open Allergies & Reactions",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: statusVal
            ? {
                label: formatAllergyStatus(statusVal),
                variant: allergyStatusBadgeVariant(statusVal),
              }
            : undefined,
          secondaryBadge: severityVal
            ? {
                label: formatAllergySeverity(severityVal),
                variant: allergySeverityBadgeVariant(severityVal),
              }
            : undefined,
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            allergenName,
            safeAudit.changeSummary,
            linkedAllergy?.symptoms,
            linkedAllergy?.known_trigger,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      } else if (
        rawAudit.event_type === "status_changed" ||
        rawAudit.event_type === "updated"
      ) {
        const isStatus = rawAudit.event_type === "status_changed";
        const prevStatus =
          typeof safeAudit.previousValues?.status === "string"
            ? formatAllergyStatus(
                safeAudit.previousValues.status as AllergyStatus
              )
            : null;
        const nextStatus = statusVal ? formatAllergyStatus(statusVal) : null;
        events.push({
          id: `audit-allergy-${rawAudit.event_type}-${entityId || idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "allergies",
          eventType: isStatus ? "allergy_status_changed" : "allergy_updated",
          eventTypeLabel: isStatus
            ? "Allergy Status Change"
            : "Allergy Updated",
          title: `${allergenName} — ${isStatus ? "Status Changed" : "Updated"}`,
          summary:
            isStatus && prevStatus && nextStatus
              ? `Changed from ${prevStatus} to ${nextStatus}.`
              : safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_updated_date",
          dateKindLabel: dateKindLabel("record_updated_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || `audit-allergy-${idx}`,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: linkedAllergy
            ? `/portal/allergies?allergyId=${encodeURIComponent(linkedAllergy.id)}`
            : "/portal/allergies",
          navigationLabel: linkedAllergy ? "View Allergy" : "Open Allergies & Reactions",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: statusVal
            ? {
                label: formatAllergyStatus(statusVal),
                variant: allergyStatusBadgeVariant(statusVal),
              }
            : undefined,
          secondaryBadge: severityVal
            ? {
                label: formatAllergySeverity(severityVal),
                variant: allergySeverityBadgeVariant(severityVal),
              }
            : undefined,
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            allergenName,
            safeAudit.changeSummary,
            linkedAllergy?.symptoms,
            linkedAllergy?.known_trigger,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      }
      return;
    }

    if (rawAudit.entity_type === "medication") {
      const linkedMed = entityId ? medicationById.get(entityId) : undefined;
      const medName =
        linkedMed?.medication_name ??
        (typeof safeAudit.newValues?.medication_name === "string"
          ? safeAudit.newValues.medication_name
          : safeAudit.changeSummary);
      const normName = normalizeKeyPart(medName);
      const statusVal =
        typeof safeAudit.newValues?.status === "string"
          ? (safeAudit.newValues.status as MedicationStatus)
          : linkedMed?.status;

      if (rawAudit.event_type === "created") {
        if (entityId) medicationCreatedAuditIds.add(entityId);
        if (normName && occurredDate) {
          medicationCreatedAuditNameDate.add(`${normName}|${occurredDate}`);
        }
        events.push({
          id: `audit-med-created-${entityId || idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "medications",
          eventType: "medication_recorded",
          eventTypeLabel: "Medication Recorded",
          title: `Medication: ${medName}`,
          summary:
            (linkedMed ? formatMedicationRegimenSummary(linkedMed) : null) ??
            safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_created_date",
          dateKindLabel: dateKindLabel("record_created_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || `audit-med-${idx}`,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: linkedMed?.related_document_id ?? null,
          navigationHref: linkedMed
            ? `/portal/medications?medicationId=${encodeURIComponent(linkedMed.id)}`
            : "/portal/medications",
          navigationLabel: linkedMed ? "View Medication" : "Open Medications",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: statusVal
            ? {
                label: formatMedicationStatus(statusVal),
                variant: medicationStatusBadgeVariant(statusVal),
              }
            : undefined,
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            medName,
            linkedMed?.generic_name,
            linkedMed?.brand_name,
            linkedMed?.indication,
            safeAudit.changeSummary,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      } else if (
        rawAudit.event_type === "status_changed" ||
        rawAudit.event_type === "updated"
      ) {
        const isStatus = rawAudit.event_type === "status_changed";
        const prevStatus =
          typeof safeAudit.previousValues?.status === "string"
            ? formatMedicationStatus(
                safeAudit.previousValues.status as MedicationStatus
              )
            : null;
        const nextStatus = statusVal ? formatMedicationStatus(statusVal) : null;
        let specificLabel = isStatus
          ? "Medication Status Change"
          : "Medication Updated";
        if (isStatus && statusVal === "on_hold") {
          specificLabel = "Medication Paused";
        } else if (isStatus && statusVal === "active") {
          specificLabel = "Medication Active / Resumed";
        } else if (isStatus && statusVal === "completed") {
          specificLabel = "Medication Completed";
        } else if (isStatus && statusVal === "discontinued") {
          specificLabel = "Medication Discontinued";
        }

        events.push({
          id: `audit-med-${rawAudit.event_type}-${entityId || idx}-${rawAudit.occurred_at}`,
          patientId: profile.id,
          category: "medications",
          eventType: isStatus
            ? "medication_status_changed"
            : "medication_updated",
          eventTypeLabel: specificLabel,
          title: `${medName} — ${specificLabel}`,
          summary:
            isStatus && prevStatus && nextStatus
              ? `Changed from ${prevStatus} to ${nextStatus}.`
              : safeAudit.changeSummary,
          occurredDate,
          occurredAt,
          dateKind: "record_updated_date",
          dateKindLabel: dateKindLabel("record_updated_date"),
          sourceModule: "medical_record_audit_logs",
          sourceRecordId: entityId || `audit-med-${idx}`,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: linkedMed?.related_document_id ?? null,
          navigationHref: linkedMed
            ? `/portal/medications?medicationId=${encodeURIComponent(linkedMed.id)}`
            : "/portal/medications",
          navigationLabel: linkedMed ? "View Medication" : "Open Medications",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: statusVal
            ? {
                label: formatMedicationStatus(statusVal),
                variant: medicationStatusBadgeVariant(statusVal),
              }
            : undefined,
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            medName,
            linkedMed?.generic_name,
            linkedMed?.brand_name,
            safeAudit.changeSummary,
          ]),
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      }
      return;
    }

    if (
      rawAudit.entity_type === "measurement" &&
      rawAudit.event_type === "updated" &&
      (!entityId || entityId === profile.id)
    ) {
      events.push({
        id: `audit-measurement-${idx}-${rawAudit.occurred_at}`,
        patientId: profile.id,
        category: "measurements",
        eventType: "measurement_updated",
        eventTypeLabel: "Profile Measurements Updated",
        title: "Height / Weight Profile Measurements Updated",
        summary: safeAudit.changeSummary,
        occurredDate,
        occurredAt,
        dateKind: "record_updated_date",
        dateKindLabel: dateKindLabel("record_updated_date"),
        sourceModule: "medical_record_audit_logs",
        sourceRecordId: entityId || profile.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: null,
        relatedDocumentId: null,
        navigationHref: "/portal/profile",
        navigationLabel: "View Profile",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: formatVerificationStatus(verStatus),
          variant: verificationStatusBadgeVariant(verStatus),
        },
        sequenceNumber: null,
        searchTokens: normalizeSearchTokens([
          "height weight measurements",
          safeAudit.changeSummary,
        ]),
        createdAt: occurredAt,
        updatedAt: occurredAt,
      });
      return;
    }

    if (
      rawAudit.entity_type === "medical_document" &&
      rawAudit.event_type === "updated" &&
      typeof safeAudit.newValues?.version_number === "number"
    ) {
      const versionNumber = safeAudit.newValues.version_number;
      const versionFilename =
        typeof safeAudit.newValues?.original_filename === "string"
          ? safeAudit.newValues.original_filename
          : null;
      const linkedDoc = entityId ? documentById.get(entityId) : undefined;
      const docTitle = linkedDoc?.title ?? "Medical Document";

      events.push({
        id: `audit-doc-version-${entityId || idx}-v${versionNumber}-${rawAudit.occurred_at}`,
        patientId: profile.id,
        category: "documents",
        eventType: "document_version_uploaded",
        eventTypeLabel: "Document Version Uploaded",
        title: `${docTitle} — Version v${versionNumber}`,
        summary: [
          versionFilename,
          linkedDoc ? formatDocumentCategory(linkedDoc.category) : null,
          safeAudit.changeSummary,
        ]
          .filter((v): v is string => Boolean(v && v.trim().length > 0))
          .join(" • "),
        occurredDate,
        occurredAt,
        dateKind: "upload_date",
        dateKindLabel: dateKindLabel("upload_date"),
        sourceModule: "medical_record_audit_logs",
        sourceRecordId: entityId || `audit-doc-ver-${idx}`,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: linkedDoc?.related_encounter_id ?? null,
        relatedDocumentId: entityId || null,
        navigationHref: entityId
          ? `/portal/documents?documentId=${encodeURIComponent(entityId)}`
          : "/portal/documents",
        navigationLabel: "Open Document",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: `v${versionNumber}`,
          variant: "verified",
        },
        sequenceNumber: versionNumber,
        searchTokens: normalizeSearchTokens([
          docTitle,
          versionFilename,
          `v${versionNumber}`,
          safeAudit.changeSummary,
        ]),
        createdAt: occurredAt,
        updatedAt: occurredAt,
      });
    }
  });

  // 2. Medical Encounters (Visit records)
  for (const enc of encounters) {
    const recSource = normalizeRecordSource(enc.source);
    const verStatus = normalizeVerificationStatus(enc.verification_status);
    const summaryParts = [
      formatEncounterType(enc.encounter_type),
      enc.facility_name,
      enc.clinician_name ? `Clinician: ${enc.clinician_name}` : null,
      enc.clinical_summary ?? enc.reason_for_visit ?? enc.treatment_summary,
      enc.follow_up_date
        ? `Follow-up: ${formatDateValue(enc.follow_up_date)}`
        : null,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    events.push({
      id: `encounter-visit-${enc.id}`,
      patientId: profile.id,
      category: "encounters",
      eventType: "encounter_visit",
      eventTypeLabel: formatEncounterType(enc.encounter_type),
      title: enc.title,
      summary: summaryParts.join(" • "),
      occurredDate: normalizeDateString(enc.encounter_date),
      occurredAt: normalizeTimestampString(enc.encounter_date),
      dateKind: "clinical_event_date",
      dateKindLabel: dateKindLabel("clinical_event_date"),
      sourceModule: "medical_encounters",
      sourceRecordId: enc.id,
      recordSource: recSource,
      sourceLabel: formatRecordSource(recSource),
      verificationStatus: verStatus,
      verificationLabel: formatVerificationStatus(verStatus),
      relatedEncounterId: enc.id,
      relatedDocumentId: null,
      navigationHref: `/portal/encounters?encounterId=${encodeURIComponent(enc.id)}`,
      navigationLabel: "Open Encounter",
      isArchived: enc.status === "archived",
      isEnteredInError: enc.status === "entered_in_error",
      statusBadge: {
        label: formatEncounterStatus(enc.status),
        variant: encounterStatusBadgeVariant(enc.status),
      },
      sequenceNumber: null,
      searchTokens: normalizeSearchTokens([
        enc.title,
        formatEncounterType(enc.encounter_type),
        enc.facility_name,
        enc.department,
        enc.clinician_name,
        enc.clinician_specialty,
        enc.reason_for_visit,
        enc.chief_complaint,
        enc.symptoms,
        enc.clinical_summary,
        enc.treatment_summary,
        enc.outcome_notes,
        enc.follow_up_instructions,
        enc.patient_notes,
      ]),
      createdAt: enc.created_at,
      updatedAt: enc.updated_at,
    });
  }

  // 3. Medication Start / Recorded / End & Append-Only Encounter Medication Events
  for (const med of medications) {
    const recSource = normalizeRecordSource(med.source);
    const verStatus = normalizeVerificationStatus(med.verification_status);
    const regimen = formatMedicationRegimenSummary(med);
    const detail = [
      regimen,
      med.indication ? `For: ${med.indication}` : null,
      med.instructions,
    ]
      .filter((v): v is string => Boolean(v && v.trim().length > 0))
      .join(" • ");

    if (med.start_date) {
      events.push({
        id: `med-start-${med.id}-${med.start_date}`,
        patientId: profile.id,
        category: "medications",
        eventType: "medication_started",
        eventTypeLabel: "Medication Started",
        title: `Medication Started: ${med.medication_name}`,
        summary: detail || formatMedicationCategory(med.medication_category),
        occurredDate: normalizeDateString(med.start_date),
        occurredAt: normalizeTimestampString(med.start_date),
        dateKind: "clinical_event_date",
        dateKindLabel: dateKindLabel("clinical_event_date"),
        sourceModule: "patient_medications",
        sourceRecordId: med.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: null,
        relatedDocumentId: med.related_document_id,
        navigationHref: `/portal/medications?medicationId=${encodeURIComponent(med.id)}`,
        navigationLabel: "View Medication",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: formatMedicationStatus(med.status),
          variant: medicationStatusBadgeVariant(med.status),
        },
        sequenceNumber: null,
        searchTokens: normalizeSearchTokens([
          med.medication_name,
          med.generic_name,
          med.brand_name,
          med.indication,
          med.instructions,
          med.prescribing_clinician,
          med.prescribing_organization,
        ]),
        createdAt: med.created_at,
        updatedAt: med.updated_at,
      });
    } else {
      const recDate = normalizeDateString(med.created_at);
      const dedupKey = recDate
        ? `${normalizeKeyPart(med.medication_name)}|${recDate}`
        : "";
      if (
        !medicationCreatedAuditIds.has(med.id) &&
        (!dedupKey || !medicationCreatedAuditNameDate.has(dedupKey))
      ) {
        events.push({
          id: `med-recorded-${med.id}`,
          patientId: profile.id,
          category: "medications",
          eventType: "medication_recorded",
          eventTypeLabel: "Medication Recorded",
          title: `Medication: ${med.medication_name}`,
          summary: detail || "Start date was not specified when recorded.",
          occurredDate: recDate,
          occurredAt: normalizeTimestampString(med.created_at),
          dateKind: "record_created_date",
          dateKindLabel: dateKindLabel("record_created_date"),
          sourceModule: "patient_medications",
          sourceRecordId: med.id,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: med.related_document_id,
          navigationHref: `/portal/medications?medicationId=${encodeURIComponent(med.id)}`,
          navigationLabel: "View Medication",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: {
            label: formatMedicationStatus(med.status),
            variant: medicationStatusBadgeVariant(med.status),
          },
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            med.medication_name,
            med.generic_name,
            med.brand_name,
            med.indication,
            med.instructions,
          ]),
          createdAt: med.created_at,
          updatedAt: med.updated_at,
        });
      }
    }

    if (
      med.end_date &&
      (med.status === "completed" || med.status === "discontinued")
    ) {
      events.push({
        id: `med-end-${med.id}-${med.end_date}`,
        patientId: profile.id,
        category: "medications",
        eventType:
          med.status === "completed"
            ? "medication_completed"
            : "medication_discontinued",
        eventTypeLabel:
          med.status === "completed"
            ? "Medication Completed"
            : "Medication Discontinued",
        title: `${med.medication_name} — ${formatMedicationStatus(med.status)}`,
        summary: detail || med.adherence_notes || null,
        occurredDate: normalizeDateString(med.end_date),
        occurredAt: normalizeTimestampString(med.end_date),
        dateKind: "clinical_event_date",
        dateKindLabel: dateKindLabel("clinical_event_date"),
        sourceModule: "patient_medications",
        sourceRecordId: med.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: null,
        relatedDocumentId: med.related_document_id,
        navigationHref: `/portal/medications?medicationId=${encodeURIComponent(med.id)}`,
        navigationLabel: "View Medication",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: formatMedicationStatus(med.status),
          variant: medicationStatusBadgeVariant(med.status),
        },
        sequenceNumber: null,
        searchTokens: normalizeSearchTokens([
          med.medication_name,
          med.generic_name,
          med.brand_name,
          med.indication,
        ]),
        createdAt: med.created_at,
        updatedAt: med.updated_at,
      });
    }
  }

  // Group encounter medication events by encounter_id before annotating chains
  const medEventsByEncounter = new Map<string, MedicalEncounterMedicationRow[]>();
  for (const evt of encounterMedicationEvents) {
    const bucket = medEventsByEncounter.get(evt.encounter_id) ?? [];
    bucket.push(evt);
    medEventsByEncounter.set(evt.encounter_id, bucket);
  }

  for (const [, encEvents] of medEventsByEncounter) {
    const annotatedList = resolveEncounterMedicationEventStates(encEvents);
    for (const annotated of annotatedList) {
      const evt = annotated.event;
      const med = medicationById.get(evt.medication_id);
      const enc = encounterById.get(evt.encounter_id);
      const recSource = normalizeRecordSource(evt.source);
      const verStatus = normalizeVerificationStatus(evt.verification_status);
      const medName = med?.medication_name ?? "Recorded Medication";
      const encTitle = enc?.title ?? "Medical Encounter";
      const actionLabel = formatEncounterMedicationChangeType(evt.change_type);

      const snapshotParts = [
        `Visit Event (Seq #${evt.event_sequence}) • Does not alter active schedule`,
        `Visit: ${encTitle}`,
        evt.dosage_snapshot,
        evt.frequency_snapshot,
        evt.route_snapshot,
        evt.status_snapshot
          ? `Visit Status: ${formatMedicationStatus(evt.status_snapshot)}`
          : null,
        evt.change_notes,
      ].filter((v): v is string => Boolean(v && v.trim().length > 0));

      const isErr =
        evt.change_type === "entered_in_error" ||
        annotated.isRetracted ||
        enc?.status === "entered_in_error";
      const isEncArchived = enc?.status === "archived";

      events.push({
        id: `enc-med-evt-${evt.id}`,
        patientId: profile.id,
        category: "medications",
        eventType: `encounter_medication_${evt.change_type}`,
        eventTypeLabel: `Visit: ${actionLabel}`,
        title: `${medName} — ${actionLabel}`,
        summary: snapshotParts.join(" • "),
        occurredDate: normalizeDateString(evt.event_at),
        occurredAt: normalizeTimestampString(evt.event_at),
        dateKind: "clinical_event_date",
        dateKindLabel: dateKindLabel("clinical_event_date"),
        sourceModule: "medical_encounter_medications",
        sourceRecordId: evt.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: evt.encounter_id,
        relatedDocumentId: null,
        navigationHref: `/portal/encounters?encounterId=${encodeURIComponent(evt.encounter_id)}`,
        navigationLabel: "View Visit Event",
        isArchived: Boolean(isEncArchived),
        isEnteredInError: Boolean(isErr),
        statusBadge: {
          label: actionLabel,
          variant: encounterMedicationChangeBadgeVariant(evt.change_type),
        },
        secondaryBadge: annotated.isSuperseded
          ? { label: "Superseded", variant: "neutral" }
          : annotated.isRetracted && evt.change_type !== "entered_in_error"
            ? { label: "Retracted", variant: "error" }
            : undefined,
        sequenceNumber: evt.event_sequence,
        searchTokens: normalizeSearchTokens([
          medName,
          med?.generic_name,
          encTitle,
          actionLabel,
          evt.dosage_snapshot,
          evt.frequency_snapshot,
          evt.change_notes,
        ]),
        createdAt: evt.created_at,
        updatedAt: null,
      });
    }
  }

  // 4. Medical Conditions (Diagnosis dates + non-duplicated fallback creation dates)
  for (const cond of conditions) {
    const recSource = normalizeRecordSource(cond.source);
    const verStatus = normalizeVerificationStatus(cond.verification_status);
    const summaryParts = [
      formatConditionCategory(cond.category),
      cond.medical_code ? `Code: ${cond.medical_code}` : null,
      cond.healthcare_organization ?? cond.diagnosing_clinician,
      cond.description ?? cond.symptoms ?? cond.treatment_notes,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    if (cond.diagnosis_date) {
      events.push({
        id: `cond-diag-${cond.id}-${cond.diagnosis_date}`,
        patientId: profile.id,
        category: "conditions",
        eventType: "condition_diagnosis",
        eventTypeLabel: "Condition Diagnosis",
        title: cond.condition_name,
        summary: summaryParts.join(" • "),
        occurredDate: normalizeDateString(cond.diagnosis_date),
        occurredAt: normalizeTimestampString(cond.diagnosis_date),
        dateKind: "clinical_event_date",
        dateKindLabel: dateKindLabel("clinical_event_date"),
        sourceModule: "medical_conditions",
        sourceRecordId: cond.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: null,
        relatedDocumentId: null,
        navigationHref: `/portal/medical-history?conditionId=${encodeURIComponent(cond.id)}`,
        navigationLabel: "View Condition",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: formatConditionStatus(cond.status),
          variant: conditionStatusBadgeVariant(cond.status),
        },
        sequenceNumber: null,
        searchTokens: normalizeSearchTokens([
          cond.condition_name,
          cond.medical_code,
          cond.description,
          cond.symptoms,
          cond.diagnosing_clinician,
          cond.healthcare_organization,
          cond.treatment_notes,
        ]),
        createdAt: cond.created_at,
        updatedAt: cond.updated_at,
      });
    } else {
      const recDate = normalizeDateString(cond.created_at);
      const dedupKey = recDate
        ? `${normalizeKeyPart(cond.condition_name)}|${recDate}`
        : "";
      if (
        !conditionCreatedAuditIds.has(cond.id) &&
        (!dedupKey || !conditionCreatedAuditNameDate.has(dedupKey))
      ) {
        events.push({
          id: `cond-recorded-${cond.id}`,
          patientId: profile.id,
          category: "conditions",
          eventType: "condition_recorded",
          eventTypeLabel: "Condition Recorded",
          title: cond.condition_name,
          summary:
            summaryParts.join(" • ") ||
            "Diagnosis date was not specified when recorded.",
          occurredDate: recDate,
          occurredAt: normalizeTimestampString(cond.created_at),
          dateKind: "record_created_date",
          dateKindLabel: dateKindLabel("record_created_date"),
          sourceModule: "medical_conditions",
          sourceRecordId: cond.id,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: `/portal/medical-history?conditionId=${encodeURIComponent(cond.id)}`,
          navigationLabel: "View Condition",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: {
            label: formatConditionStatus(cond.status),
            variant: conditionStatusBadgeVariant(cond.status),
          },
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            cond.condition_name,
            cond.medical_code,
            cond.description,
            cond.symptoms,
          ]),
          createdAt: cond.created_at,
          updatedAt: cond.updated_at,
        });
      }
    }
  }

  // 5. Allergies & Adverse Reactions
  for (const allergy of allergies) {
    const recSource = normalizeRecordSource(allergy.source);
    const verStatus = normalizeVerificationStatus(allergy.verification_status);
    const detail = [
      formatAllergyReactionType(allergy.reaction_type),
      allergy.symptoms ? `Symptoms: ${allergy.symptoms}` : null,
      allergy.known_trigger ? `Trigger: ${allergy.known_trigger}` : null,
      allergy.notes,
    ]
      .filter((v): v is string => Boolean(v && v.trim().length > 0))
      .join(" • ");

    if (allergy.first_reaction_date) {
      events.push({
        id: `allergy-first-reaction-${allergy.id}-${allergy.first_reaction_date}`,
        patientId: profile.id,
        category: "allergies",
        eventType: "allergy_first_reaction",
        eventTypeLabel: "First Known Reaction",
        title: `Allergy / Reaction: ${allergy.allergen_name}`,
        summary: detail,
        occurredDate: normalizeDateString(allergy.first_reaction_date),
        occurredAt: normalizeTimestampString(allergy.first_reaction_date),
        dateKind: "clinical_event_date",
        dateKindLabel: dateKindLabel("clinical_event_date"),
        sourceModule: "patient_allergies",
        sourceRecordId: allergy.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: null,
        relatedDocumentId: null,
        navigationHref: `/portal/allergies?allergyId=${encodeURIComponent(allergy.id)}`,
        navigationLabel: "View Allergy",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: formatAllergyStatus(allergy.status),
          variant: allergyStatusBadgeVariant(allergy.status),
        },
        secondaryBadge: {
          label: formatAllergySeverity(allergy.severity),
          variant: allergySeverityBadgeVariant(allergy.severity),
        },
        sequenceNumber: null,
        searchTokens: normalizeSearchTokens([
          allergy.allergen_name,
          allergy.symptoms,
          allergy.known_trigger,
          allergy.notes,
        ]),
        createdAt: allergy.created_at,
        updatedAt: allergy.updated_at,
      });
    } else {
      const recDate = normalizeDateString(allergy.created_at);
      const dedupKey = recDate
        ? `${normalizeKeyPart(allergy.allergen_name)}|${recDate}`
        : "";
      if (
        !allergyCreatedAuditIds.has(allergy.id) &&
        (!dedupKey || !allergyCreatedAuditNameDate.has(dedupKey))
      ) {
        events.push({
          id: `allergy-recorded-${allergy.id}`,
          patientId: profile.id,
          category: "allergies",
          eventType: "allergy_recorded",
          eventTypeLabel: "Allergy Recorded",
          title: `Allergy / Reaction: ${allergy.allergen_name}`,
          summary: detail || null,
          occurredDate: recDate,
          occurredAt: normalizeTimestampString(allergy.created_at),
          dateKind: "record_created_date",
          dateKindLabel: dateKindLabel("record_created_date"),
          sourceModule: "patient_allergies",
          sourceRecordId: allergy.id,
          recordSource: recSource,
          sourceLabel: formatRecordSource(recSource),
          verificationStatus: verStatus,
          verificationLabel: formatVerificationStatus(verStatus),
          relatedEncounterId: null,
          relatedDocumentId: null,
          navigationHref: `/portal/allergies?allergyId=${encodeURIComponent(allergy.id)}`,
          navigationLabel: "View Allergy",
          isArchived: false,
          isEnteredInError: false,
          statusBadge: {
            label: formatAllergyStatus(allergy.status),
            variant: allergyStatusBadgeVariant(allergy.status),
          },
          secondaryBadge: {
            label: formatAllergySeverity(allergy.severity),
            variant: allergySeverityBadgeVariant(allergy.severity),
          },
          sequenceNumber: null,
          searchTokens: normalizeSearchTokens([
            allergy.allergen_name,
            allergy.symptoms,
            allergy.known_trigger,
            allergy.notes,
          ]),
          createdAt: allergy.created_at,
          updatedAt: allergy.updated_at,
        });
      }
    }
  }

  // 6. Profile Body Measurements (only when measurement date & values exist)
  if (
    profile.measurements_recorded_at &&
    (profile.height_cm !== null || profile.weight_kg !== null)
  ) {
    const measSource = normalizeRecordSource(
      profile.measurements_source ?? "patient_reported"
    );
    const measVerification = normalizeVerificationStatus(
      profile.measurements_verification_status ?? "unverified"
    );
    const parts = [
      profile.height_cm !== null ? `Height: ${profile.height_cm} cm` : null,
      profile.weight_kg !== null ? `Weight: ${profile.weight_kg} kg` : null,
    ].filter((v): v is string => Boolean(v));

    events.push({
      id: `profile-measurements-${profile.measurements_recorded_at}`,
      patientId: profile.id,
      category: "measurements",
      eventType: "profile_measurement",
      eventTypeLabel: "Profile Measurements",
      title: "Height & Weight Profile Measurements",
      summary: parts.join(" • "),
      occurredDate: normalizeDateString(profile.measurements_recorded_at),
      occurredAt: normalizeTimestampString(profile.measurements_recorded_at),
      dateKind: "measurement_date",
      dateKindLabel: dateKindLabel("measurement_date"),
      sourceModule: "patient_profiles",
      sourceRecordId: profile.id,
      recordSource: measSource,
      sourceLabel: formatRecordSource(measSource),
      verificationStatus: measVerification,
      verificationLabel: formatVerificationStatus(measVerification),
      relatedEncounterId: null,
      relatedDocumentId: null,
      navigationHref: "/portal/profile",
      navigationLabel: "View Profile",
      isArchived: false,
      isEnteredInError: false,
      statusBadge: {
        label: formatVerificationStatus(measVerification),
        variant: verificationStatusBadgeVariant(measVerification),
      },
      sequenceNumber: null,
      searchTokens: normalizeSearchTokens([
        "height weight measurement profile",
        parts.join(" "),
      ]),
      createdAt: profile.created_at,
      updatedAt: profile.updated_at,
    });
  }

  // 6B. Longitudinal Medical Measurements
  for (const meas of measurements) {
    const recSource = normalizeRecordSource(meas.source);
    const verStatus = normalizeVerificationStatus(meas.verification_status);
    const label =
      meas.measurement_label || formatMeasurementType(meas.measurement_type);
    const linkedEncounter = meas.related_encounter_id
      ? encounterById.get(meas.related_encounter_id)
      : undefined;
    const valueText = formatMeasurementValueDisplay(meas);
    const summaryParts = [
      valueText,
      meas.reference_range_text ? `Ref: ${meas.reference_range_text}` : null,
      linkedEncounter ? `Encounter: ${linkedEncounter.title}` : null,
      meas.notes,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    events.push({
      id: `measurement-${meas.id}`,
      patientId: profile.id,
      category: "measurements",
      eventType: "longitudinal_measurement",
      eventTypeLabel: formatMeasurementCategory(meas.measurement_category),
      title: `${label}: ${valueText}`,
      summary: summaryParts.join(" • "),
      occurredDate: normalizeDateString(meas.measured_at),
      occurredAt: normalizeTimestampString(meas.measured_at),
      dateKind: "measurement_date",
      dateKindLabel: dateKindLabel("measurement_date"),
      sourceModule: "patient_measurements",
      sourceRecordId: meas.id,
      recordSource: recSource,
      sourceLabel: formatRecordSource(recSource),
      verificationStatus: verStatus,
      verificationLabel: formatVerificationStatus(verStatus),
      relatedEncounterId: meas.related_encounter_id,
      relatedDocumentId: meas.related_document_id,
      navigationHref: `/portal/measurements?measurementId=${encodeURIComponent(
        meas.id
      )}`,
      navigationLabel: "View Measurement",
      isArchived: false,
      isEnteredInError: false,
      statusBadge: {
        label: formatVerificationStatus(verStatus),
        variant: verificationStatusBadgeVariant(verStatus),
      },
      sequenceNumber: null,
      searchTokens: normalizeSearchTokens([
        label,
        valueText,
        meas.unit,
        meas.notes,
        linkedEncounter?.title,
      ]),
      createdAt: meas.created_at,
      updatedAt: meas.updated_at,
    });
  }

  // 6C. Structured Laboratory Results
  for (const lab of laboratoryResults) {
    const recSource = normalizeRecordSource(lab.source);
    const verStatus = normalizeVerificationStatus(lab.verification_status);
    const linkedEncounter = lab.related_encounter_id
      ? encounterById.get(lab.related_encounter_id)
      : undefined;
    const valueText =
      lab.result_type === "numeric" && lab.numeric_value !== null
        ? `${lab.numeric_value}${lab.unit ? ` ${lab.unit}` : ""}`
        : lab.result_type === "qualitative" && lab.qualitative_value
          ? formatLabQualitativeValue(lab.qualitative_value)
          : lab.result_text ?? "Recorded result";

    const summaryParts = [
      valueText,
      lab.reference_range_text ? `Ref: ${lab.reference_range_text}` : null,
      lab.performing_laboratory,
      linkedEncounter ? `Encounter: ${linkedEncounter.title}` : null,
      lab.clinical_notes,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    events.push({
      id: `lab-result-${lab.id}`,
      patientId: profile.id,
      category: "laboratory",
      eventType: "laboratory_result",
      eventTypeLabel: formatLabTestCategory(lab.test_category),
      title: `${lab.test_name}: ${valueText}`,
      summary: summaryParts.join(" • "),
      occurredDate: normalizeDateString(lab.test_date),
      occurredAt: normalizeTimestampString(lab.test_date),
      dateKind: "clinical_event_date",
      dateKindLabel: dateKindLabel("clinical_event_date"),
      sourceModule: "patient_laboratory_results",
      sourceRecordId: lab.id,
      recordSource: recSource,
      sourceLabel: formatRecordSource(recSource),
      verificationStatus: verStatus,
      verificationLabel: formatVerificationStatus(verStatus),
      relatedEncounterId: lab.related_encounter_id,
      relatedDocumentId: lab.related_document_id,
      navigationHref: `/portal/laboratory?labResultId=${encodeURIComponent(
        lab.id
      )}`,
      navigationLabel: "View Lab Result",
      isArchived: false,
      isEnteredInError: false,
      statusBadge:
        lab.abnormal_flag !== "not_specified"
          ? {
              label: formatLabAbnormalFlag(lab.abnormal_flag),
              variant: labAbnormalFlagBadgeVariant(lab.abnormal_flag),
            }
          : {
              label: formatVerificationStatus(verStatus),
              variant: verificationStatusBadgeVariant(verStatus),
            },
      sequenceNumber: null,
      searchTokens: normalizeSearchTokens([
        lab.test_name,
        lab.specimen_type,
        valueText,
        lab.performing_laboratory,
        lab.ordering_clinician,
        lab.clinical_notes,
        linkedEncounter?.title,
      ]),
      createdAt: lab.created_at,
      updatedAt: lab.updated_at,
    });
  }

  // 7. Medical Documents (strictly separating document_date from upload created_at; never exposing storage_path)
  for (const doc of documents) {
    const recSource = normalizeRecordSource(doc.source ?? "patient_reported");
    const verStatus = normalizeVerificationStatus(
      doc.verification_status ?? "unverified"
    );
    const categoryLabel = formatDocumentCategory(doc.category);
    const linkedEncounter = doc.related_encounter_id
      ? encounterById.get(doc.related_encounter_id)
      : undefined;
    const baseSummaryParts = [
      categoryLabel,
      doc.issuing_organization,
      linkedEncounter ? `Encounter: ${linkedEncounter.title}` : null,
      doc.description,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    const searchFields = normalizeSearchTokens([
      doc.title,
      categoryLabel,
      doc.original_filename,
      doc.issuing_organization,
      doc.issuing_authority,
      doc.description,
      linkedEncounter?.title,
    ]);

    if (doc.document_date) {
      events.push({
        id: `doc-date-${doc.id}-${doc.document_date}`,
        patientId: profile.id,
        category: "documents",
        eventType: "document_date",
        eventTypeLabel: `${categoryLabel} Document`,
        title: doc.title,
        summary: baseSummaryParts.join(" • "),
        occurredDate: normalizeDateString(doc.document_date),
        occurredAt: normalizeTimestampString(doc.document_date),
        dateKind: "document_issue_date",
        dateKindLabel: dateKindLabel("document_issue_date"),
        sourceModule: "medical_documents",
        sourceRecordId: doc.id,
        recordSource: recSource,
        sourceLabel: formatRecordSource(recSource),
        verificationStatus: verStatus,
        verificationLabel: formatVerificationStatus(verStatus),
        relatedEncounterId: doc.related_encounter_id,
        relatedDocumentId: doc.id,
        navigationHref: `/portal/documents?documentId=${encodeURIComponent(doc.id)}`,
        navigationLabel: "Open Document",
        isArchived: false,
        isEnteredInError: false,
        statusBadge: {
          label: categoryLabel,
          variant: "info",
        },
        sequenceNumber: null,
        searchTokens: searchFields,
        createdAt: doc.created_at,
        updatedAt: doc.updated_at,
      });
    }

    events.push({
      id: `doc-upload-${doc.id}`,
      patientId: profile.id,
      category: "documents",
      eventType: "document_uploaded",
      eventTypeLabel: "Document Uploaded",
      title: `Uploaded: ${doc.title}`,
      summary: `${categoryLabel} • ${doc.original_filename}${
        linkedEncounter ? ` • Encounter: ${linkedEncounter.title}` : ""
      }`,
      occurredDate: normalizeDateString(doc.created_at),
      occurredAt: normalizeTimestampString(doc.created_at),
      dateKind: "upload_date",
      dateKindLabel: dateKindLabel("upload_date"),
      sourceModule: "medical_documents",
      sourceRecordId: doc.id,
      recordSource: recSource,
      sourceLabel: formatRecordSource(recSource),
      verificationStatus: verStatus,
      verificationLabel: formatVerificationStatus(verStatus),
      relatedEncounterId: doc.related_encounter_id,
      relatedDocumentId: doc.id,
      navigationHref: `/portal/documents?documentId=${encodeURIComponent(doc.id)}`,
      navigationLabel: "Open Document",
      isArchived: false,
      isEnteredInError: false,
      statusBadge: {
        label: categoryLabel,
        variant: "info",
      },
      sequenceNumber: null,
      searchTokens: searchFields,
      createdAt: doc.created_at,
      updatedAt: doc.updated_at,
    });
  }

  return sortUnifiedTimelineEvents(deduplicateTimelineEvents(events));
}

export function computeTimelineCategoryCounts(
  events: UnifiedTimelineEvent[]
): TimelineCategoryCounts {
  const counts: TimelineCategoryCounts = {
    all: events.length,
    encounters: 0,
    medications: 0,
    conditions: 0,
    allergies: 0,
    measurements: 0,
    laboratory: 0,
    documents: 0,
  };

  for (const evt of events) {
    counts[evt.category] += 1;
  }

  return counts;
}

/**
 * Filters sorted timeline events by archive visibility, date range, category, and keyword search.
 */
export function filterUnifiedTimelineEvents(
  events: UnifiedTimelineEvent[],
  rawFilter?: Partial<TimelineFilterInput>,
  referenceDate: Date = new Date()
): {
  matchingEvents: UnifiedTimelineEvent[];
  categoryScopedBaseCount: TimelineCategoryCounts;
  archivedOrErrorCount: number;
  appliedFilter: TimelineFilterInput;
} {
  const parsed = timelineFilterSchema.safeParse(rawFilter ?? {});
  const filter: TimelineFilterInput = parsed.success
    ? parsed.data
    : {
        category: "all",
        datePreset: "all",
        startDate: undefined,
        endDate: undefined,
        query: "",
        includeArchived: false,
        page: 1,
        pageSize: TIMELINE_DEFAULT_PAGE_SIZE,
      };

  const archivedOrErrorCount = events.filter(
    (evt) => evt.isArchived || evt.isEnteredInError
  ).length;

  const { fromDate, toDate } = computeTimelineDateRange(
    filter.datePreset,
    filter.startDate,
    filter.endDate,
    referenceDate
  );

  const normalizedQuery = filter.query.trim().toLowerCase();

  // Apply archive visibility, date range, and search before counting categories
  // so category pill counts always reflect active date/search context cleanly.
  const baseMatched = events.filter((evt) => {
    if (!filter.includeArchived && (evt.isArchived || evt.isEnteredInError)) {
      return false;
    }

    if (fromDate || toDate) {
      if (!evt.occurredDate) {
        return false;
      }
      if (fromDate && evt.occurredDate < fromDate) {
        return false;
      }
      if (toDate && evt.occurredDate > toDate) {
        return false;
      }
    }

    if (normalizedQuery.length > 0) {
      const haystacks = [
        evt.title.toLowerCase(),
        evt.summary?.toLowerCase() ?? "",
        evt.eventTypeLabel.toLowerCase(),
        evt.sourceLabel.toLowerCase(),
        evt.searchTokens,
      ];
      if (!haystacks.some((h) => h.includes(normalizedQuery))) {
        return false;
      }
    }

    return true;
  });

  const categoryScopedBaseCount = computeTimelineCategoryCounts(baseMatched);

  const matchingEvents =
    filter.category === "all"
      ? baseMatched
      : baseMatched.filter((evt) => evt.category === filter.category);

  return {
    matchingEvents,
    categoryScopedBaseCount,
    archivedOrErrorCount,
    appliedFilter: filter,
  };
}

/**
 * Fetches verified, patient-scoped data across all implemented MedPass modules
 * and returns a normalized, paginated Unified Medical Timeline.
 */
export async function getPatientTimelineData(
  supabase: TypedSupabaseClient,
  rawFilter?: Partial<TimelineFilterInput>,
  options?: {
    expectedUserId?: string;
    referenceDate?: Date;
  }
): Promise<TimelineServiceResult<TimelineRegistryData>> {
  const parsed = timelineFilterSchema.safeParse(rawFilter ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message:
          parsed.error.issues[0]?.message ??
          "Invalid timeline filter parameters.",
      },
    };
  }
  const filter = parsed.data;

  let verifiedUserId = "";
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !user.email_confirmed_at) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "You must be signed in with a verified account to view your medical timeline.",
        },
      };
    }

    if (options?.expectedUserId && user.id !== options.expectedUserId) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "Authenticated session does not match the active patient account.",
        },
      };
    }

    verifiedUserId = user.id;
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "authentication_failure",
        message: "Unable to verify your authenticated session right now.",
        causeCode: mapped.code,
      },
    };
  }

  const profileResult = await getPatientProfileByUserId(supabase, verifiedUserId);
  if (!profileResult.ok) {
    if (profileResult.error.code === "missing_record") {
      return {
        ok: false,
        error: {
          code: "patient_profile_not_found",
          message:
            "Patient profile has not been initialized yet. Complete onboarding to build your medical timeline.",
          causeCode: profileResult.error.code,
        },
      };
    }
    return {
      ok: false,
      error: {
        code: "database_error",
        message: profileResult.error.message,
        causeCode: profileResult.error.code,
      },
    };
  }

  const profile = profileResult.data;

  try {
    const [
      encountersRes,
      encounterMedEventsRes,
      conditionsRes,
      allergiesRes,
      medicationsRes,
      documentsRes,
      auditLogsRes,
    ] = await Promise.all([
      supabase
        .from("medical_encounters")
        .select("*")
        .eq("patient_id", profile.id)
        .order("encounter_date", { ascending: false })
        .limit(TIMELINE_FETCH_CAP_PER_MODULE),
      supabase
        .from("medical_encounter_medications")
        .select("*")
        .eq("patient_id", profile.id)
        .order("event_at", { ascending: false })
        .order("event_sequence", { ascending: false })
        .limit(TIMELINE_FETCH_CAP_PER_MODULE),
      supabase
        .from("medical_conditions")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false })
        .limit(TIMELINE_FETCH_CAP_PER_MODULE),
      supabase
        .from("patient_allergies")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false })
        .limit(TIMELINE_FETCH_CAP_PER_MODULE),
      supabase
        .from("patient_medications")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false })
        .limit(TIMELINE_FETCH_CAP_PER_MODULE),
      supabase
        .from("medical_documents")
        .select(SAFE_DOCUMENT_TIMELINE_COLUMNS)
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(TIMELINE_FETCH_CAP_PER_MODULE),
      supabase
        .from("medical_record_audit_logs")
        .select(SAFE_AUDIT_TIMELINE_COLUMNS)
        .eq("patient_id", profile.id)
        .order("occurred_at", { ascending: false })
        .limit(100),
    ]);

    const [measurementsResult, laboratoryResult] = await Promise.all([
      (async (): Promise<{
        rows: PatientMeasurementRow[];
        available: boolean;
      }> => {
        try {
          const res = await supabase
            .from("patient_measurements")
            .select("*")
            .eq("patient_id", profile.id)
            .order("measured_at", { ascending: false })
            .limit(TIMELINE_FETCH_CAP_PER_MODULE);
          return res.error
            ? { rows: [], available: false }
            : { rows: res.data ?? [], available: true };
        } catch {
          return { rows: [], available: false };
        }
      })(),
      (async (): Promise<{
        rows: PatientLaboratoryResultRow[];
        available: boolean;
      }> => {
        try {
          const res = await supabase
            .from("patient_laboratory_results")
            .select("*")
            .eq("patient_id", profile.id)
            .order("test_date", { ascending: false })
            .limit(TIMELINE_FETCH_CAP_PER_MODULE);
          return res.error
            ? { rows: [], available: false }
            : { rows: res.data ?? [], available: true };
        } catch {
          return { rows: [], available: false };
        }
      })(),
    ]);

    const firstError =
      encountersRes.error ??
      encounterMedEventsRes.error ??
      conditionsRes.error ??
      allergiesRes.error ??
      medicationsRes.error ??
      documentsRes.error ??
      auditLogsRes.error;

    if (firstError) {
      const mapped = mapDatabaseError(firstError);
      return {
        ok: false,
        error: {
          code: "database_error",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    const documents = (documentsRes.data ?? []) as MedicalDocumentSummary[];
    const labCategoryDocumentsCount = documents.filter(
      (doc) => doc.category === "laboratory_reports"
    ).length;

    const allEvents = normalizePatientTimelineEvents({
      profile,
      encounters: encountersRes.data ?? [],
      encounterMedicationEvents: encounterMedEventsRes.data ?? [],
      conditions: conditionsRes.data ?? [],
      allergies: allergiesRes.data ?? [],
      medications: medicationsRes.data ?? [],
      measurements: measurementsResult.rows,
      laboratoryResults: laboratoryResult.rows,
      documents,
      auditLogs: (auditLogsRes.data ?? []) as TimelineAuditRecord[],
    });

    const {
      matchingEvents,
      categoryScopedBaseCount,
      archivedOrErrorCount,
      appliedFilter,
    } = filterUnifiedTimelineEvents(allEvents, filter, options?.referenceDate);

    const endIdx = appliedFilter.page * appliedFilter.pageSize;
    const paginatedEvents = matchingEvents.slice(0, endIdx);

    return {
      ok: true,
      data: {
        events: paginatedEvents,
        totalMatchingCount: matchingEvents.length,
        totalRecordedCount: allEvents.length,
        archivedOrErrorCount,
        page: appliedFilter.page,
        pageSize: appliedFilter.pageSize,
        hasMore: paginatedEvents.length < matchingEvents.length,
        categoryCounts: categoryScopedBaseCount,
        appliedFilter,
        moduleCoverage: {
          encounters: true,
          medications: true,
          conditions: true,
          allergies: true,
          profileMeasurements: true,
          longitudinalMeasurements: measurementsResult.available,
          structuredLaboratory: laboratoryResult.available,
          documents: true,
          labCategoryDocumentsCount,
        },
      },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "database_error",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}
