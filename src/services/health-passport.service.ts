import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbError } from "@/lib/db/errors";
import {
  normalizeRecordSource,
  normalizeVerificationStatus,
} from "@/lib/provenance/provenance";
import {
  formatAllergyDeclarationStatus,
  formatAllergyStatus,
  formatConditionStatus,
  formatDateValue,
  formatDocumentCategory,
  formatEncounterType,
  formatMedicationStatus,
  formatRecordSource,
  isActiveEncounterStatus,
  isCurrentMedicationStatus,
} from "@/lib/utils/format";
import {
  evaluateAllergyDeclarationConflict,
  type AllergyDeclarationConflict,
} from "@/services/allergies.service";
import {
  listMedicalDocuments,
  type MedicalDocumentSummary,
} from "@/services/medical-documents.service";
import { getPatientProfileByUserId } from "@/services/patient-profile.service";
import {
  listPatientAuditHistory,
  type PatientAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type {
  AllergyDeclarationStatus,
  AllergySeverity,
  AllergyStatus,
  ConditionStatus,
  Database,
  DocumentCategory,
  EmergencyContactRow,
  FamilyMedicalHistoryRow,
  MedicalConditionRow,
  MedicalEncounterRow,
  MedicationStatus,
  PatientAllergyRow,
  PatientMedicationRow,
  PatientProfileRow,
  RecordSource,
  VerificationStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export const HEALTH_PASSPORT_TIMELINE_PAGE_SIZE = 50;

export type HealthPassportErrorCode =
  | "authentication_failure"
  | "patient_profile_not_found"
  | "invalid_request"
  | "database_error";

export interface HealthPassportError {
  code: HealthPassportErrorCode;
  message: string;
  causeCode?: DbError["code"];
}

export type HealthPassportResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: HealthPassportError };

export interface RequiredProfileCheckItem {
  key: string;
  label: string;
  completed: boolean;
  editHref: string;
}

export interface ProfileCompletenessSummary {
  completedRequiredCount: number;
  totalRequiredCount: number;
  percentage: number;
  onboardingCompleted: boolean;
  items: RequiredProfileCheckItem[];
  missingItems: RequiredProfileCheckItem[];
}

export interface DocumentCategoryCount {
  category: DocumentCategory;
  label: string;
  count: number;
}

export type TimelineEntryKind =
  | "condition_diagnosis"
  | "condition_recorded"
  | "condition_updated"
  | "condition_status_changed"
  | "allergy_recorded"
  | "allergy_updated"
  | "allergy_status_changed"
  | "allergy_declaration_changed"
  | "medication_started"
  | "medication_recorded"
  | "medication_updated"
  | "medication_status_changed"
  | "encounter_visit"
  | "document_date"
  | "document_uploaded"
  | "measurements_recorded";

export type TimelineDateKind =
  | "clinical_event_date"
  | "document_issue_date"
  | "upload_date"
  | "record_created_date"
  | "record_updated_date"
  | "measurement_date";

export interface HealthPassportTimelineEntry {
  id: string;
  kind: TimelineEntryKind;
  title: string;
  detail: string | null;
  sortDate: string;
  sortTimestamp: string;
  dateLabel: string;
  dateKind: TimelineDateKind;
  sourceLabel: string;
  conditionStatus?: ConditionStatus;
  allergyStatus?: AllergyStatus;
  allergySeverity?: AllergySeverity;
  allergyDeclarationStatus?: AllergyDeclarationStatus;
  medicationStatus?: MedicationStatus;
  verificationStatus?: VerificationStatus;
  recordSource?: RecordSource;
}

export type PassportTimelineDocument = Pick<
  MedicalDocumentSummary,
  | "title"
  | "category"
  | "original_filename"
  | "document_date"
  | "issuing_organization"
  | "created_at"
> & {
  source?: RecordSource;
  verification_status?: VerificationStatus;
};

export interface HealthPassportTimelinePagination {
  loadedDocumentCount: number;
  totalDocumentCount: number;
  pageSize: number;
  hasMore: boolean;
  nextPage: number | null;
}

export interface HealthPassportTimelinePageResult {
  entries: HealthPassportTimelineEntry[];
  page: number;
  loadedInBatch: number;
  loadedThroughCount: number;
  totalDocumentCount: number;
  hasMore: boolean;
  nextPage: number | null;
}

export interface HealthPassportData {
  profile: PatientProfileRow;
  accountEmail: string;
  ageYears: number | null;
  completeness: ProfileCompletenessSummary;
  conditions: MedicalConditionRow[];
  allergies: PatientAllergyRow[];
  medications: PatientMedicationRow[];
  allergyDeclarationConflict: AllergyDeclarationConflict;
  familyHistory: FamilyMedicalHistoryRow[];
  emergencyContacts: EmergencyContactRow[];
  documentsSummary: {
    totalCount: number;
    categoryCounts: DocumentCategoryCount[];
    recentDocuments: MedicalDocumentSummary[];
  };
  timeline: HealthPassportTimelineEntry[];
  timelinePagination: HealthPassportTimelinePagination;
  auditHistory: PatientAuditHistoryItem[];
  overview: {
    totalConditions: number;
    activeConditions: number;
    underInvestigationConditions: number;
    resolvedOrHistoricalConditions: number;
    totalAllergies: number;
    activeAllergies: number;
    severeOrLifeThreateningAllergies: number;
    allergyDeclarationStatus: AllergyDeclarationStatus;
    totalMedications: number;
    currentMedications: number;
    historicalMedications: number;
    totalFamilyHistory: number;
    totalEmergencyContacts: number;
    totalDocuments: number;
    lastUpdatedAt: string;
  };
}

/**
 * Dynamically calculates completed age in years from an ISO YYYY-MM-DD birth date.
 * Returns null if the birth date is missing, malformed, or in the future relative to referenceDate.
 */
export function calculateAgeYears(
  dateOfBirth: string | null,
  referenceDate: Date = new Date()
): number | null {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
    return null;
  }

  const [yearStr, monthStr, dayStr] = dateOfBirth.split("-");
  const birthYear = Number(yearStr);
  const birthMonth = Number(monthStr);
  const birthDay = Number(dayStr);

  if (!birthYear || !birthMonth || !birthDay) {
    return null;
  }

  const birthUtc = new Date(Date.UTC(birthYear, birthMonth - 1, birthDay));
  if (
    birthUtc.getUTCFullYear() !== birthYear ||
    birthUtc.getUTCMonth() !== birthMonth - 1 ||
    birthUtc.getUTCDate() !== birthDay
  ) {
    return null;
  }

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth() + 1;
  const refDay = referenceDate.getUTCDate();

  if (
    birthYear > refYear ||
    (birthYear === refYear && birthMonth > refMonth) ||
    (birthYear === refYear && birthMonth === refMonth && birthDay > refDay)
  ) {
    return null;
  }

  let age = refYear - birthYear;
  if (
    refMonth < birthMonth ||
    (refMonth === birthMonth && refDay < birthDay)
  ) {
    age -= 1;
  }

  return age >= 0 ? age : null;
}

