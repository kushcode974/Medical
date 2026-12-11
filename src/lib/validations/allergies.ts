import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import { isValidPastOrTodayDate } from "@/lib/validations/onboarding";
import type {
  AllergenCategory,
  AllergyDeclarationStatus,
  AllergyReactionType,
  AllergySeverity,
  AllergyStatus,
} from "@/types/database";

export const ALLERGY_DECLARATION_STATUSES = [
  "not_recorded",
  "known_allergies",
  "no_known_allergies",
  "unknown",
] as const satisfies readonly AllergyDeclarationStatus[];

export interface AllergyDeclarationOption {
  value: AllergyDeclarationStatus;
  label: string;
  description: string;
}

export const ALLERGY_DECLARATION_OPTIONS: readonly AllergyDeclarationOption[] = [
  {
    value: "not_recorded",
    label: "Not Recorded",
    description:
      "You have not yet completed your allergy declaration. This does not mean you have no allergies.",
  },
  {
    value: "known_allergies",
    label: "Known Allergies",
    description:
      "You have one or more known allergies, intolerances, or adverse reactions recorded or to record.",
  },
  {
    value: "no_known_allergies",
    label: "No Known Allergies",
    description:
      "Explicit patient statement that you are not aware of any allergies or adverse drug reactions.",
  },
  {
    value: "unknown",
    label: "Unknown / Unsure",
    description:
      "You are unsure whether you have allergies or prior reactions, which differs from confirming No Known Allergies.",
  },
];

export const ALLERGEN_CATEGORIES = [
  "medication",
  "food",
  "environmental",
  "insect_venom",
  "latex",
  "contrast_media",
  "other",
  "unknown",
] as const satisfies readonly AllergenCategory[];

export const ALLERGEN_CATEGORY_OPTIONS: ReadonlyArray<{
  value: AllergenCategory;
  label: string;
}> = [
  { value: "medication", label: "Medication" },
  { value: "food", label: "Food" },
  { value: "environmental", label: "Environmental" },
  { value: "insect_venom", label: "Insect / Venom" },
  { value: "latex", label: "Latex" },
  { value: "contrast_media", label: "Contrast Media" },
  { value: "other", label: "Other" },
  { value: "unknown", label: "Unknown" },
];

export const ALLERGY_REACTION_TYPES = [
  "suspected_allergy",
  "confirmed_allergy",
  "intolerance",
  "adverse_drug_reaction",
  "other_adverse_reaction",
] as const satisfies readonly AllergyReactionType[];

export const ALLERGY_REACTION_TYPE_OPTIONS: ReadonlyArray<{
  value: AllergyReactionType;
  label: string;
}> = [
  { value: "suspected_allergy", label: "Suspected Allergy" },
  { value: "confirmed_allergy", label: "Confirmed Allergy" },
  { value: "intolerance", label: "Intolerance" },
  { value: "adverse_drug_reaction", label: "Adverse Drug Reaction" },
  { value: "other_adverse_reaction", label: "Other Adverse Reaction" },
];

export const ALLERGY_SEVERITIES = [
  "mild",
  "moderate",
  "severe",
  "life_threatening",
  "unknown",
] as const satisfies readonly AllergySeverity[];

export const ALLERGY_SEVERITY_OPTIONS: ReadonlyArray<{
  value: AllergySeverity;
  label: string;
}> = [
  { value: "mild", label: "Mild" },
  { value: "moderate", label: "Moderate" },
  { value: "severe", label: "Severe" },
  { value: "life_threatening", label: "Life-Threatening" },
  { value: "unknown", label: "Unknown" },
];

export const ALLERGY_STATUSES = [
  "active",
  "historical",
  "resolved",
  "under_investigation",
] as const satisfies readonly AllergyStatus[];

export const ALLERGY_STATUS_OPTIONS: ReadonlyArray<{
  value: AllergyStatus;
  label: string;
}> = [
  { value: "active", label: "Active" },
  { value: "under_investigation", label: "Under Investigation" },
  { value: "historical", label: "Historical" },
  { value: "resolved", label: "Resolved" },
];

function optionalNullableText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null));
}

function optionalPastDate(label: string) {
  return z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || isValidPastOrTodayDate(val), {
      message: `${label} must be between 1900-01-01 and today.`,
    });
}

export const allergyDeclarationSchema = z.object({
  status: z.enum(ALLERGY_DECLARATION_STATUSES, {
    message: "Select a valid allergy declaration status.",
  }),
});

export const patientAllergySchema = z
  .object({
    allergenName: z
      .string()
      .trim()
      .min(2, "Enter the allergen or trigger name (at least 2 characters).")
      .max(160, "Allergen name must be 160 characters or fewer."),
    allergenCategory: z.enum(ALLERGEN_CATEGORIES, {
      message: "Select an allergen category.",
    }),
    reactionType: z.enum(ALLERGY_REACTION_TYPES, {
      message: "Select a reaction classification.",
    }),
    symptoms: optionalNullableText(1000, "Symptoms"),
    severity: z
      .enum(ALLERGY_SEVERITIES, {
        message: "Select reaction severity.",
      })
      .optional()
      .default("unknown"),
    firstReactionDate: optionalPastDate("First reaction date"),
    lastReactionDate: optionalPastDate("Last reaction date"),
    status: z
      .enum(ALLERGY_STATUSES, {
        message: "Select allergy status.",
      })
      .optional()
      .default("active"),
    knownTrigger: optionalNullableText(300, "Known trigger or exposure"),
    notes: optionalNullableText(1000, "Additional notes"),
    source: patientSelectableSourceSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.firstReactionDate &&
      data.lastReactionDate &&
      data.lastReactionDate < data.firstReactionDate
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["lastReactionDate"],
        message:
          "Last known reaction date cannot be earlier than the first known reaction date.",
      });
    }
  });

export const updateAllergyStatusSchema = z.object({
  status: z.enum(ALLERGY_STATUSES, {
    message: "Select a valid allergy status.",
  }),
});

export type AllergyDeclarationInput = z.infer<typeof allergyDeclarationSchema>;
export type PatientAllergyInput = z.infer<typeof patientAllergySchema>;
export type UpdateAllergyStatusInput = z.infer<typeof updateAllergyStatusSchema>;
