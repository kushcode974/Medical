import { z } from "zod";
import type {
  AuditActorRole,
  AuditEntityType,
  AuditEventType,
  PatientSelectableRecordSource,
  RecordSource,
  VerificationStatus,
} from "@/types/database";

export const RECORD_SOURCES = [
  "patient_reported",
  "clinician_reported",
  "imported_document",
  "laboratory_report",
  "hospital_record",
  "external_system",
  "system_generated",
  "unknown",
] as const satisfies readonly RecordSource[];

export const PATIENT_SELECTABLE_RECORD_SOURCES = [
  "patient_reported",
  "unknown",
] as const satisfies readonly PatientSelectableRecordSource[];

export const VERIFICATION_STATUSES = [
  "unverified",
  "pending_review",
  "verified",
  "rejected",
  "requires_reconfirmation",
] as const satisfies readonly VerificationStatus[];

export const PATIENT_MODIFIABLE_VERIFICATION_STATUSES = [
  "unverified",
  "pending_review",
] as const satisfies readonly VerificationStatus[];

export const AUDIT_ENTITY_TYPES = [
  "patient_profile_measurements",
  "medical_condition",
  "family_medical_history",
  "medical_document",
  "allergy",
  "medication",
  "medical_encounter",
  "laboratory_result",
  "measurement",
  "medical_procedure",
  "immunization",
] as const satisfies readonly AuditEntityType[];

export const AUDIT_EVENT_TYPES = [
  "created",
  "updated",
  "status_changed",
  "source_changed",
  "verification_changed",
  "deleted",
  "archived",
] as const satisfies readonly AuditEventType[];

export const AUDIT_ACTOR_ROLES = [
  "patient",
  "clinician",
  "system",
  "external",
] as const satisfies readonly AuditActorRole[];

export interface RecordSourceOption {
  value: RecordSource;
  label: string;
  description: string;
  patientSelectable: boolean;
}

export const RECORD_SOURCE_OPTIONS: readonly RecordSourceOption[] = [
  {
    value: "patient_reported",
    label: "Patient Reported",
    description: "Entered directly by the patient.",
    patientSelectable: true,
  },
  {
    value: "laboratory_report",
    label: "Laboratory Report",
    description: "Obtained from a diagnostic or pathology laboratory report.",
    patientSelectable: false,
  },
  {
    value: "hospital_record",
    label: "Hospital Record",
    description: "Obtained from an inpatient, clinic, or discharge summary.",
    patientSelectable: false,
  },
  {
    value: "imported_document",
    label: "Imported Document",
    description: "Extracted or uploaded from a personal health document.",
    patientSelectable: false,
  },
  {
    value: "external_system",
    label: "External System",
    description: "Received from an external healthcare system or portal.",
    patientSelectable: false,
  },
  {
    value: "clinician_reported",
    label: "Clinician Reported",
    description: "Recorded directly by a licensed healthcare clinician.",
    patientSelectable: false,
  },
  {
    value: "system_generated",
    label: "System Generated",
    description: "Automatically derived or created by MedPass services.",
    patientSelectable: false,
  },
  {
    value: "unknown",
    label: "Unknown",
    description: "Original source was not specified or cannot be confirmed.",
    patientSelectable: true,
  },
];

export const PATIENT_SELECTABLE_SOURCE_OPTIONS = RECORD_SOURCE_OPTIONS.filter(
  (option) => option.patientSelectable
);

export const recordSourceSchema = z.enum(RECORD_SOURCES, {
  message: "Select a valid record source classification.",
});

export const patientSelectableSourceSchema = z.enum(
  PATIENT_SELECTABLE_RECORD_SOURCES,
  {
    message:
      "Patients may only assign Patient Reported or Unknown as record source.",
  }
);

export const verificationStatusSchema = z.enum(VERIFICATION_STATUSES, {
  message: "Invalid verification status.",
});

export interface RecordProvenanceMetadata {
  source: RecordSource;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
}

/**
 * Normalizes stored or legacy record sources cleanly without ever turning
 * patient/imported records into verified records or losing unknown provenance.
 */
export function normalizeRecordSource(
  rawSource: string | null | undefined
): RecordSource {
  if (!rawSource) {
    return "unknown";
  }
  if (rawSource === "clinician_verified") {
    return "clinician_reported";
  }
  const match = RECORD_SOURCES.find((src) => src === rawSource);
  return match ?? "unknown";
}

export function normalizeVerificationStatus(
  rawStatus: string | null | undefined
): VerificationStatus {
  if (!rawStatus) {
    return "unverified";
  }
  const match = VERIFICATION_STATUSES.find((status) => status === rawStatus);
  return match ?? "unverified";
}

export function isRecordClinicallyVerified(
  verificationStatus: VerificationStatus | null | undefined
): boolean {
  return verificationStatus === "verified";
}

