import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import { isValidPastOrTodayDate } from "@/lib/validations/onboarding";
import type {
  LabAbnormalFlag,
  LabQualitativeValue,
  LabResultType,
  LabTestCategory,
} from "@/types/database";

export const LAB_TEST_CATEGORIES = [
  "hematology",
  "biochemistry",
  "lipid_panel",
  "metabolic_endocrine",
  "liver_function",
  "renal_function",
  "thyroid",
  "urinalysis",
  "microbiology",
  "immunology",
  "coagulation",
  "other",
] as const;

export const LAB_RESULT_TYPES = ["numeric", "text", "qualitative"] as const;

export const LAB_QUALITATIVE_VALUES = [
  "positive",
  "negative",
  "reactive",
  "non_reactive",
  "detected",
  "not_detected",
  "indeterminate",
  "normal",
  "abnormal",
  "other",
] as const;

export const LAB_ABNORMAL_FLAGS = [
  "not_specified",
  "normal",
  "low",
  "high",
  "critical_low",
  "critical_high",
  "abnormal",
] as const;

export const LAB_CATEGORY_OPTIONS: ReadonlyArray<{
  value: LabTestCategory;
  label: string;
}> = [
  { value: "hematology", label: "Hematology (CBC)" },
  { value: "biochemistry", label: "Biochemistry" },
  { value: "lipid_panel", label: "Lipid Panel" },
  { value: "metabolic_endocrine", label: "Metabolic / Endocrine" },
  { value: "liver_function", label: "Liver Function" },
  { value: "renal_function", label: "Renal / Kidney Function" },
  { value: "thyroid", label: "Thyroid Panel" },
  { value: "urinalysis", label: "Urinalysis" },
  { value: "microbiology", label: "Microbiology" },
  { value: "immunology", label: "Immunology" },
  { value: "coagulation", label: "Coagulation" },
  { value: "other", label: "Other Laboratory Test" },
];

export const LAB_RESULT_TYPE_OPTIONS: ReadonlyArray<{
  value: LabResultType;
  label: string;
}> = [
  { value: "numeric", label: "Numeric Result" },
  { value: "qualitative", label: "Qualitative (Positive / Negative)" },
  { value: "text", label: "Text / Narrative" },
];

export const LAB_QUALITATIVE_VALUE_OPTIONS: ReadonlyArray<{
  value: LabQualitativeValue;
  label: string;
}> = [
  { value: "positive", label: "Positive" },
  { value: "negative", label: "Negative" },
  { value: "reactive", label: "Reactive" },
  { value: "non_reactive", label: "Non-Reactive" },
  { value: "detected", label: "Detected" },
  { value: "not_detected", label: "Not Detected" },
  { value: "indeterminate", label: "Indeterminate" },
  { value: "normal", label: "Normal" },
  { value: "abnormal", label: "Abnormal" },
  { value: "other", label: "Other" },
];