/**
 * Reuses the exact required onboarding fields from onboarding.service.ts without counting
 * optional fields (preferred_name, family_medical_history, conditions, documents) as mandatory.
 */
export function computeProfileCompleteness(
  profile: PatientProfileRow,
  emergencyContactsCount: number
): ProfileCompletenessSummary {
  const items: RequiredProfileCheckItem[] = [
    {
      key: "full_legal_name",
      label: "Full legal name",
      completed: Boolean(profile.full_legal_name?.trim()),
      editHref: "/portal/onboarding?step=1",
    },
    {
      key: "date_of_birth",
      label: "Date of birth",
      completed: Boolean(profile.date_of_birth),
      editHref: "/portal/onboarding?step=1",
    },
    {
      key: "biological_sex",
      label: "Biological sex",
      completed: Boolean(profile.biological_sex),
      editHref: "/portal/onboarding?step=1",
    },
    {
      key: "blood_group",
      label: "Blood group (or Unknown / Not tested)",
      completed: Boolean(profile.blood_group),
      editHref: "/portal/onboarding?step=2",
    },
    {
      key: "height_cm",
      label: "Height",
      completed: profile.height_cm !== null,
      editHref: "/portal/onboarding?step=2",
    },
    {
      key: "weight_kg",
      label: "Weight",
      completed: profile.weight_kg !== null,
      editHref: "/portal/onboarding?step=2",
    },
    {
      key: "emergency_contact",
      label: "At least one emergency contact",
      completed: emergencyContactsCount > 0,
      editHref: "/portal/onboarding?step=3",
    },
  ];

  const completedRequiredCount = items.filter((item) => item.completed).length;
  const totalRequiredCount = items.length;
  const percentage = Math.round(
    (completedRequiredCount / totalRequiredCount) * 100
  );
  const missingItems = items.filter((item) => !item.completed);

  return {
    completedRequiredCount,
    totalRequiredCount,
    percentage,
    onboardingCompleted: profile.onboarding_completed,
    items,
    missingItems,
  };
}

