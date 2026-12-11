import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import { isValidPastOrTodayDate } from "@/lib/validations/onboarding";
import type {
  EncounterConditionRelationshipType,
  EncounterMedicationChangeType,
  EncounterStatus,
  EncounterType,
  MedicationStatus,
} from "@/types/database";

export const ENCOUNTER_TYPES = [
  "clinic_consultation",
  "doctor_visit",
  "follow_up",
  "hospital_admission",
  "hospital_discharge",
  "emergency_visit",
  "diagnostic_investigation",
  "laboratory_visit",
  "surgical_procedure",
  "telehealth_visit",
  "patient_reported_event",
  "other",
] as const satisfies readonly EncounterType[];

export const ENCOUNTER_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "cancelled",
  "archived",
  "entered_in_error",
] as const satisfies readonly EncounterStatus[];

export const ENCOUNTER_EDITABLE_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "cancelled",
] as const satisfies readonly EncounterStatus[];

export const ENCOUNTER_CONDITION_RELATIONSHIP_TYPES = [
  "primary_diagnosis",
  "secondary_diagnosis",
  "addressed",
  "ruled_out",
  "complication",
  "symptom_presentation",
  "monitoring",
  "follow_up",
] as const satisfies readonly EncounterConditionRelationshipType[];

export const ENCOUNTER_MEDICATION_CLINICAL_CHANGE_TYPES = [
  "started",
  "prescribed",
  "reviewed",
  "continued",
  "dosage_changed",
  "held",
  "resumed",
  "completed",
  "discontinued",
] as const satisfies readonly EncounterMedicationChangeType[];

export const ENCOUNTER_MEDICATION_ALL_CHANGE_TYPES = [
  ...ENCOUNTER_MEDICATION_CLINICAL_CHANGE_TYPES,
  "corrected",
  "entered_in_error",
] as const satisfies readonly EncounterMedicationChangeType[];

export const ENCOUNTER_MEDICATION_STATUS_SNAPSHOTS = [
  "prescribed",
  "active",
  "modified",
  "on_hold",
  "completed",
  "discontinued",
] as const satisfies readonly MedicationStatus[];

export const ENCOUNTER_TYPE_OPTIONS: ReadonlyArray<{
  value: EncounterType;
  label: string;
}> = [
  { value: "clinic_consultation", label: "Clinic Consultation" },
  { value: "doctor_visit", label: "Doctor Visit" },
  { value: "follow_up", label: "Follow-up Visit" },
  { value: "hospital_admission", label: "Hospital Admission" },
  { value: "hospital_discharge", label: "Hospital Discharge" },
  { value: "emergency_visit", label: "Emergency Visit" },
  { value: "diagnostic_investigation", label: "Diagnostic Investigation" },
  { value: "laboratory_visit", label: "Laboratory Visit" },
  { value: "surgical_procedure", label: "Surgical Procedure" },
  { value: "telehealth_visit", label: "Telehealth Visit" },
  { value: "patient_reported_event", label: "Patient-Reported Event" },
  { value: "other", label: "Other Encounter" },
];

export const ENCOUNTER_STATUS_OPTIONS: ReadonlyArray<{
  value: EncounterStatus;
  label: string;
}> = [
  { value: "completed", label: "Completed" },
  { value: "in_progress", label: "In Progress" },
  { value: "planned", label: "Planned" },
  { value: "cancelled", label: "Cancelled" },
  { value: "archived", label: "Archived" },
  { value: "entered_in_error", label: "Entered in Error" },
];

export const ENCOUNTER_CONDITION_RELATIONSHIP_OPTIONS: ReadonlyArray<{
  value: EncounterConditionRelationshipType;
  label: string;
}> = [
  { value: "addressed", label: "Addressed During Visit" },
  { value: "primary_diagnosis", label: "Primary Diagnosis" },
  { value: "secondary_diagnosis", label: "Secondary Diagnosis" },
  { value: "symptom_presentation", label: "Symptom Presentation" },
  { value: "monitoring", label: "Monitoring" },
  { value: "follow_up", label: "Follow-up" },
  { value: "complication", label: "Complication" },
  { value: "ruled_out", label: "Ruled Out" },
];

export const ENCOUNTER_MEDICATION_CHANGE_OPTIONS: ReadonlyArray<{
  value: (typeof ENCOUNTER_MEDICATION_CLINICAL_CHANGE_TYPES)[number];
  label: string;
}> = [
  { value: "started", label: "Started" },
  { value: "prescribed", label: "Prescribed" },
  { value: "reviewed", label: "Reviewed" },
  { value: "continued", label: "Continued" },
  { value: "dosage_changed", label: "Dosage Changed" },
  { value: "held", label: "Placed on Hold" },
  { value: "resumed", label: "Resumed" },
  { value: "completed", label: "Completed" },
  { value: "discontinued", label: "Discontinued" },
];

export const encounterSortOptions = [
  "date_desc",
  "date_asc",
  "updated_desc",
  "title_asc",
] as const;

