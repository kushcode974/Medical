import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbError, type DbResult } from "@/lib/db/errors";
import {
  assertClinicianVerificationAuthority,
  evaluatePatientRecordMutationPolicy,
  normalizeRecordSource,
  normalizeVerificationStatus,
  RECORD_SOURCE_OPTIONS,
  validateClinicianVerificationTransition,
  verificationStatusSchema,
  type PatientMutationPolicyResult,
} from "@/lib/provenance/provenance";
import {
  formatDocumentCategory,
  formatMeasurementType,
  formatMeasurementValueDisplay,
  formatRecordSource,
  formatVerificationStatus,
  isActiveEncounterStatus,
} from "@/lib/utils/format";
import type { SafeLinkedDocumentSummary } from "@/services/medical-history.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import {
  listPatientAuditHistory,
  type PatientAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type {
  AuditEntityType,
  Database,
  DocumentCategory,
  PatientProfileRow,
  RecordSource,
  VerificationStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export type VerificationTrustModule =
  | "conditions"
  | "allergies"
  | "medications"
  | "encounters"
  | "measurements"
  | "laboratory"
  | "documents"
  | "profile_measurements";

export interface SupportingDocumentReference {
  id: string;
  title: string;
  category: DocumentCategory;
  categoryLabel: string;
  documentDate: string | null;
  source: RecordSource;
  sourceLabel: string;
  verificationStatus: VerificationStatus;
  verificationLabel: string;
  href: string;
}

export interface RecordTrustInspection {
  source: RecordSource;
  sourceLabel: string;
  sourceDescription: string;
  originGroup: "patient" | "imported" | "clinician" | "system" | "unknown";
  verificationStatus: VerificationStatus;
  verificationLabel: string;
  verificationDescription: string;
  verifiedAt: string | null;
  verifierDisplayContext: string | null;
  verificationNotes: string | null;
  supportingDocument: SupportingDocumentReference | null;
  verificationEvents: PatientAuditHistoryItem[];
  correctionEvents: PatientAuditHistoryItem[];
  patientMutationPolicy: PatientMutationPolicyResult;
}

export interface VerificationQueueItem {
  id: string;
  module: VerificationTrustModule;
  moduleLabel: string;
  title: string;
  source: RecordSource;
  sourceLabel: string;
  verificationStatus: VerificationStatus;
  verificationLabel: string;
  recordedDate: string | null;
  hasSupportingDocument: boolean;
  href: string;
}

export interface VerificationModuleBreakdown {
  module: VerificationTrustModule;
  label: string;
  href: string;
  totalCount: number;
  verifiedCount: number;
  needsVerificationCount: number;
  rejectedCount: number;
  linkedDocumentCount: number;
  patientReportedCount: number;
  importedOrClinicalSourceCount: number;
  available: boolean;
}

export interface PatientVerificationTrustSummary {
  profile: PatientProfileRow;
  totalRecordsCount: number;
  verifiedCount: number;
  unverifiedCount: number;
  pendingReviewCount: number;
  requiresReconfirmationCount: number;
  rejectedCount: number;
  needsVerificationCount: number;
  linkedToDocumentCount: number;
  sourceCounts: Record<RecordSource, number>;
  moduleBreakdowns: VerificationModuleBreakdown[];
  itemsRequiringVerification: VerificationQueueItem[];
  recentTrustAuditItems: PatientAuditHistoryItem[];
  clinicianVerificationAvailable: boolean;
  partialError?: DbError;
}

const VERIFICATION_DESCRIPTIONS: Record<VerificationStatus, string> = {
  verified:
    "Confirmed via clinician verification. Indicates source/clinical review at verification time.",
  unverified:
    "Recorded in your MedPass account without independent clinician verification. Unverified records remain valid personal history.",
  pending_review:
    "Marked as awaiting verification review by an authorized clinical workflow.",
  requires_reconfirmation:
    "Previously reviewed information changed or requires updated clinical confirmation.",
  rejected:
    "Flagged as invalid or not confirmed during clinical verification review.",
};

export function getOriginGroupForSource(
  source: RecordSource
): "patient" | "imported" | "clinician" | "system" | "unknown" {
  switch (source) {
    case "patient_reported":
      return "patient";
    case "imported_document":
    case "hospital_record":
    case "laboratory_report":
    case "external_system":
      return "imported";
    case "clinician_reported":
      return "clinician";
    case "system_generated":
      return "system";
    case "unknown":
    default:
      return "unknown";
  }
}

export function toSupportingDocumentReference(
  doc: SafeLinkedDocumentSummary | null | undefined
): SupportingDocumentReference | null {
  if (!doc) return null;
  const source = normalizeRecordSource(doc.source);
  const verificationStatus = normalizeVerificationStatus(doc.verification_status);
  return {
    id: doc.id,
    title: doc.title,
    category: doc.category,
    categoryLabel: formatDocumentCategory(doc.category),
    documentDate: doc.document_date,
    source,
    sourceLabel: formatRecordSource(source),
    verificationStatus,
    verificationLabel: formatVerificationStatus(verificationStatus),
    href: `/portal/documents?documentId=${encodeURIComponent(doc.id)}`,
  };
}

/**
 * Normalizes source classification, verification context, supporting-document links,
 * patient edit permissions, and verification/correction audit trails for any record.
 */
export function buildRecordTrustInspection(params: {
  source?: string | null;
  verificationStatus?: string | null;
  verifiedAt?: string | null;
  verificationNotes?: string | null;
  lifecycleStatus?: string | null;
  supportingDocument?: SafeLinkedDocumentSummary | null;
  auditItems?: PatientAuditHistoryItem[];
}): RecordTrustInspection {
  const source = normalizeRecordSource(params.source);
  const verificationStatus = normalizeVerificationStatus(
    params.verificationStatus
  );
  const sourceMeta = RECORD_SOURCE_OPTIONS.find((opt) => opt.value === source);

  const auditItems = params.auditItems ?? [];
  const verificationEvents = auditItems.filter(
    (item) =>
      item.eventType === "verification_changed" ||
      item.eventType === "source_changed"
  );
  const correctionEvents = auditItems.filter(
    (item) =>
      item.eventType === "updated" ||
      item.eventType === "status_changed" ||
      item.eventType === "archived"
  );

  let verifierDisplayContext: string | null = null;
  if (verificationStatus === "verified") {
    verifierDisplayContext = "Authorized Clinician (Verified Review)";
  } else if (verificationStatus === "requires_reconfirmation") {
    verifierDisplayContext =
      "Prior verification invalidated; reconfirmation required";
  } else if (verificationStatus === "rejected") {
    verifierDisplayContext = "Flagged during clinical review";
  } else if (verificationStatus === "pending_review") {
    verifierDisplayContext = "Pending clinical verification";
  }

  return {
    source,
    sourceLabel: formatRecordSource(source),
    sourceDescription:
      sourceMeta?.description ??
      "Original source classification recorded for this entry.",
    originGroup: getOriginGroupForSource(source),
    verificationStatus,
    verificationLabel: formatVerificationStatus(verificationStatus),
    verificationDescription: VERIFICATION_DESCRIPTIONS[verificationStatus],
    verifiedAt: params.verifiedAt ?? null,
    verifierDisplayContext,
    verificationNotes: params.verificationNotes ?? null,
    supportingDocument: toSupportingDocumentReference(params.supportingDocument),
    verificationEvents,
    correctionEvents,
    patientMutationPolicy: evaluatePatientRecordMutationPolicy({
      existingSource: source,
      existingVerificationStatus: verificationStatus,
      existingLifecycleStatus: params.lifecycleStatus ?? null,
      operation: "edit",
    }),
  };
}

function emptySourceCounts(): Record<RecordSource, number> {
  return {
    patient_reported: 0,
    clinician_reported: 0,
    imported_document: 0,
    laboratory_report: 0,
    hospital_record: 0,
    external_system: 0,
    system_generated: 0,
    unknown: 0,
  };
}

/**
 * Aggregates live, RLS-scoped provenance, verification status, document backing,
 * and trust/correction audit activity across all MedPass clinical modules.
 */
export async function getPatientVerificationTrustSummary(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<PatientVerificationTrustSummary>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [
      conditionsRes,
      allergiesRes,
      medicationsRes,
      encountersRes,
      documentsRes,
      auditRes,
    ] = await Promise.all([
      supabase
        .from("medical_conditions")
        .select("id, condition_name, source, verification_status, diagnosis_date, created_at")
        .eq("patient_id", profile.id),
      supabase
        .from("patient_allergies")
        .select("id, allergen_name, source, verification_status, first_reaction_date, created_at")
        .eq("patient_id", profile.id),
      supabase
        .from("patient_medications")
        .select(
          "id, medication_name, related_document_id, source, verification_status, start_date, created_at"
        )
        .eq("patient_id", profile.id),
      supabase
        .from("medical_encounters")
        .select(
          "id, title, status, source, verification_status, encounter_date, created_at"
        )
        .eq("patient_id", profile.id),
      supabase
        .from("medical_documents")
        .select(
          "id, title, category, document_date, source, verification_status, related_condition_id, related_allergy_id, related_medication_id, related_encounter_id, created_at"
        )
        .eq("patient_id", profile.id),
      listPatientAuditHistory(supabase, {
        limit: 40,
        expectedUserId: verifiedUserId,
      }),
    ]);

    const [measurementsResult, laboratoryResult] = await Promise.all([
      (async () => {
        try {
          const res = await supabase
            .from("patient_measurements")
            .select(
              "id, measurement_type, measurement_label, numeric_value, secondary_value, unit, related_document_id, source, verification_status, measured_at, created_at"
            )
            .eq("patient_id", profile.id);
          return res.error
            ? { available: false, rows: [] }
            : { available: true, rows: res.data ?? [] };
        } catch {
          return { available: false, rows: [] };
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from("patient_laboratory_results")
            .select(
              "id, test_name, related_document_id, source, verification_status, test_date, created_at"
            )
            .eq("patient_id", profile.id);
          return res.error
            ? { available: false, rows: [] }
            : { available: true, rows: res.data ?? [] };
        } catch {
          return { available: false, rows: [] };
        }
      })(),
    ]);

    const firstError =
      conditionsRes.error ??
      allergiesRes.error ??
      medicationsRes.error ??
      encountersRes.error ??
      documentsRes.error;

    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    const conditions = conditionsRes.data ?? [];
    const allergies = allergiesRes.data ?? [];
    const medications = medicationsRes.data ?? [];
    const encounters = (encountersRes.data ?? []).filter((e) =>
      isActiveEncounterStatus(e.status)
    );
    const documents = documentsRes.data ?? [];
    const measurements = measurementsResult.rows;
    const labResults = laboratoryResult.rows;

    const linkedConditionIds = new Set<string>();
    const linkedAllergyIds = new Set<string>();
    const linkedMedicationIds = new Set<string>();
    const linkedEncounterIds = new Set<string>();

    for (const doc of documents) {
      if (doc.related_condition_id) linkedConditionIds.add(doc.related_condition_id);
      if (doc.related_allergy_id) linkedAllergyIds.add(doc.related_allergy_id);
      if (doc.related_medication_id) {
        linkedMedicationIds.add(doc.related_medication_id);
      }
      if (doc.related_encounter_id) linkedEncounterIds.add(doc.related_encounter_id);
    }

    const sourceCounts = emptySourceCounts();
    let totalRecordsCount = 0;
    let verifiedCount = 0;
    let unverifiedCount = 0;
    let pendingReviewCount = 0;
    let requiresReconfirmationCount = 0;
    let rejectedCount = 0;
    let linkedToDocumentCount = 0;

    const queue: VerificationQueueItem[] = [];
    const moduleBreakdowns: VerificationModuleBreakdown[] = [];

    function processModule(params: {
      module: VerificationTrustModule;
      label: string;
      href: string;
      available: boolean;
      rows: Array<{
        id: string;
        title: string;
        source: string | null | undefined;
        verificationStatus: string | null | undefined;
        recordedDate: string | null;
        hasSupportingDocument: boolean;
        itemHref: string;
      }>;
    }) {
      const breakdown: VerificationModuleBreakdown = {
        module: params.module,
        label: params.label,
        href: params.href,
        totalCount: params.rows.length,
        verifiedCount: 0,
        needsVerificationCount: 0,
        rejectedCount: 0,
        linkedDocumentCount: 0,
        patientReportedCount: 0,
        importedOrClinicalSourceCount: 0,
        available: params.available,
      };

      for (const row of params.rows) {
        const src = normalizeRecordSource(row.source);
        const ver = normalizeVerificationStatus(row.verificationStatus);
        totalRecordsCount += 1;
        sourceCounts[src] += 1;

        if (src === "patient_reported") {
          breakdown.patientReportedCount += 1;
        } else if (src !== "unknown") {
          breakdown.importedOrClinicalSourceCount += 1;
        }

        if (row.hasSupportingDocument) {
          linkedToDocumentCount += 1;
          breakdown.linkedDocumentCount += 1;
        }

        if (ver === "verified") {
          verifiedCount += 1;
          breakdown.verifiedCount += 1;
        } else if (ver === "rejected") {
          rejectedCount += 1;
          breakdown.rejectedCount += 1;
        } else {
          if (ver === "pending_review") pendingReviewCount += 1;
          else if (ver === "requires_reconfirmation") requiresReconfirmationCount += 1;
          else unverifiedCount += 1;

          breakdown.needsVerificationCount += 1;
          queue.push({
            id: row.id,
            module: params.module,
            moduleLabel: params.label,
            title: row.title,
            source: src,
            sourceLabel: formatRecordSource(src),
            verificationStatus: ver,
            verificationLabel: formatVerificationStatus(ver),
            recordedDate: row.recordedDate,
            hasSupportingDocument: row.hasSupportingDocument,
            href: row.itemHref,
          });
        }
      }

      moduleBreakdowns.push(breakdown);
    }

    processModule({
      module: "conditions",
      label: "Medical Conditions",
      href: "/portal/medical-history",
      available: true,
      rows: conditions.map((c) => ({
        id: c.id,
        title: c.condition_name,
        source: c.source,
        verificationStatus: c.verification_status,
        recordedDate: c.diagnosis_date ?? c.created_at.slice(0, 10),
        hasSupportingDocument: linkedConditionIds.has(c.id),
        itemHref: `/portal/medical-history?conditionId=${encodeURIComponent(c.id)}`,
      })),
    });

    processModule({
      module: "allergies",
      label: "Allergies & Reactions",
      href: "/portal/allergies",
      available: true,
      rows: allergies.map((a) => ({
        id: a.id,
        title: a.allergen_name,
        source: a.source,
        verificationStatus: a.verification_status,
        recordedDate: a.first_reaction_date ?? a.created_at.slice(0, 10),
        hasSupportingDocument: linkedAllergyIds.has(a.id),
        itemHref: `/portal/allergies?allergyId=${encodeURIComponent(a.id)}`,
      })),
    });

    processModule({
      module: "medications",
      label: "Medications",
      href: "/portal/medications",
      available: true,
      rows: medications.map((m) => ({
        id: m.id,
        title: m.medication_name,
        source: m.source,
        verificationStatus: m.verification_status,
        recordedDate: m.start_date ?? m.created_at.slice(0, 10),
        hasSupportingDocument:
          Boolean(m.related_document_id) || linkedMedicationIds.has(m.id),
        itemHref: `/portal/medications?medicationId=${encodeURIComponent(m.id)}`,
      })),
    });

    processModule({
      module: "encounters",
      label: "Visit Records",
      href: "/portal/encounters",
      available: true,
      rows: encounters.map((e) => ({
        id: e.id,
        title: e.title,
        source: e.source,
        verificationStatus: e.verification_status,
        recordedDate: e.encounter_date,
        hasSupportingDocument: linkedEncounterIds.has(e.id),
        itemHref: `/portal/encounters?encounterId=${encodeURIComponent(e.id)}`,
      })),
    });

    processModule({
      module: "measurements",
      label: "Health Measurements",
      href: "/portal/measurements",
      available: measurementsResult.available,
      rows: measurements.map((m) => ({
        id: m.id,
        title: `${m.measurement_label || formatMeasurementType(m.measurement_type)} (${formatMeasurementValueDisplay(m)})`,
        source: m.source,
        verificationStatus: m.verification_status,
        recordedDate: m.measured_at.slice(0, 10),
        hasSupportingDocument: Boolean(m.related_document_id),
        itemHref: `/portal/measurements?measurementId=${encodeURIComponent(m.id)}`,
      })),
    });

    processModule({
      module: "laboratory",
      label: "Lab Results",
      href: "/portal/laboratory",
      available: laboratoryResult.available,
      rows: labResults.map((l) => ({
        id: l.id,
        title: l.test_name,
        source: l.source,
        verificationStatus: l.verification_status,
        recordedDate: l.test_date,
        hasSupportingDocument: Boolean(l.related_document_id),
        itemHref: `/portal/laboratory?labResultId=${encodeURIComponent(l.id)}`,
      })),
    });

    const hasProfileMeasurements =
      profile.height_cm !== null || profile.weight_kg !== null;
    processModule({
      module: "profile_measurements",
      label: "Profile Baseline Measurements",
      href: "/portal/profile",
      available: true,
      rows: hasProfileMeasurements
        ? [
            {
              id: profile.id,
              title: "Baseline Height & Weight Profile Measurements",
              source: profile.measurements_source,
              verificationStatus: profile.measurements_verification_status,
              recordedDate: profile.measurements_recorded_at,
              hasSupportingDocument: false,
              itemHref: "/portal/profile",
            },
          ]
        : [],
    });

    processModule({
      module: "documents",
      label: "Medical Documents",
      href: "/portal/documents",
      available: true,
      rows: documents.map((d) => ({
        id: d.id,
        title: d.title,
        source: d.source,
        verificationStatus: d.verification_status,
        recordedDate: d.document_date ?? d.created_at.slice(0, 10),
        hasSupportingDocument: true,
        itemHref: `/portal/documents?documentId=${encodeURIComponent(d.id)}`,
      })),
    });

    const sortedQueue = queue.sort((a, b) => {
      const priorityRank = (s: VerificationStatus) =>
        s === "requires_reconfirmation" ? 0 : s === "pending_review" ? 1 : 2;
      const rankDiff =
        priorityRank(a.verificationStatus) - priorityRank(b.verificationStatus);
      if (rankDiff !== 0) return rankDiff;
      return (b.recordedDate ?? "").localeCompare(a.recordedDate ?? "");
    });

    const needsVerificationCount =
      unverifiedCount + pendingReviewCount + requiresReconfirmationCount;

    const auditItems = auditRes.ok ? auditRes.data : [];

    return {
      ok: true,
      data: {
        profile,
        totalRecordsCount,
        verifiedCount,
        unverifiedCount,
        pendingReviewCount,
        requiresReconfirmationCount,
        rejectedCount,
        needsVerificationCount,
        linkedToDocumentCount,
        sourceCounts,
        moduleBreakdowns,
        itemsRequiringVerification: sortedQueue.slice(0, 25),
        recentTrustAuditItems: auditItems,
        clinicianVerificationAvailable: false,
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export const clinicianVerificationCommandSchema = z
  .object({
    entityType: z.enum([
      "medical_condition",
      "allergy",
      "medication",
      "medical_encounter",
      "measurement",
      "laboratory_result",
      "medical_document",
      "patient_profile_measurements",
    ]),
    entityId: z.string().uuid("Select a valid medical record identifier."),
    patientProfileId: z.string().uuid("Select a valid patient profile identifier."),
    nextStatus: verificationStatusSchema,
    verificationNotes: z.string().trim().max(1000).nullish(),
    // Explicitly inspected and rejected if supplied by browser payloads:
    actorRole: z.unknown().optional(),
    verifiedBy: z.unknown().optional(),
  })
  .strict();

export type ClinicianVerificationEntityType = Exclude<
  AuditEntityType,
  "family_medical_history" | "medical_procedure" | "immunization"
>;

export interface ClinicianVerificationResult {
  entityType: ClinicianVerificationEntityType;
  entityId: string;
  previousStatus: VerificationStatus;
  newStatus: VerificationStatus;
  verifiedBy: string;
  verifiedAt: string;
  verificationNotes: string | null;
}

const VERIFICATION_TABLE_MAP: Record<
  ClinicianVerificationEntityType,
  | "medical_conditions"
  | "patient_allergies"
  | "patient_medications"
  | "medical_encounters"
  | "patient_measurements"
  | "patient_laboratory_results"
  | "medical_documents"
  | "patient_profiles"
> = {
  medical_condition: "medical_conditions",
  allergy: "patient_allergies",
  medication: "patient_medications",
  medical_encounter: "medical_encounters",
  measurement: "patient_measurements",
  laboratory_result: "patient_laboratory_results",
  medical_document: "medical_documents",
  patient_profile_measurements: "patient_profiles",
};

/**
 * Protected clinician verification operation boundary.
 * Always verifies clinician authority from server-side session credentials alone,
 * rejects browser-supplied role/verifier claims, and refuses patient self-verification.
 */
export async function performClinicianVerificationMutation(
  supabase: TypedSupabaseClient,
  serverSessionContext: {
    authenticatedUserId: string | null;
    emailVerified: boolean;
    serverRole?: string | null;
    isVerifiedClinician?: boolean;
  },
  rawPayload: Record<string, unknown>
): Promise<DbResult<ClinicianVerificationResult>> {
  const authority = assertClinicianVerificationAuthority({
    authenticatedUserId: serverSessionContext.authenticatedUserId,
    emailVerified: serverSessionContext.emailVerified,
    serverRole: serverSessionContext.serverRole,
    isVerifiedClinician: serverSessionContext.isVerifiedClinician,
    clientSuppliedRole: rawPayload.actorRole,
    clientSuppliedVerifierId: rawPayload.verifiedBy,
  });

  if (!authority.ok) {
    return {
      ok: false,
      error: {
        code: authority.code === "authentication_failure" ? "unauthorized" : "unauthorized",
        message: authority.message,
      },
    };
  }

  const parsed = clinicianVerificationCommandSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          parsed.error.issues[0]?.message ??
          "Invalid verification payload provided.",
      },
    };
  }

  const { entityType, entityId, patientProfileId, nextStatus, verificationNotes } =
    parsed.data;
  const tableName =
    VERIFICATION_TABLE_MAP[entityType as ClinicianVerificationEntityType];

  try {
    const existingRowRes =
      tableName === "patient_profiles"
        ? await supabase
            .from("patient_profiles")
            .select("id, user_id, measurements_verification_status")
            .eq("id", patientProfileId)
            .maybeSingle()
        : await supabase
            .from(tableName)
            .select("id, patient_id, verification_status")
            .eq("id", entityId)
            .eq("patient_id", patientProfileId)
            .maybeSingle();

    if (existingRowRes.error) {
      return { ok: false, error: mapDatabaseError(existingRowRes.error) };
    }

    if (!existingRowRes.data) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Target patient medical record could not be found.",
        },
      };
    }

    // Prevent self-verification even if an authorized clinician also holds a patient profile.
    if (tableName === "patient_profiles") {
      const prof = existingRowRes.data as {
        id: string;
        user_id: string;
        measurements_verification_status: VerificationStatus;
      };
      if (prof.user_id === authority.clinicianUserId) {
        return {
          ok: false,
          error: {
            code: "unauthorized",
            message: "Clinicians cannot verify their own patient records.",
          },
        };
      }
    } else {
      const ownerRes = await supabase
        .from("patient_profiles")
        .select("user_id")
        .eq("id", patientProfileId)
        .maybeSingle();

      if (ownerRes.error) {
        return { ok: false, error: mapDatabaseError(ownerRes.error) };
      }
      if (!ownerRes.data || ownerRes.data.user_id === authority.clinicianUserId) {
        return {
          ok: false,
          error: {
            code: "unauthorized",
            message:
              "Self-verification of your own patient medical record is prohibited.",
          },
        };
      }
    }

    const currentStatus =
      tableName === "patient_profiles"
        ? normalizeVerificationStatus(
            (
              existingRowRes.data as {
                measurements_verification_status: VerificationStatus;
              }
            ).measurements_verification_status
          )
        : normalizeVerificationStatus(
            (existingRowRes.data as { verification_status: VerificationStatus })
              .verification_status
          );

    const transition = validateClinicianVerificationTransition({
      currentStatus,
      nextStatus,
      notes: verificationNotes,
    });

    if (!transition.ok) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: transition.message,
        },
      };
    }

    const verifiedAt = new Date().toISOString();

    if (tableName === "patient_profiles") {
      const { error } = await supabase
        .from("patient_profiles")
        .update({
          measurements_verification_status: transition.nextStatus,
          measurements_verified_by: authority.clinicianUserId,
          measurements_verified_at: verifiedAt,
          measurements_verification_notes: transition.notes,
        })
        .eq("id", patientProfileId);

      if (error) {
        return { ok: false, error: mapDatabaseError(error) };
      }
    } else {
      type VerificationUpdateClient = {
        from: (t: string) => {
          update: (values: {
            verification_status: VerificationStatus;
            verified_by: string;
            verified_at: string;
            verification_notes: string | null;
          }) => {
            eq: (
              col: string,
              val: string
            ) => {
              eq: (
                col2: string,
                val2: string
              ) => Promise<{ error: unknown }>;
            };
          };
        };
      };

      const { error } = await (supabase as unknown as VerificationUpdateClient)
        .from(tableName)
        .update({
          verification_status: transition.nextStatus,
          verified_by: authority.clinicianUserId,
          verified_at: verifiedAt,
          verification_notes: transition.notes,
        })
        .eq("id", entityId)
        .eq("patient_id", patientProfileId);

      if (error) {
        return { ok: false, error: mapDatabaseError(error) };
      }
    }

    return {
      ok: true,
      data: {
        entityType: entityType as ClinicianVerificationEntityType,
        entityId,
        previousStatus: currentStatus,
        newStatus: transition.nextStatus,
        verifiedBy: authority.clinicianUserId,
        verifiedAt,
        verificationNotes: transition.notes,
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