const RESTRICTED_VERIFICATION_KEYS = new Set([
  "verified_by",
  "verifiedBy",
  "verified_at",
  "verifiedAt",
  "verification_notes",
  "verificationNotes",
  "measurements_verified_by",
  "measurementsVerifiedBy",
  "measurements_verified_at",
  "measurementsVerifiedAt",
  "measurements_verification_notes",
  "measurementsVerificationNotes",
]);

const PROTECTED_VERIFICATION_STATES = new Set<string>([
  "verified",
  "rejected",
  "requires_reconfirmation",
]);

/**
 * Shared guard preventing patients from submitting protected verification metadata
 * or claiming clinician/system-only provenance on patient-initiated writes.
 */
export function validatePatientProvenanceInput(
  rawInput: Record<string, unknown>,
  options?: { defaultSource?: PatientSelectableRecordSource }
):
  | {
      ok: true;
      source: PatientSelectableRecordSource;
      verificationStatus: "unverified";
    }
  | {
      ok: false;
      code: "unauthorized" | "validation_error";
      message: string;
    } {
  for (const key of Object.keys(rawInput)) {
    if (RESTRICTED_VERIFICATION_KEYS.has(key) && rawInput[key] != null && rawInput[key] !== "") {
      return {
        ok: false,
        code: "unauthorized",
        message:
          "Patients cannot set clinician verifier identifiers, timestamps, or clinical review notes.",
      };
    }
  }

  const rawVerification =
    rawInput.verification_status ??
    rawInput.verificationStatus ??
    rawInput.measurements_verification_status ??
    rawInput.measurementsVerificationStatus;

  if (
    typeof rawVerification === "string" &&
    rawVerification.trim().length > 0 &&
    PROTECTED_VERIFICATION_STATES.has(rawVerification.trim())
  ) {
    return {
      ok: false,
      code: "unauthorized",
      message:
        "Patients cannot mark their own medical records as verified, rejected, or requiring clinician reconfirmation.",
    };
  }

const RESTRICTED_PATIENT_SOURCES = new Set<string>([
  "clinician_reported",
  "imported_document",
  "laboratory_report",
  "hospital_record",
  "external_system",
  "system_generated",
]);

  const rawSource =
    rawInput.source ??
    rawInput.measurements_source ??
    rawInput.measurementsSource;

  if (typeof rawSource === "string" && rawSource.trim().length > 0) {
    const trimmed = rawSource.trim();
    if (RESTRICTED_PATIENT_SOURCES.has(trimmed)) {
      return {
        ok: false,
        code: "unauthorized",
        message:
          "Patients cannot assign trusted clinical, laboratory, hospital, imported, external-system, or system-generated record sources.",
      };
    }

    const parsedSource = patientSelectableSourceSchema.safeParse(trimmed);
    if (!parsedSource.success) {
      return {
        ok: false,
        code: "validation_error",
        message: parsedSource.error.issues[0]?.message ?? "Invalid record source.",
      };
    }

    return {
      ok: true,
      source: parsedSource.data,
      verificationStatus: "unverified",
    };
  }

  return {
    ok: true,
    source: options?.defaultSource ?? "patient_reported",
    verificationStatus: "unverified",
  };
}

export type PatientMutationClassification =
  | "patient_reported_edit"
  | "imported_record_correction"
  | "clinician_verified_or_reported_edit"
  | "entered_in_error_invalidation";

export type PatientMutationPolicyResult =
  | {
      allowed: true;
      classification: "patient_reported_edit" | "imported_record_correction";
      preservedSource: RecordSource;
    }
  | {
      allowed: false;
      code: "unauthorized" | "constraint_violation";
      classification:
        | "clinician_verified_or_reported_edit"
        | "entered_in_error_invalidation";
      message: string;
    };

const TRUSTED_IMPORTED_SOURCES = new Set<RecordSource>([
  "imported_document",
  "hospital_record",
  "laboratory_report",
  "external_system",
  "system_generated",
]);

/**
 * Evaluates whether an authenticated patient is permitted to edit or delete a clinical record
 * based on existing provenance, verification state, and lifecycle state.
 * Never allows ordinary patient edits or deletes to overwrite clinician-verified or clinician-reported truth.
 */
