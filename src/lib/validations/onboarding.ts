import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import type {
  BiologicalSex,
  BloodGroup,
  ConditionCategory,
  ConditionSeverity,
  ConditionStatus,
  FamilyHistoryStatus,
} from "@/types/database";

export const BIOLOGICAL_SEX_OPTIONS: ReadonlyArray<{
  value: BiologicalSex;
  label: string;
}> = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "intersex", label: "Intersex" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
  { value: "unknown", label: "Unknown / Not sure" },
];

export const BLOOD_GROUP_OPTIONS: ReadonlyArray<{
  value: BloodGroup;
  label: string;
}> = [
  { value: "A+", label: "A+" },
  { value: "A-", label: "A-" },
  { value: "B+", label: "B+" },
  { value: "B-", label: "B-" },
  { value: "AB+", label: "AB+" },
  { value: "AB-", label: "AB-" },
  { value: "O+", label: "O+" },
  { value: "O-", label: "O-" },
  { value: "unknown", label: "Unknown / Not tested" },
];

export const FAMILY_HISTORY_STATUS_OPTIONS: ReadonlyArray<{
  value: FamilyHistoryStatus;
  label: string;
  description: string;
}> = [
  {
    value: "reported",
    label: "Reported",
    description: "A family member has or had this condition.",
  },
  {
    value: "unknown",
    label: "Unknown",
    description: "Family medical history is not known.",
  },
  {
    value: "undisclosed",
    label: "Undisclosed",
    description: "Prefer not to disclose this information.",
  },
];

export function isValidPastOrTodayDate(dateStr: string): boolean {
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
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  return parsed >= minDate && parsed <= todayUtc;
}

export const personalInfoSchema = z.object({
  fullLegalName: z
    .string()
    .trim()
    .min(2, "Enter your full legal name (at least 2 characters).")
    .max(150, "Full legal name must be 150 characters or fewer."),
  preferredName: z
    .string()
    .trim()
    .max(100, "Preferred name must be 100 characters or fewer.")
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
  dateOfBirth: z
    .string()
    .trim()
    .min(1, "Date of birth is required.")
    .refine(isValidPastOrTodayDate, {
      message: "Enter a valid date of birth between 1900-01-01 and today.",
    }),
  biologicalSex: z.enum(
    ["female", "male", "intersex", "prefer_not_to_say", "unknown"],
    { message: "Select a biological sex option." }
  ),
});

export const basicMedicalSchema = z.object({
  bloodGroup: z.enum(
    ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"],
    { message: "Select a blood group or Unknown / Not tested." }
  ),
  heightCm: z.coerce
    .number({ message: "Enter a valid height in centimeters." })
    .refine((n) => Number.isFinite(n), "Enter a valid height in centimeters.")
    .min(30, "Height must be at least 30 cm.")
    .max(280, "Height must be 280 cm or less.")
    .transform((n) => Math.round(n * 100) / 100),
  weightKg: z.coerce
    .number({ message: "Enter a valid weight in kilograms." })
    .refine((n) => Number.isFinite(n), "Enter a valid weight in kilograms.")
    .min(1, "Weight must be at least 1 kg.")
    .max(500, "Weight must be 500 kg or less.")
    .transform((n) => Math.round(n * 100) / 100),
});

export const emergencyContactSchema = z.object({
  contactName: z
    .string()
    .trim()
    .min(2, "Enter the contact person's full name (at least 2 characters).")
    .max(120, "Contact name must be 120 characters or fewer."),
  relationship: z
    .string()
    .trim()
    .min(2, "Enter the relationship (at least 2 characters).")
    .max(80, "Relationship must be 80 characters or fewer."),
  phoneNumber: z
    .string()
    .trim()
    .min(5, "Enter a valid phone number.")
    .max(30, "Phone number must be 30 characters or fewer.")
    .refine(
      (val) => {
        const digits = val.replace(/\D/g, "");
        return /^[+\d\s().-]+$/.test(val) && digits.length >= 6 && digits.length <= 15;
      },
      { message: "Enter a valid phone number with 6 to 15 digits." }
    ),
  isPrimary: z.boolean().default(false),
});

export const familyHistorySchema = z
  .object({
    familyRelationship: z
      .string()
      .trim()
      .min(2, "Enter the family relationship (e.g., Mother, Sibling, Family).")
      .max(80, "Family relationship must be 80 characters or fewer."),
    status: z.enum(["reported", "unknown", "undisclosed"], {
      message: "Select a reporting status.",
    }),
    medicalCondition: z
      .string()
      .trim()
      .max(150, "Condition must be 150 characters or fewer."),
    notes: z
      .string()
      .trim()
      .max(500, "Notes must be 500 characters or fewer.")
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
  })
  .superRefine((data, ctx) => {
    if (data.status === "reported" && data.medicalCondition.length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["medicalCondition"],
        message: "Enter the medical condition (at least 2 characters).",
      });
    }
  })
  .transform((data) => ({
    ...data,
    medicalCondition:
      data.medicalCondition.length >= 2
        ? data.medicalCondition
        : data.status === "unknown"
          ? "Unknown family history"
          : "Undisclosed family history",
  }));