export function sortHealthPassportTimelineEntries(
  entries: HealthPassportTimelineEntry[]
): HealthPassportTimelineEntry[] {
  return [...entries].sort((a, b) => {
    const dateCmp = b.sortDate.localeCompare(a.sortDate);
    if (dateCmp !== 0) {
      return dateCmp;
    }
    const tsCmp = b.sortTimestamp.localeCompare(a.sortTimestamp);
    if (tsCmp !== 0) {
      return tsCmp;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * Projects minimal safe document fields into chronological timeline entries
 * without exposing Storage paths or database row UUIDs.
 */
export function buildDocumentTimelineEntries(
  documents: PassportTimelineDocument[],
  options?: { page?: number }
): HealthPassportTimelineEntry[] {
  const pageNum = options?.page ?? 1;
  const entries: HealthPassportTimelineEntry[] = [];

  documents.forEach((doc, idx) => {
    const docSource = normalizeRecordSource(doc.source ?? "patient_reported");
    const docVerification = normalizeVerificationStatus(
      doc.verification_status ?? "unverified"
    );
    const sourceLabel = formatRecordSource(docSource);

    if (doc.document_date) {
      entries.push({
        id: `doc-date-p${pageNum}-${idx}-${doc.document_date}`,
        kind: "document_date",
        title: doc.title,
        detail: `${formatDocumentCategory(doc.category)}${
          doc.issuing_organization ? ` • ${doc.issuing_organization}` : ""
        }`,
        sortDate: doc.document_date,
        sortTimestamp: `${doc.document_date}T00:00:00Z`,
        dateLabel: doc.document_date,
        dateKind: "document_issue_date",
        sourceLabel,
        recordSource: docSource,
        verificationStatus: docVerification,
      });
    }

    entries.push({
      id: `doc-upload-p${pageNum}-${idx}-${doc.created_at}`,
      kind: "document_uploaded",
      title: `Uploaded: ${doc.title}`,
      detail: `${formatDocumentCategory(doc.category)} • ${doc.original_filename}`,
      sortDate: doc.created_at.slice(0, 10),
      sortTimestamp: doc.created_at,
      dateLabel: doc.created_at,
      dateKind: "upload_date",
      sourceLabel,
      recordSource: docSource,
      verificationStatus: docVerification,
    });
  });

  return sortHealthPassportTimelineEntries(entries);
}

function normalizeTimelineKeyPart(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/**
 * Builds a strictly factual chronological timeline from explicitly stored dates and audit logs.
 * Deduplicates creation entries when matching audit events are already present, and preserves
 * record source labels independently from verification statuses.
 */
export function buildHealthPassportTimeline(params: {
  profile: PatientProfileRow;
  conditions: MedicalConditionRow[];
  allergies?: PatientAllergyRow[];
  medications?: PatientMedicationRow[];
  documents: PassportTimelineDocument[];
  auditHistory?: PatientAuditHistoryItem[];
  documentPage?: number;
}): HealthPassportTimelineEntry[] {
  const entries: HealthPassportTimelineEntry[] = [];
  const auditItems = params.auditHistory ?? [];
  const allergies = params.allergies ?? [];
  const medications = params.medications ?? [];

  if (params.profile.measurements_recorded_at) {
    const formattedDate =
      formatDateValue(params.profile.measurements_recorded_at) ??
      params.profile.measurements_recorded_at;
    const measSource = normalizeRecordSource(
      params.profile.measurements_source ?? "patient_reported"
    );
    const measVerification = normalizeVerificationStatus(
      params.profile.measurements_verification_status ?? "unverified"
    );
    entries.push({
      id: `measurements-${params.profile.measurements_recorded_at}`,
      kind: "measurements_recorded",
      title: "Height and weight profile update",
      detail: `Height and weight information last updated on ${formattedDate}.`,
      sortDate: params.profile.measurements_recorded_at,
      sortTimestamp: `${params.profile.measurements_recorded_at}T00:00:00Z`,
      dateLabel: params.profile.measurements_recorded_at,
      dateKind: "measurement_date",
      sourceLabel: formatRecordSource(measSource),
      recordSource: measSource,
      verificationStatus: measVerification,
    });
  }

  // Track audit-backed condition/allergy creations to prevent duplicate entries when
  // a record without a separate clinical onset date also has a 'created' audit log event.
  const conditionCreatedAuditKeys = new Set<string>();
  const allergyCreatedAuditKeys = new Set<string>();
  const medicationCreatedAuditKeys = new Set<string>();

  auditItems.forEach((audit, idx) => {
    const sourceLabel = audit.newSourceLabel ?? "Patient Reported";
    const verificationStatus = audit.newVerificationLabel
      ? (audit.newVerificationLabel.toLowerCase().replace(/\s+/g, "_") as VerificationStatus)
      : "unverified";
    const occurredDate = audit.occurredAt.slice(0, 10);

    if (audit.entityType === "medical_condition") {
      const conditionName = normalizeTimelineKeyPart(audit.newValues?.condition_name);
      if (audit.eventType === "created") {
        if (conditionName) {
          conditionCreatedAuditKeys.add(`${conditionName}|${occurredDate}`);
        }
        entries.push({
          id: `audit-cond-created-${idx}-${audit.occurredAt}`,
          kind: "condition_recorded",
          title:
            typeof audit.newValues?.condition_name === "string"
              ? audit.newValues.condition_name
              : audit.changeSummary,
          detail: audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_created_date",
          sourceLabel,
          conditionStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as ConditionStatus)
              : undefined,
          verificationStatus,
        });
      } else if (audit.eventType === "status_changed") {
        const prevStatus =
          typeof audit.previousValues?.status === "string"
            ? formatConditionStatus(audit.previousValues.status as ConditionStatus)
            : null;
        const nextStatus =
          typeof audit.newValues?.status === "string"
            ? formatConditionStatus(audit.newValues.status as ConditionStatus)
            : null;
        entries.push({
          id: `audit-cond-status-${idx}-${audit.occurredAt}`,
          kind: "condition_status_changed",
          title:
            typeof audit.newValues?.condition_name === "string"
              ? `${audit.newValues.condition_name} — Status Updated`
              : audit.changeSummary,
          detail:
            prevStatus && nextStatus
              ? `Changed from ${prevStatus} to ${nextStatus}.`
              : audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_updated_date",
          sourceLabel,
          conditionStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as ConditionStatus)
              : undefined,
          verificationStatus,
        });
      } else if (audit.eventType === "updated") {
        entries.push({
          id: `audit-cond-updated-${idx}-${audit.occurredAt}`,
          kind: "condition_updated",
          title:
            typeof audit.newValues?.condition_name === "string"
              ? `${audit.newValues.condition_name} — Details Updated`
              : audit.changeSummary,
          detail: audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_updated_date",
          sourceLabel,
          conditionStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as ConditionStatus)
              : undefined,
          verificationStatus,
        });
      }
      return;
    }

    if (audit.entityType === "allergy") {
      if (
        audit.eventType === "status_changed" &&
        typeof audit.newValues?.allergy_declaration_status === "string"
      ) {
        const nextDecl = audit.newValues
          .allergy_declaration_status as AllergyDeclarationStatus;
        const prevDecl =
          typeof audit.previousValues?.allergy_declaration_status === "string"
            ? formatAllergyDeclarationStatus(
                audit.previousValues
                  .allergy_declaration_status as AllergyDeclarationStatus
              )
            : null;
        entries.push({
          id: `audit-allergy-decl-${idx}-${audit.occurredAt}`,
          kind: "allergy_declaration_changed",
          title: `Allergy Declaration: ${formatAllergyDeclarationStatus(nextDecl)}`,
          detail: prevDecl
            ? `Patient declaration updated from ${prevDecl} to ${formatAllergyDeclarationStatus(nextDecl)}.`
            : audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_updated_date",
          sourceLabel: "Patient Reported",
          allergyDeclarationStatus: nextDecl,
        });
        return;
      }

      const allergenName = normalizeTimelineKeyPart(audit.newValues?.allergen_name);
      if (audit.eventType === "created") {
        if (allergenName) {
          allergyCreatedAuditKeys.add(`${allergenName}|${occurredDate}`);
        }
        entries.push({
          id: `audit-allergy-created-${idx}-${audit.occurredAt}`,
          kind: "allergy_recorded",
          title:
            typeof audit.newValues?.allergen_name === "string"
              ? `Allergy / Reaction: ${audit.newValues.allergen_name}`
              : audit.changeSummary,
          detail: audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_created_date",
          sourceLabel,
          allergyStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as AllergyStatus)
              : undefined,
          allergySeverity:
            typeof audit.newValues?.severity === "string"
              ? (audit.newValues.severity as AllergySeverity)
              : undefined,
          verificationStatus,
        });
      } else if (audit.eventType === "status_changed") {
        const prevStatus =
          typeof audit.previousValues?.status === "string"
            ? formatAllergyStatus(audit.previousValues.status as AllergyStatus)
            : null;
        const nextStatus =
          typeof audit.newValues?.status === "string"
            ? formatAllergyStatus(audit.newValues.status as AllergyStatus)
            : null;
        entries.push({
          id: `audit-allergy-status-${idx}-${audit.occurredAt}`,
          kind: "allergy_status_changed",
          title:
            typeof audit.newValues?.allergen_name === "string"
              ? `${audit.newValues.allergen_name} — Status Updated`
              : audit.changeSummary,
          detail:
            prevStatus && nextStatus
              ? `Changed from ${prevStatus} to ${nextStatus}.`
              : audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_updated_date",
          sourceLabel,
          allergyStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as AllergyStatus)
              : undefined,
          allergySeverity:
            typeof audit.newValues?.severity === "string"
              ? (audit.newValues.severity as AllergySeverity)
              : undefined,
          verificationStatus,
        });
      }
    }

    if (audit.entityType === "medication") {
      const medicationName = normalizeTimelineKeyPart(
        audit.newValues?.medication_name
      );
      if (audit.eventType === "created") {
        if (medicationName) {
          medicationCreatedAuditKeys.add(`${medicationName}|${occurredDate}`);
        }
        entries.push({
          id: `audit-med-created-${idx}-${audit.occurredAt}`,
          kind: "medication_recorded",
          title:
            typeof audit.newValues?.medication_name === "string"
              ? `Medication: ${audit.newValues.medication_name}`
              : audit.changeSummary,
          detail: audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_created_date",
          sourceLabel,
          medicationStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as MedicationStatus)
              : undefined,
          verificationStatus,
        });
      } else if (audit.eventType === "status_changed") {
        const prevStatus =
          typeof audit.previousValues?.status === "string"
            ? formatMedicationStatus(
                audit.previousValues.status as MedicationStatus
              )
            : null;
        const nextStatus =
          typeof audit.newValues?.status === "string"
            ? formatMedicationStatus(audit.newValues.status as MedicationStatus)
            : null;
        entries.push({
          id: `audit-med-status-${idx}-${audit.occurredAt}`,
          kind: "medication_status_changed",
          title:
            typeof audit.newValues?.medication_name === "string"
              ? `${audit.newValues.medication_name} — Status Updated`
              : audit.changeSummary,
          detail:
            prevStatus && nextStatus
              ? `Changed from ${prevStatus} to ${nextStatus}.`
              : audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_updated_date",
          sourceLabel,
          medicationStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as MedicationStatus)
              : undefined,
          verificationStatus,
        });
      } else if (audit.eventType === "updated") {
        entries.push({
          id: `audit-med-updated-${idx}-${audit.occurredAt}`,
          kind: "medication_updated",
          title:
            typeof audit.newValues?.medication_name === "string"
              ? `${audit.newValues.medication_name} — Medication Updated`
              : audit.changeSummary,
          detail: audit.changeSummary,
          sortDate: occurredDate,
          sortTimestamp: audit.occurredAt,
          dateLabel: audit.occurredAt,
          dateKind: "record_updated_date",
          sourceLabel,
          medicationStatus:
            typeof audit.newValues?.status === "string"
              ? (audit.newValues.status as MedicationStatus)
              : undefined,
          verificationStatus,
        });
      }
    }
  });

  params.conditions.forEach((condition, idx) => {
    const sourceLabel = formatRecordSource(condition.source);
    if (condition.diagnosis_date) {
      entries.push({
        id: `condition-diag-${idx}-${condition.diagnosis_date}`,
        kind: "condition_diagnosis",
        title: condition.condition_name,
        detail: condition.description,
        sortDate: condition.diagnosis_date,
        sortTimestamp: `${condition.diagnosis_date}T00:00:00Z`,
        dateLabel: condition.diagnosis_date,
        dateKind: "clinical_event_date",
        sourceLabel,
        conditionStatus: condition.status,
        verificationStatus: condition.verification_status,
        recordSource: condition.source,
      });
    } else {
      const recordedDate = condition.created_at.slice(0, 10);
      const dedupKey = `${normalizeTimelineKeyPart(condition.condition_name)}|${recordedDate}`;
      if (!conditionCreatedAuditKeys.has(dedupKey)) {
        entries.push({
          id: `condition-rec-${idx}-${condition.created_at}`,
          kind: "condition_recorded",
          title: condition.condition_name,
          detail:
            condition.description ??
            "Diagnosis date was not specified when recorded.",
          sortDate: recordedDate,
          sortTimestamp: condition.created_at,
          dateLabel: condition.created_at,
          dateKind: "record_created_date",
          sourceLabel,
          conditionStatus: condition.status,
          verificationStatus: condition.verification_status,
          recordSource: condition.source,
        });
      }
    }
  });

  allergies.forEach((allergy, idx) => {
    const sourceLabel = formatRecordSource(allergy.source);
    if (allergy.first_reaction_date) {
      entries.push({
        id: `allergy-reaction-${idx}-${allergy.first_reaction_date}`,
        kind: "allergy_recorded",
        title: `First known reaction: ${allergy.allergen_name}`,
        detail: allergy.symptoms ?? allergy.known_trigger ?? allergy.notes,
        sortDate: allergy.first_reaction_date,
        sortTimestamp: `${allergy.first_reaction_date}T00:00:00Z`,
        dateLabel: allergy.first_reaction_date,
        dateKind: "clinical_event_date",
        sourceLabel,
        allergyStatus: allergy.status,
        allergySeverity: allergy.severity,
        verificationStatus: allergy.verification_status,
        recordSource: allergy.source,
      });
    } else {
      const recordedDate = allergy.created_at.slice(0, 10);
      const dedupKey = `${normalizeTimelineKeyPart(allergy.allergen_name)}|${recordedDate}`;
      if (!allergyCreatedAuditKeys.has(dedupKey)) {
        entries.push({
          id: `allergy-rec-${idx}-${allergy.created_at}`,
          kind: "allergy_recorded",
          title: `Allergy / Reaction: ${allergy.allergen_name}`,
          detail: allergy.symptoms ?? allergy.notes,
          sortDate: recordedDate,
          sortTimestamp: allergy.created_at,
          dateLabel: allergy.created_at,
          dateKind: "record_created_date",
          sourceLabel,
          allergyStatus: allergy.status,
          allergySeverity: allergy.severity,
          verificationStatus: allergy.verification_status,
          recordSource: allergy.source,
        });
      }
    }
  });

  medications.forEach((med, idx) => {
    const sourceLabel = formatRecordSource(med.source);
    if (med.start_date) {
      entries.push({
        id: `med-start-${idx}-${med.start_date}`,
        kind: "medication_started",
        title: `Medication Started: ${med.medication_name}`,
        detail: med.indication ?? med.instructions,
        sortDate: med.start_date,
        sortTimestamp: `${med.start_date}T00:00:00Z`,
        dateLabel: med.start_date,
        dateKind: "clinical_event_date",
        sourceLabel,
        medicationStatus: med.status,
        verificationStatus: med.verification_status,
        recordSource: med.source,
      });
    } else {
      const recordedDate = med.created_at.slice(0, 10);
      const dedupKey = `${normalizeTimelineKeyPart(med.medication_name)}|${recordedDate}`;
      if (!medicationCreatedAuditKeys.has(dedupKey)) {
        entries.push({
          id: `med-rec-${idx}-${med.created_at}`,
          kind: "medication_recorded",
          title: `Medication: ${med.medication_name}`,
          detail: med.indication ?? med.instructions,
          sortDate: recordedDate,
          sortTimestamp: med.created_at,
          dateLabel: med.created_at,
          dateKind: "record_created_date",
          sourceLabel,
          medicationStatus: med.status,
          verificationStatus: med.verification_status,
          recordSource: med.source,
        });
      }
    }
  });

  const docEntries = buildDocumentTimelineEntries(params.documents, {
    page: params.documentPage ?? 1,
  });

  return sortHealthPassportTimelineEntries([...entries, ...docEntries]);
}