export function evaluatePatientRecordMutationPolicy(params: {
  existingSource?: string | null;
  existingVerificationStatus?: string | null;
  existingLifecycleStatus?: string | null;
  operation: "edit" | "delete" | "status_change";
}): PatientMutationPolicyResult {
  if (params.existingLifecycleStatus === "entered_in_error") {
    return {
      allowed: false,
      code: "constraint_violation",
      classification: "entered_in_error_invalidation",
      message:
        "Records marked Entered in Error are preserved as immutable historical entries and cannot be modified or deleted.",
    };
  }

  const normalizedSource = normalizeRecordSource(
    params.existingSource ?? "patient_reported"
  );
  const normalizedVerification = normalizeVerificationStatus(
    params.existingVerificationStatus ?? "unverified"
  );

  if (
    normalizedVerification === "verified" ||
    normalizedSource === "clinician_reported"
  ) {
    return {
      allowed: false,
      code: "unauthorized",
      classification: "clinician_verified_or_reported_edit",
      message:
        params.operation === "delete"
          ? "Clinician-verified or clinician-reported records cannot be deleted directly by a patient. Keep them intact or add a separate clarification entry."
          : "Clinician-verified or clinician-reported records cannot be overwritten directly by a patient. Record a separate patient update or request a clinical review instead.",
    };
  }

  if (TRUSTED_IMPORTED_SOURCES.has(normalizedSource)) {
    return {
      allowed: true,
      classification: "imported_record_correction",
      preservedSource: normalizedSource,
    };
  }

  return {
    allowed: true,
    classification: "patient_reported_edit",
    preservedSource: normalizedSource,
  };
}

/**
 * Preserves non-patient clinical/imported provenance across edits instead of overwriting
 * imported/hospital/laboratory provenance with form defaults.
 */
export function resolvePreservedSourceOnUpdate(
  existingSource: string | null | undefined,
  requestedSource: string | null | undefined,
  validatedPatientSource: PatientSelectableRecordSource
): RecordSource {
  const normalizedExisting = normalizeRecordSource(
    existingSource ?? "patient_reported"
  );

  if (
    normalizedExisting === "clinician_reported" ||
    TRUSTED_IMPORTED_SOURCES.has(normalizedExisting)
  ) {
    return normalizedExisting;
  }

  if (typeof requestedSource === "string" && requestedSource.trim().length > 0) {
    return validatedPatientSource;
  }

  return normalizedExisting;
}

export interface ClinicianAuthorityCheckInput {
  authenticatedUserId: string | null;
  emailVerified: boolean;
  serverRole?: string | null;
  isVerifiedClinician?: boolean;
  clientSuppliedRole?: unknown;
  clientSuppliedVerifierId?: unknown;
}

export type ClinicianAuthorityCheckResult =
  | {
      ok: true;
      clinicianUserId: string;
    }
  | {
      ok: false;
      code: "authentication_failure" | "unauthorized";
      message: string;
    };

/**
 * Strict fail-closed server authorization boundary for clinician verification operations.
 * Rejects unauthenticated users, patient accounts, and any browser-supplied role or verifier claims.
 */
export function assertClinicianVerificationAuthority(
  input: ClinicianAuthorityCheckInput
): ClinicianAuthorityCheckResult {
  if (
    input.clientSuppliedRole !== undefined ||
    input.clientSuppliedVerifierId !== undefined
  ) {
    return {
      ok: false,
      code: "unauthorized",
      message:
        "Clinician role and verifier identity cannot be supplied by the client browser.",
    };
  }

  if (!input.authenticatedUserId || !input.emailVerified) {
    return {
      ok: false,
      code: "authentication_failure",
      message:
        "A verified authenticated session is required for clinical verification actions.",
    };
  }

  if (input.serverRole !== "clinician" || input.isVerifiedClinician !== true) {
    return {
      ok: false,
      code: "unauthorized",
      message:
        "Clinician verification requires an authorized clinician account and dedicated server-side clinical verification workflow. Patient accounts have read-only verification access.",
    };
  }

  return {
    ok: true,
    clinicianUserId: input.authenticatedUserId,
  };
}

export function validateClinicianVerificationTransition(params: {
  currentStatus: VerificationStatus;
  nextStatus: VerificationStatus;
  notes?: string | null;
}):
  | { ok: true; nextStatus: VerificationStatus; notes: string | null }
  | { ok: false; message: string } {
  const trimmedNotes = params.notes?.trim() || null;

  if (params.currentStatus === params.nextStatus) {
    return {
      ok: false,
      message: `Record is already marked as ${params.nextStatus.replace(/_/g, " ")}.`,
    };
  }

  if (
    (params.nextStatus === "rejected" ||
      params.nextStatus === "requires_reconfirmation") &&
    !trimmedNotes
  ) {
    return {
      ok: false,
      message:
        "A clinical review note explaining why verification was rejected or invalidated is required.",
    };
  }

  if (
    params.currentStatus === "verified" &&
    params.nextStatus !== "requires_reconfirmation" &&
    params.nextStatus !== "rejected"
  ) {
    return {
      ok: false,
      message:
        "Verified records can only transition to requires_reconfirmation or rejected with traceable review notes.",
    };
  }

  return {
    ok: true,
    nextStatus: params.nextStatus,
    notes: trimmedNotes,
  };
}
