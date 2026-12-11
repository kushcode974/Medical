import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import { isValidPastOrTodayDate } from "@/lib/validations/onboarding";
import type {
  MedicationCategory,
  MedicationRoute,
  MedicationStatus,
  MedicationType,
} from "@/types/database";

export const MEDICATION_CATEGORIES = [
  "cardiovascular",
  "endocrine_metabolic",
  "respiratory",
  "gastrointestinal",
  "neurological",
  "mental_health",
  "anti_infective",
  "pain_anti_inflammatory",
  "allergy_immunology",
  "hematology",
  "dermatological",
  "vitamins_supplements",
  "other",
] as const;

export const MEDICATION_TYPES = [
  "prescription",
  "over_the_counter",
  "supplement",
  "other",
] as const;

export const MEDICATION_ROUTES = [
  "oral",
  "sublingual",
  "topical",
  "inhaled",
  "intravenous",
  "intramuscular",
  "subcutaneous",
  "ophthalmic",
  "otic",
  "nasal",
  "rectal",
  "transdermal",
  "other",
] as const;

export const MEDICATION_STATUSES = [
  "active",
  "prescribed",
  "on_hold",
  "modified",
  "completed",
  "discontinued",
] as const;

export const MEDICATION_CATEGORY_OPTIONS: ReadonlyArray<{
  value: MedicationCategory;
  label: string;
}> = [
  { value: "cardiovascular", label: "Cardiovascular" },
  { value: "endocrine_metabolic", label: "Endocrine / Metabolic" },
  { value: "respiratory", label: "Respiratory" },
  { value: "gastrointestinal", label: "Gastrointestinal" },
  { value: "neurological", label: "Neurological" },
  { value: "mental_health", label: "Mental Health" },
  { value: "anti_infective", label: "Anti-Infective" },
  { value: "pain_anti_inflammatory", label: "Pain & Anti-Inflammatory" },
  { value: "allergy_immunology", label: "Allergy & Immunology" },
  { value: "hematology", label: "Hematology" },
  { value: "dermatological", label: "Dermatological" },
  { value: "vitamins_supplements", label: "Vitamins & Supplements" },
  { value: "other", label: "Other" },
];

export const MEDICATION_TYPE_OPTIONS: ReadonlyArray<{
  value: MedicationType;
  label: string;
}> = [
  { value: "prescription", label: "Prescription" },
  { value: "over_the_counter", label: "Over-the-Counter" },
  { value: "supplement", label: "Supplement" },
  { value: "other", label: "Other" },
];

export const MEDICATION_ROUTE_OPTIONS: ReadonlyArray<{
  value: MedicationRoute;
  label: string;
}> = [
  { value: "oral", label: "Oral" },
  { value: "sublingual", label: "Sublingual" },
  { value: "topical", label: "Topical" },
  { value: "inhaled", label: "Inhaled" },
  { value: "intravenous", label: "Intravenous (IV)" },
  { value: "intramuscular", label: "Intramuscular (IM)" },
  { value: "subcutaneous", label: "Subcutaneous" },
  { value: "ophthalmic", label: "Ophthalmic" },
  { value: "otic", label: "Otic" },
  { value: "nasal", label: "Nasal" },
  { value: "rectal", label: "Rectal" },
  { value: "transdermal", label: "Transdermal" },
  { value: "other", label: "Other" },
];

export const MEDICATION_STATUS_OPTIONS: ReadonlyArray<{
  value: MedicationStatus;
  label: string;
  description: string;
}> = [
  {
    value: "active",
    label: "Active",
    description: "Currently taking as recorded.",
  },
  {
    value: "prescribed",
    label: "Prescribed",
    description: "Prescribed or planned; not yet started or awaiting start.",
  },
  {
    value: "modified",
    label: "Modified",
    description: "Dosage, frequency, or instructions were changed.",
  },
  {
    value: "on_hold",
    label: "On Hold",
    description: "Temporarily paused pending clinician guidance or review.",
  },
  {
    value: "completed",
    label: "Completed",
    description: "Finished the planned course as intended.",
  },
  {
    value: "discontinued",
    label: "Discontinued",
    description: "Stopped before completion or permanently stopped.",
  },
];

export const STRENGTH_UNIT_SUGGESTIONS = [
  "mg",
  "mcg",
  "g",
  "mL",
  "mg/mL",
  "IU",
  "%",
  "units",
  "puff",
  "drop",
] as const;

export const DOSAGE_UNIT_SUGGESTIONS = [
  "tablet",
  "capsule",
  "mL",
  "puff",
  "drop",
  "patch",
  "injection",
  "sachet",
  "unit",
] as const;

export const PATIENT_ALLOWED_MEDICATION_TRANSITIONS: Record<
  MedicationStatus,
  readonly MedicationStatus[]
> = {
  prescribed: ["prescribed", "active", "modified", "on_hold", "discontinued", "completed"],
  active: ["active", "modified", "on_hold", "discontinued", "completed"],
  modified: ["modified", "active", "on_hold", "discontinued", "completed"],
  on_hold: ["on_hold", "active", "modified", "discontinued", "completed"],
  completed: ["completed"],
  discontinued: ["discontinued"],
};