/**
 * Converts active medical encounter records into Health Passport timeline entries
 * so Health Passport and the Unified Medical Timeline reflect the same visit records.
 */
export function buildEncounterTimelineEntries(
  encounters: MedicalEncounterRow[]
): HealthPassportTimelineEntry[] {
  return encounters
    .filter((enc) => isActiveEncounterStatus(enc.status) || enc.status === "cancelled")
    .map((enc) => {
      const sourceLabel = formatRecordSource(normalizeRecordSource(enc.source));
      const detail = [
        formatEncounterType(enc.encounter_type),
        enc.facility_name,
        enc.clinician_name,
        enc.clinical_summary ?? enc.reason_for_visit,
      ]
        .filter((v): v is string => Boolean(v && v.trim().length > 0))
        .join(" • ");

      return {
        id: `encounter-visit-${enc.id}`,
        kind: "encounter_visit",
        title: enc.title,
        detail: detail || null,
        sortDate: enc.encounter_date,
        sortTimestamp: `${enc.encounter_date}T00:00:00Z`,
        dateLabel: enc.encounter_date,
        dateKind: "clinical_event_date",
        sourceLabel,
        verificationStatus: normalizeVerificationStatus(enc.verification_status),
        recordSource: normalizeRecordSource(enc.source),
      };
    });
}