export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) {
    return false;
  }
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return false;
  }
  const minDate = new Date(Date.UTC(1900, 0, 1));
  const maxPlanned = new Date(Date.UTC(2100, 11, 31));
  return parsed >= minDate && parsed <= maxPlanned;
}

function optionalNullableTextSchema(
  minLen: number,
  maxLen: number,
  label: string
) {
  return z
    .string()
    .trim()
    .max(maxLen, `${label} must be ${maxLen} characters or fewer.`)
    .nullish()
    .transform((val) => {
      if (typeof val !== "string") {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || val.length >= minLen, {
      message: `${label} must be at least ${minLen} characters when provided.`,
    });
}

function optionalDateSchema(label: string) {
  return z
    .string()
    .trim()
    .nullish()
    .transform((val) => {
      if (typeof val !== "string") {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === null || isValidCalendarDate(val), {
      message: `${label} must be a valid calendar date after 1900-01-01.`,
    });
}

const encounterBaseFields = {
  encounterType: z.enum(ENCOUNTER_TYPES, {
    message: "Select an encounter type.",
  }),
  title: z
    .string()
    .trim()
    .min(2, "Enter an encounter title (at least 2 characters).")
    .max(160, "Encounter title must be 160 characters or fewer."),
  encounterDate: z
    .string()
    .trim()
    .min(1, "Enter the encounter date.")
    .refine(isValidCalendarDate, {
      message: "Enter a valid encounter date (YYYY-MM-DD, 1900-01-01 or later).",
    }),
  encounterEndDate: optionalDateSchema("Encounter end date"),
  admissionDate: optionalDateSchema("Admission date"),
  dischargeDate: optionalDateSchema("Discharge date"),
  status: z.enum(ENCOUNTER_STATUSES, {
    message: "Select an encounter status.",
  }),
  facilityName: optionalNullableTextSchema(2, 160, "Facility or hospital name"),
  department: optionalNullableTextSchema(2, 120, "Department or clinic"),
  clinicianName: optionalNullableTextSchema(2, 120, "Clinician name"),
  clinicianSpecialty: optionalNullableTextSchema(
    2,
    120,
    "Clinician specialty"
  ),
  reasonForVisit: optionalNullableTextSchema(1, 500, "Reason for visit"),
  chiefComplaint: optionalNullableTextSchema(1, 500, "Chief complaint"),
  symptoms: optionalNullableTextSchema(1, 1000, "Symptoms"),
  clinicalSummary: optionalNullableTextSchema(1, 4000, "Clinical summary"),
  treatmentSummary: optionalNullableTextSchema(1, 2000, "Treatment summary"),
  outcomeNotes: optionalNullableTextSchema(1, 2000, "Outcome notes"),
  followUpInstructions: optionalNullableTextSchema(
    1,
    2000,
    "Follow-up instructions"
  ),
  followUpDate: optionalDateSchema("Follow-up date"),
  patientNotes: optionalNullableTextSchema(1, 2000, "Patient notes"),
  source: patientSelectableSourceSchema.optional(),
  sourceDetails: optionalNullableTextSchema(1, 500, "Source details"),
};

function applyEncounterDateConsistencyChecks(
  data: {
    status: EncounterStatus;
    encounterDate: string;
    encounterEndDate: string | null;
    admissionDate: string | null;
    dischargeDate: string | null;
    followUpDate: string | null;
  },
  ctx: z.RefinementCtx
) {
  const allowsFutureVisitDate = data.status === "planned";

  if (!allowsFutureVisitDate && !isValidPastOrTodayDate(data.encounterDate)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["encounterDate"],
      message:
        "Encounter date cannot be in the future unless the encounter status is Planned.",
    });
  }

  if (
    !allowsFutureVisitDate &&
    data.encounterEndDate &&
    !isValidPastOrTodayDate(data.encounterEndDate)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["encounterEndDate"],
      message:
        "Encounter end date cannot be in the future unless the encounter status is Planned.",
    });
  }

  if (
    !allowsFutureVisitDate &&
    data.admissionDate &&
    !isValidPastOrTodayDate(data.admissionDate)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["admissionDate"],
      message:
        "Admission date cannot be in the future unless the encounter status is Planned.",
    });
  }

  if (
    !allowsFutureVisitDate &&
    data.dischargeDate &&
    !isValidPastOrTodayDate(data.dischargeDate)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dischargeDate"],
      message:
        "Discharge date cannot be in the future unless the encounter status is Planned.",
    });
  }

  if (data.encounterEndDate && data.encounterEndDate < data.encounterDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["encounterEndDate"],
      message: "Encounter end date cannot be earlier than the encounter start date.",
    });
  }

  if (
    data.admissionDate &&
    data.dischargeDate &&
    data.dischargeDate < data.admissionDate
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dischargeDate"],
      message: "Discharge date cannot be earlier than admission date.",
    });
  }

  if (data.dischargeDate && data.encounterDate > data.dischargeDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["encounterDate"],
      message: "Encounter start date cannot be later than discharge date.",
    });
  }

  if (
    data.encounterEndDate &&
    data.admissionDate &&
    data.encounterEndDate < data.admissionDate
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["encounterEndDate"],
      message: "Encounter end date cannot be earlier than admission date.",
    });
  }

  if (
    data.encounterEndDate &&
    data.dischargeDate &&
    data.encounterEndDate < data.dischargeDate
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["encounterEndDate"],
      message: "Encounter end date cannot be earlier than discharge date.",
    });
  }

  if (data.followUpDate && data.followUpDate < data.encounterDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["followUpDate"],
      message: "Follow-up date cannot be earlier than the encounter date.",
    });
  }
}