export function isAllowedMedicationTransition(
  fromStatus: MedicationStatus,
  toStatus: MedicationStatus
): boolean {
  return PATIENT_ALLOWED_MEDICATION_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export function getAllowedMedicationNextStatuses(
  fromStatus: MedicationStatus
): readonly MedicationStatus[] {
  return PATIENT_ALLOWED_MEDICATION_TRANSITIONS[fromStatus] ?? [fromStatus];
}

function optionalNullableText(maxLen: number, label: string) {
  return z
    .string()
    .max(maxLen, `${label} must be ${maxLen} characters or fewer.`)
    .nullish()
    .transform((val) => {
      if (!val) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    });
}

function optionalDateInput(label: string) {
  return z
    .string()
    .trim()
    .nullish()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || isValidPastOrTodayDate(val), {
      message: `${label} must be a valid date on or after 1900-01-01 and cannot be in the future.`,
    });
}

function optionalUuidInput(message: string) {
  return z
    .union([z.string().trim().length(0), z.string().trim().uuid(message)])
    .nullish()
    .transform((val) => (typeof val === "string" && val.length > 0 ? val : null));
}

const optionalRouteSchema = z
  .union([z.literal(""), z.enum(MEDICATION_ROUTES)])
  .nullish()
  .transform((val) => (val && val.length > 0 ? (val as MedicationRoute) : null));

const medicationBaseFields = {
  medicationName: z
    .string()
    .trim()
    .min(2, "Enter a medication name (at least 2 characters).")
    .max(160, "Medication name must be 160 characters or fewer."),
  genericName: optionalNullableText(160, "Generic name"),
  brandName: optionalNullableText(160, "Brand name"),
  medicationCategory: z.enum(MEDICATION_CATEGORIES).default("other"),
  medicationType: z.enum(MEDICATION_TYPES).default("prescription"),
  strength: optionalNullableText(40, "Strength"),
  strengthUnit: optionalNullableText(40, "Strength unit"),
  dosageAmount: optionalNullableText(40, "Dosage amount"),
  dosageUnit: optionalNullableText(40, "Dosage unit"),
  route: optionalRouteSchema,
  frequency: optionalNullableText(120, "Frequency"),
  instructions: optionalNullableText(500, "Instructions"),
  administrationNotes: optionalNullableText(1000, "Administration notes"),
  startDate: optionalDateInput("Start date"),
  endDate: optionalDateInput("End date"),
  adherenceNotes: optionalNullableText(1000, "Adherence notes"),
  relatedConditionId: optionalUuidInput("Select a valid linked medical condition."),
  relatedDocumentId: optionalUuidInput("Select a valid linked medical document."),
  indication: optionalNullableText(240, "Indication / reason for use"),
  prescribingClinician: optionalNullableText(160, "Prescribing clinician"),
  prescribingOrganization: optionalNullableText(160, "Hospital or pharmacy"),
  status: z.enum(MEDICATION_STATUSES).default("active"),
  discontinuationReason: optionalNullableText(500, "Discontinuation reason"),
  source: patientSelectableSourceSchema.optional(),
};

function refineMedicationCrossFields<
  T extends {
    startDate: string | null;
    endDate: string | null;
    status: MedicationStatus;
    discontinuationReason: string | null;
  },
>(data: T, ctx: z.RefinementCtx) {
  if (data.startDate && data.endDate && data.endDate < data.startDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endDate"],
      message: "End date cannot be earlier than the start date.",
    });
  }
  if (
    data.status === "discontinued" &&
    data.discontinuationReason &&
    data.discontinuationReason.length > 500
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["discontinuationReason"],
      message: "Discontinuation reason must be 500 characters or fewer.",
    });
  }
}

export const medicationCreateSchema = z
  .object(medicationBaseFields)
  .strict()
  .superRefine(refineMedicationCrossFields);

export const medicationUpdateSchema = z
  .object(medicationBaseFields)
  .strict()
  .superRefine(refineMedicationCrossFields);

export const medicationStatusChangeSchema = z
  .object({
    status: z.enum(MEDICATION_STATUSES),
    effectiveDate: optionalDateInput("Action date").optional().default(null),
    endDate: optionalDateInput("End date"),
    actionNote: optionalNullableText(500, "Lifecycle note").optional().default(null),
    discontinuationReason: optionalNullableText(500, "Discontinuation reason"),
  })
  .strict();

export type ValidatedMedicationStatusChangeInput = z.output<
  typeof medicationStatusChangeSchema
>;

export const medicationSortOptions = [
  "updated_desc",
  "start_date_desc",
  "name_asc",
] as const;

export const medicationFilterSchema = z.object({
  query: z
    .string()
    .trim()
    .max(120, "Search query must be 120 characters or fewer.")
    .optional()
    .default(""),
  status: z
    .enum([...MEDICATION_STATUSES, "all", "current", "historical"])
    .optional()
    .default("all"),
  category: z
    .enum([...MEDICATION_CATEGORIES, "all"])
    .optional()
    .default("all"),
  medicationType: z
    .enum([...MEDICATION_TYPES, "all"])
    .optional()
    .default("all"),
  sortBy: z.enum(medicationSortOptions).optional().default("updated_desc"),
});

export type MedicationFormInput = z.input<typeof medicationCreateSchema>;
export type ValidatedMedicationInput = z.output<typeof medicationCreateSchema>;
export type MedicationFilterInput = z.infer<typeof medicationFilterSchema>;