function resolveLastUpdatedTimestamp(timestamps: string[]): string {
  return timestamps.reduce((latest, current) =>
    current.localeCompare(latest) > 0 ? current : latest
  );
}

async function resolveVerifiedPassportUser(
  supabase: TypedSupabaseClient,
  expectedUserId?: string
): Promise<
  | { ok: true; userId: string; accountEmail: string }
  | { ok: false; error: HealthPassportError }
> {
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
            "You must be signed in with a verified account to view your Health Passport.",
        },
      };
    }

    if (expectedUserId && user.id !== expectedUserId) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "Authenticated session does not match the active patient account.",
        },
      };
    }

    return {
      ok: true,
      userId: user.id,
      accountEmail: user.email ?? "",
    };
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
}

/**
 * Fetches older patient-owned documents in batches (up to 50) using minimal safe fields
 * for the Health Passport timeline without returning storage_path or internal UUIDs.
 */
export async function getHealthPassportDocumentTimelinePage(
  supabase: TypedSupabaseClient,
  options?: {
    page?: number;
    pageSize?: number;
    expectedUserId?: string;
  }
): Promise<HealthPassportResult<HealthPassportTimelinePageResult>> {
  const requestedPage = options?.page ?? 2;
  const requestedPageSize =
    options?.pageSize ?? HEALTH_PASSPORT_TIMELINE_PAGE_SIZE;

  if (
    !Number.isInteger(requestedPage) ||
    requestedPage < 1 ||
    requestedPage > 1000 ||
    !Number.isInteger(requestedPageSize) ||
    requestedPageSize < 1 ||
    requestedPageSize > HEALTH_PASSPORT_TIMELINE_PAGE_SIZE
  ) {
    return {
      ok: false,
      error: {
        code: "invalid_request",
        message: "Timeline page parameters are out of valid bounds.",
      },
    };
  }

  const authResult = await resolveVerifiedPassportUser(
    supabase,
    options?.expectedUserId
  );
  if (!authResult.ok) {
    return authResult;
  }

  const profileResult = await getPatientProfileByUserId(
    supabase,
    authResult.userId
  );
  if (!profileResult.ok) {
    if (profileResult.error.code === "missing_record") {
      return {
        ok: false,
        error: {
          code: "patient_profile_not_found",
          message:
            "Your patient profile has not been initialized yet. Complete onboarding to establish your Health Passport.",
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
  const from = (requestedPage - 1) * requestedPageSize;
  const to = from + requestedPageSize - 1;

  try {
    const { data, count, error } = await supabase
      .from("medical_documents")
      .select(
        "title, category, original_filename, document_date, issuing_organization, source, verification_status, created_at",
        { count: "exact" }
      )
      .eq("patient_id", profile.id)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "database_error",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    const docs: PassportTimelineDocument[] = data ?? [];
    const totalDocumentCount = count ?? from + docs.length;
    const loadedThroughCount = Math.min(
      totalDocumentCount,
      from + docs.length
    );
    const hasMore = loadedThroughCount < totalDocumentCount;

    return {
      ok: true,
      data: {
        entries: buildDocumentTimelineEntries(docs, { page: requestedPage }),
        page: requestedPage,
        loadedInBatch: docs.length,
        loadedThroughCount,
        totalDocumentCount,
        hasMore,
        nextPage: hasMore ? requestedPage + 1 : null,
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

/**
 * Fetches all existing patient-owned records required for the Patient Health Passport.
 * Enforces verified authentication and strict user_id -> patient_id ownership without creating duplicate tables.
 */
export async function getHealthPassportData(
  supabase: TypedSupabaseClient,
  options?: {
    expectedUserId?: string;
    referenceDate?: Date;
  }
): Promise<HealthPassportResult<HealthPassportData>> {
  const authResult = await resolveVerifiedPassportUser(
    supabase,
    options?.expectedUserId
  );
  if (!authResult.ok) {
    return authResult;
  }

  const { userId, accountEmail } = authResult;

  const profileResult = await getPatientProfileByUserId(supabase, userId);
  if (!profileResult.ok) {
    if (profileResult.error.code === "missing_record") {
      return {
        ok: false,
        error: {
          code: "patient_profile_not_found",
          message:
            "Your patient profile has not been initialized yet. Complete onboarding to establish your Health Passport.",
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
      conditionsRes,
      allergiesRes,
      medicationsRes,
      familyRes,
      contactsRes,
      recentDocsResult,
      docCategoriesRes,
      auditHistoryResult,
    ] = await Promise.all([
      supabase
        .from("medical_conditions")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("patient_allergies")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("patient_medications")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("family_medical_history")
        .select("*")
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("emergency_contacts")
        .select("*")
        .eq("patient_id", profile.id)
        .order("is_secondary", { ascending: true })
        .order("created_at", { ascending: true }),
      listMedicalDocuments(
        supabase,
        {
          sortBy: "uploaded_desc",
          page: 1,
          pageSize: HEALTH_PASSPORT_TIMELINE_PAGE_SIZE,
        },
        userId
      ),
      supabase
        .from("medical_documents")
        .select("category, updated_at")
        .eq("patient_id", profile.id),
      listPatientAuditHistory(supabase, {
        limit: 40,
        expectedUserId: userId,
      }),
    ]);

    const firstDbError =
      conditionsRes.error ??
      allergiesRes.error ??
      medicationsRes.error ??
      familyRes.error ??
      contactsRes.error ??
      docCategoriesRes.error;

    if (firstDbError) {
      const mapped = mapDatabaseError(firstDbError);
      return {
        ok: false,
        error: {
          code: "database_error",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (!recentDocsResult.ok) {
      return {
        ok: false,
        error: {
          code:
            recentDocsResult.error.code === "authentication_failure"
              ? "authentication_failure"
              : "database_error",
          message: recentDocsResult.error.message,
          causeCode: recentDocsResult.error.causeCode,
        },
      };
    }

    const conditions = conditionsRes.data ?? [];
    const allergies = allergiesRes.data ?? [];
    const medications = medicationsRes.data ?? [];
    const familyHistory = familyRes.data ?? [];
    const emergencyContacts = contactsRes.data ?? [];
    const loadedDocuments = recentDocsResult.data.items;
    const recentDocuments = loadedDocuments.slice(0, 5);
    const totalDocuments = recentDocsResult.data.totalCount;
    const categoryRows = docCategoriesRes.data ?? [];
    const auditHistory = auditHistoryResult.ok ? auditHistoryResult.data : [];

    const categoryMap = new Map<DocumentCategory, number>();
    for (const row of categoryRows) {
      categoryMap.set(row.category, (categoryMap.get(row.category) ?? 0) + 1);
    }

    const categoryCounts: DocumentCategoryCount[] = Array.from(
      categoryMap.entries()
    )
      .map(([category, count]) => ({
        category,
        label: formatDocumentCategory(category),
        count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    const allTimestamps = [
      profile.updated_at,
      ...conditions.map((c) => c.updated_at),
      ...allergies.map((a) => a.updated_at),
      ...medications.map((m) => m.updated_at),
      ...familyHistory.map((f) => f.updated_at),
      ...emergencyContacts.map((e) => e.updated_at),
      ...categoryRows.map((d) => d.updated_at),
    ];

    const ageYears = calculateAgeYears(
      profile.date_of_birth,
      options?.referenceDate
    );
    const completeness = computeProfileCompleteness(
      profile,
      emergencyContacts.length
    );
    const timeline = buildHealthPassportTimeline({
      profile,
      conditions,
      allergies,
      medications,
      documents: loadedDocuments,
      auditHistory,
      documentPage: 1,
    });

    const hasMore = loadedDocuments.length < totalDocuments;

    return {
      ok: true,
      data: {
        profile,
        accountEmail,
        ageYears,
        completeness,
        conditions,
        allergies,
        medications,
        allergyDeclarationConflict: evaluateAllergyDeclarationConflict(
          profile.allergy_declaration_status,
          allergies
        ),
        familyHistory,
        emergencyContacts,
        documentsSummary: {
          totalCount: totalDocuments,
          categoryCounts,
          recentDocuments,
        },
        timeline,
        timelinePagination: {
          loadedDocumentCount: loadedDocuments.length,
          totalDocumentCount: totalDocuments,
          pageSize: HEALTH_PASSPORT_TIMELINE_PAGE_SIZE,
          hasMore,
          nextPage: hasMore ? 2 : null,
        },
        auditHistory,
        overview: {
          totalConditions: conditions.length,
          activeConditions: conditions.filter((c) => c.status === "active")
            .length,
          underInvestigationConditions: conditions.filter(
            (c) => c.status === "under_investigation"
          ).length,
          resolvedOrHistoricalConditions: conditions.filter(
            (c) => c.status === "resolved" || c.status === "historical"
          ).length,
          totalAllergies: allergies.length,
          activeAllergies: allergies.filter(
            (a) => a.status === "active" || a.status === "under_investigation"
          ).length,
          severeOrLifeThreateningAllergies: allergies.filter(
            (a) => a.severity === "severe" || a.severity === "life_threatening"
          ).length,
          allergyDeclarationStatus: profile.allergy_declaration_status,
          totalMedications: medications.length,
          currentMedications: medications.filter((m) =>
            isCurrentMedicationStatus(m.status)
          ).length,
          historicalMedications: medications.filter(
            (m) => !isCurrentMedicationStatus(m.status)
          ).length,
          totalFamilyHistory: familyHistory.length,
          totalEmergencyContacts: emergencyContacts.length,
          totalDocuments,
          lastUpdatedAt: resolveLastUpdatedTimestamp(allTimestamps),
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