export const encounterCreateSchema = z
  .object(encounterBaseFields)
  .superRefine(applyEncounterDateConsistencyChecks);

export const encounterUpdateSchema = z
  .object(encounterBaseFields)
  .superRefine(applyEncounterDateConsistencyChecks);

export type ValidatedEncounterInput = z.infer<typeof encounterCreateSchema>;

export const encounterStatusTransitionSchema = z.object({
  status: z.enum(["archived", "entered_in_error", "completed", "cancelled"], {
    message: "Select a valid encounter lifecycle status.",
  }),
});

export const encounterConditionLinkSchema = z.object({
  encounterId: z.string().uuid("Select a valid medical encounter."),
  conditionId: z.string().uuid("Select a valid medical condition."),
  relationshipType: z.enum(ENCOUNTER_CONDITION_RELATIONSHIP_TYPES, {
    message: "Select a condition relationship type.",
  }),
  clinicalNotes: optionalNullableTextSchema(1, 1000, "Clinical link notes"),
});

export type ValidatedEncounterConditionLinkInput = z.infer<
  typeof encounterConditionLinkSchema
>;

export const encounterMedicationEventCreateSchema = z.object({
  encounterId: z.string().uuid("Select a valid medical encounter."),
  medicationId: z.string().uuid("Select a valid medication record."),
  changeType: z.enum(ENCOUNTER_MEDICATION_CLINICAL_CHANGE_TYPES, {
    message: "Select a medication change action.",
  }),
  dosageSnapshot: optionalNullableTextSchema(1, 160, "Dosage at encounter"),
  frequencySnapshot: optionalNullableTextSchema(1, 160, "Frequency at encounter"),
  routeSnapshot: optionalNullableTextSchema(1, 120, "Route at encounter"),
  statusSnapshot: z
    .union([
      z.string().trim().length(0),
      z.enum(ENCOUNTER_MEDICATION_STATUS_SNAPSHOTS),
    ])
    .nullish()
    .transform((val) =>
      typeof val === "string" && val.length > 0
        ? (val as MedicationStatus)
        : null
    ),
  changeNotes: optionalNullableTextSchema(1, 1000, "Change notes"),
  eventAt: z
    .string()
    .trim()
    .min(1, "Enter the event date/time.")
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Enter a valid event timestamp.",
    }),
  source: patientSelectableSourceSchema.optional(),
  sourceDetails: optionalNullableTextSchema(1, 500, "Source details"),
});

export type ValidatedEncounterMedicationEventInput = z.infer<
  typeof encounterMedicationEventCreateSchema
>;

export const encounterMedicationCorrectionSchema = z.object({
  encounterId: z.string().uuid("Select a valid medical encounter."),
  medicationId: z.string().uuid("Select a valid medication record."),
  supersedesEventId: z.string().uuid("Select the target medication event."),
  correctionKind: z.enum(["corrected", "entered_in_error"], {
    message: "Choose Corrected or Entered in Error.",
  }),
  dosageSnapshot: optionalNullableTextSchema(1, 160, "Corrected dosage"),
  frequencySnapshot: optionalNullableTextSchema(1, 160, "Corrected frequency"),
  routeSnapshot: optionalNullableTextSchema(1, 120, "Corrected route"),
  statusSnapshot: z
    .union([
      z.string().trim().length(0),
      z.enum(ENCOUNTER_MEDICATION_STATUS_SNAPSHOTS),
    ])
    .nullish()
    .transform((val) =>
      typeof val === "string" && val.length > 0
        ? (val as MedicationStatus)
        : null
    ),
  changeNotes: z
    .string()
    .trim()
    .min(2, "Provide a clear reason for this correction or error retraction.")
    .max(1000, "Correction notes must be 1000 characters or fewer."),
  eventAt: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : new Date().toISOString()))
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Enter a valid event timestamp.",
    }),
  source: patientSelectableSourceSchema.optional(),
});

export type ValidatedEncounterMedicationCorrectionInput = z.infer<
  typeof encounterMedicationCorrectionSchema
>;

export const encounterFilterSchema = z.object({
  query: z
    .string()
    .trim()
    .max(120, "Search query must be 120 characters or fewer.")
    .optional()
    .default(""),
  status: z
    .union([z.literal("all"), z.enum(ENCOUNTER_STATUSES)])
    .optional()
    .default("all"),
  encounterType: z
    .union([z.literal("all"), z.enum(ENCOUNTER_TYPES)])
    .optional()
    .default("all"),
  includeArchived: z.boolean().optional().default(false),
  sortBy: z.enum(encounterSortOptions).optional().default("date_desc"),
});

export type EncounterFilterInput = z.infer<typeof encounterFilterSchema>;