export const LAB_ABNORMAL_FLAG_OPTIONS: ReadonlyArray<{
  value: LabAbnormalFlag;
  label: string;
}> = [
  { value: "not_specified", label: "Not specified on report" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
  { value: "high", label: "High" },
  { value: "critical_low", label: "Critical Low" },
  { value: "critical_high", label: "Critical High" },
  { value: "abnormal", label: "Abnormal" },
];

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

function optionalNullableNumber(label: string) {
  return z
    .union([z.number(), z.string()])
    .nullish()
    .transform((val, ctx) => {
      if (val === null || val === undefined || val === "") {
        return null;
      }
      const num = typeof val === "number" ? val : Number(String(val).trim());
      if (!Number.isFinite(num)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be a valid number.`,
        });
        return z.NEVER;
      }
      return Math.round(num * 10000) / 10000;
    });
}

function optionalUuidInput(message: string) {
  return z
    .union([z.string().trim().length(0), z.string().trim().uuid(message)])
    .nullish()
    .transform((val) =>
      typeof val === "string" && val.length > 0 ? val : null
    );
}

const optionalQualitativeSchema = z
  .union([z.literal(""), z.enum(LAB_QUALITATIVE_VALUES)])
  .nullish()
  .transform((val) =>
    val && val.length > 0 ? (val as LabQualitativeValue) : null
  );

const requiredPastOrTodayDate = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .refine(
      (val) => isValidPastOrTodayDate(val),
      `${label} must be a valid date on or after 1900-01-01 and cannot be in the future.`
    );

const optionalPastOrTodayDate = (label: string) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || isValidPastOrTodayDate(val), {
      message: `${label} must be a valid date on or after 1900-01-01 and cannot be in the future.`,
    });

const labBaseFields = {
  testName: z
    .string()
    .trim()
    .min(2, "Enter a laboratory test name (at least 2 characters).")
    .max(160, "Test name must be 160 characters or fewer."),
  testCategory: z.enum(LAB_TEST_CATEGORIES).default("other"),
  resultType: z.enum(LAB_RESULT_TYPES).default("numeric"),
  numericValue: optionalNullableNumber("Result numeric value"),
  resultText: optionalNullableText(500, "Result text"),
  qualitativeValue: optionalQualitativeSchema,
  unit: optionalNullableText(40, "Unit"),
  referenceRangeText: optionalNullableText(160, "Reference range"),
  referenceRangeLow: optionalNullableNumber("Reference range lower bound"),
  referenceRangeHigh: optionalNullableNumber("Reference range upper bound"),
  abnormalFlag: z.enum(LAB_ABNORMAL_FLAGS).default("not_specified"),
  specimenType: optionalNullableText(100, "Specimen type"),
  performingLaboratory: optionalNullableText(160, "Laboratory / provider name"),
  orderingClinician: optionalNullableText(160, "Ordering clinician"),
  testDate: requiredPastOrTodayDate("Test date"),
  resultDate: optionalPastOrTodayDate("Result date"),
  clinicalNotes: optionalNullableText(1000, "Clinical notes"),
  relatedEncounterId: optionalUuidInput("Select a valid medical encounter."),
  relatedDocumentId: optionalUuidInput("Select a valid laboratory report document."),
  source: patientSelectableSourceSchema.optional(),
  sourceDetails: optionalNullableText(240, "Source details"),
};

function refineLabCrossFields(
  data: {
    resultType: LabResultType;
    numericValue: number | null;
    resultText: string | null;
    qualitativeValue: LabQualitativeValue | null;
    referenceRangeLow: number | null;
    referenceRangeHigh: number | null;
    testDate: string;
    resultDate: string | null;
  },
  ctx: z.RefinementCtx
) {
  if (data.resultType === "numeric" && data.numericValue === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["numericValue"],
      message: "Enter a numeric test value for numeric laboratory results.",
    });
  }

  if (data.resultType === "text" && (!data.resultText || data.resultText.length < 1)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resultText"],
      message: "Enter the reported text result.",
    });
  }

  if (
    data.resultType === "qualitative" &&
    !data.qualitativeValue &&
    (!data.resultText || data.resultText.length < 1)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resultText"],
      message: "Select or enter the qualitative result.",
    });
  }

  if (
    data.referenceRangeLow !== null &&
    data.referenceRangeHigh !== null &&
    data.referenceRangeHigh < data.referenceRangeLow
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["referenceRangeHigh"],
      message: "Reference upper bound must be at least the lower bound.",
    });
  }

  if (data.resultDate && data.resultDate < data.testDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["resultDate"],
      message: "Result date cannot be earlier than the test date.",
    });
  }
}

export const laboratoryResultCreateSchema = z
  .object(labBaseFields)
  .strict()
  .superRefine(refineLabCrossFields);

export const laboratoryResultUpdateSchema = z
  .object(labBaseFields)
  .strict()
  .superRefine(refineLabCrossFields);

export const laboratorySortOptions = [
  "test_date_desc",
  "test_date_asc",
  "name_asc",
] as const;

export const laboratoryFilterSchema = z.object({
  query: z.string().trim().max(120).optional().default(""),
  category: z
    .enum([...LAB_TEST_CATEGORIES, "all"])
    .optional()
    .default("all"),
  resultType: z
    .enum([...LAB_RESULT_TYPES, "all"])
    .optional()
    .default("all"),
  flaggedOnly: z.boolean().optional().default(false),
  sortBy: z.enum(laboratorySortOptions).optional().default("test_date_desc"),
});

export type ValidatedLaboratoryResultInput = z.output<
  typeof laboratoryResultCreateSchema
>;
export type LaboratoryFilterInput = z.infer<typeof laboratoryFilterSchema>;