export const CONDITION_STATUSES = [
  "active",
  "resolved",
  "remission",
  "historical",
  "under_investigation",
  "monitoring",
  "unknown",
] as const satisfies readonly ConditionStatus[];

export const CONDITION_STATUS_OPTIONS: ReadonlyArray<{
  value: ConditionStatus;
  label: string;
}> = [
  { value: "active", label: "Active" },
  { value: "under_investigation", label: "Under Investigation" },
  { value: "monitoring", label: "Monitoring" },
  { value: "remission", label: "In Remission" },
  { value: "historical", label: "Historical" },
  { value: "resolved", label: "Resolved" },
  { value: "unknown", label: "Unknown" },
];

export const CONDITION_CATEGORIES = [
  "cardiovascular",
  "respiratory",
  "endocrine_metabolic",
  "neurological",
  "gastrointestinal",
  "musculoskeletal",
  "dermatological",
  "hematologic",
  "immunologic",
  "renal_urologic",
  "infectious",
  "mental_health",
  "reproductive",
  "oncology",
  "ophthalmologic_ent",
  "genetic_congenital",
  "other",
] as const satisfies readonly ConditionCategory[];

export const CONDITION_CATEGORY_OPTIONS: ReadonlyArray<{
  value: ConditionCategory;
  label: string;
}> = [
  { value: "cardiovascular", label: "Cardiovascular" },
  { value: "respiratory", label: "Respiratory" },
  { value: "endocrine_metabolic", label: "Endocrine / Metabolic" },
  { value: "neurological", label: "Neurological" },
  { value: "gastrointestinal", label: "Gastrointestinal" },
  { value: "musculoskeletal", label: "Musculoskeletal" },
  { value: "dermatological", label: "Dermatological" },
  { value: "hematologic", label: "Hematologic" },
  { value: "immunologic", label: "Immunologic" },
  { value: "renal_urologic", label: "Renal / Urologic" },
  { value: "infectious", label: "Infectious" },
  { value: "mental_health", label: "Mental Health" },
  { value: "reproductive", label: "Reproductive" },
  { value: "oncology", label: "Oncology" },
  { value: "ophthalmologic_ent", label: "Ophthalmologic / ENT" },
  { value: "genetic_congenital", label: "Genetic / Congenital" },
  { value: "other", label: "Other" },
];

export const CONDITION_SEVERITIES = [
  "mild",
  "moderate",
  "severe",
  "critical",
  "unknown",
] as const satisfies readonly ConditionSeverity[];

export const CONDITION_SEVERITY_OPTIONS: ReadonlyArray<{
  value: ConditionSeverity;
  label: string;
}> = [
  { value: "mild", label: "Mild" },
  { value: "moderate", label: "Moderate" },
  { value: "severe", label: "Severe" },
  { value: "critical", label: "Critical" },
  { value: "unknown", label: "Unknown" },
];

function optionalNullableConditionText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null));
}

export const medicalConditionSchema = z.object({
  conditionName: z
    .string()
    .trim()
    .min(2, "Enter the condition name (at least 2 characters).")
    .max(160, "Condition name must be 160 characters or fewer."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer.")
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
  medicalCode: optionalNullableConditionText(40, "Medical / standardized code"),
  category: z
    .enum(CONDITION_CATEGORIES, {
      message: "Select a condition category.",
    })
    .optional()
    .default("other"),
  diagnosisDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || isValidPastOrTodayDate(val), {
      message: "Diagnosis date must be between 1900-01-01 and today.",
    }),
  status: z.enum(CONDITION_STATUSES, {
    message: "Select the condition status.",
  }),
  severity: z
    .enum(CONDITION_SEVERITIES, {
      message: "Select condition severity.",
    })
    .optional()
    .default("unknown"),
  symptoms: optionalNullableConditionText(1000, "Symptoms or manifestations"),
  diagnosingClinician: optionalNullableConditionText(160, "Diagnosing clinician"),
  healthcareOrganization: optionalNullableConditionText(
    160,
    "Hospital or healthcare organization"
  ),
  treatmentNotes: optionalNullableConditionText(1000, "Treatment notes"),
  relatedMedicationsSummary: optionalNullableConditionText(
    500,
    "Related medications summary"
  ),
  relatedEncountersSummary: optionalNullableConditionText(
    500,
    "Related encounters summary"
  ),
  source: patientSelectableSourceSchema.optional(),
});

export const updateConditionStatusSchema = z.object({
  status: z.enum(CONDITION_STATUSES, {
    message: "Select a valid condition status.",
  }),
});

export const completeOnboardingSchema = z.object({
  confirmAccuracy: z.literal(true, {
    message:
      "Please acknowledge that the information you entered is patient-supplied before completing onboarding.",
  }),
});

export type PersonalInfoInput = z.infer<typeof personalInfoSchema>;
export type BasicMedicalInput = z.infer<typeof basicMedicalSchema>;
export type EmergencyContactInput = z.infer<typeof emergencyContactSchema>;
export type FamilyHistoryInput = z.infer<typeof familyHistorySchema>;
export type MedicalConditionInput = z.input<typeof medicalConditionSchema>;
