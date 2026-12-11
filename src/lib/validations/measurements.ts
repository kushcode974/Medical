import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import type { MeasurementCategory, MeasurementType } from "@/types/database";

export const MEASUREMENT_CATEGORIES = [
  "vital_signs",
  "body_measurement",
  "other",
] as const;

export const MEASUREMENT_TYPES = [
  "blood_pressure",
  "heart_rate",
  "body_temperature",
  "respiratory_rate",
  "oxygen_saturation",
  "height",
  "weight",
  "bmi",
  "waist_circumference",
  "blood_glucose",
  "other",
] as const;

export const MEASUREMENT_CATEGORY_OPTIONS: ReadonlyArray<{
  value: MeasurementCategory;
  label: string;
}> = [
  { value: "vital_signs", label: "Vital Signs" },
  { value: "body_measurement", label: "Body Measurements" },
  { value: "other", label: "Other Measurements" },
];

export const MEASUREMENT_TYPE_METADATA: Record<
  MeasurementType,
  {
    label: string;
    category: MeasurementCategory;
    defaultUnit: string;
    allowedUnits: readonly string[];
    supportsTrend: boolean;
  }
> = {
  blood_pressure: {
    label: "Blood Pressure",
    category: "vital_signs",
    defaultUnit: "mmHg",
    allowedUnits: ["mmHg"],
    supportsTrend: true,
  },
  heart_rate: {
    label: "Heart Rate",
    category: "vital_signs",
    defaultUnit: "bpm",
    allowedUnits: ["bpm"],
    supportsTrend: true,
  },
  body_temperature: {
    label: "Body Temperature",
    category: "vital_signs",
    defaultUnit: "°C",
    allowedUnits: ["°C", "°F"],
    supportsTrend: true,
  },
  respiratory_rate: {
    label: "Respiratory Rate",
    category: "vital_signs",
    defaultUnit: "breaths/min",
    allowedUnits: ["breaths/min"],
    supportsTrend: true,
  },
  oxygen_saturation: {
    label: "Oxygen Saturation (SpO2)",
    category: "vital_signs",
    defaultUnit: "%",
    allowedUnits: ["%"],
    supportsTrend: true,
  },
  height: {
    label: "Height",
    category: "body_measurement",
    defaultUnit: "cm",
    allowedUnits: ["cm", "m", "in", "ft"],
    supportsTrend: true,
  },
  weight: {
    label: "Weight",
    category: "body_measurement",
    defaultUnit: "kg",
    allowedUnits: ["kg", "lb"],
    supportsTrend: true,
  },
  bmi: {
    label: "Body Mass Index (BMI)",
    category: "body_measurement",
    defaultUnit: "kg/m²",
    allowedUnits: ["kg/m²"],
    supportsTrend: true,
  },
  waist_circumference: {
    label: "Waist Circumference",
    category: "body_measurement",
    defaultUnit: "cm",
    allowedUnits: ["cm", "in"],
    supportsTrend: true,
  },
  blood_glucose: {
    label: "Blood Glucose",
    category: "other",
    defaultUnit: "mg/dL",
    allowedUnits: ["mg/dL", "mmol/L"],
    supportsTrend: true,
  },
  other: {
    label: "Other Measurement",
    category: "other",
    defaultUnit: "unit",
    allowedUnits: [],
    supportsTrend: false,
  },
};

export const MEASUREMENT_TYPE_OPTIONS: ReadonlyArray<{
  value: MeasurementType;
  label: string;
  category: MeasurementCategory;
  defaultUnit: string;
}> = MEASUREMENT_TYPES.map((type) => ({
  value: type,
  label: MEASUREMENT_TYPE_METADATA[type].label,
  category: MEASUREMENT_TYPE_METADATA[type].category,
  defaultUnit: MEASUREMENT_TYPE_METADATA[type].defaultUnit,
}));

export function getAllowedUnitsForMeasurementType(
  type: MeasurementType
): readonly string[] {
  return MEASUREMENT_TYPE_METADATA[type].allowedUnits;
}

export function getCategoryForMeasurementType(
  type: MeasurementType
): MeasurementCategory {
  return MEASUREMENT_TYPE_METADATA[type].category;
}

/**
 * Calculates BMI safely with explicit unit conversion without treating a calculated
 * number as an independently entered clinical measurement.
 */
export function calculateBmiFromMeasurements(params: {
  heightValue: number;
  heightUnit: string;
  weightValue: number;
  weightUnit: string;
}): {
  bmi: number;
  heightMeters: number;
  weightKg: number;
} | null {
  const { heightValue, heightUnit, weightValue, weightUnit } = params;
  if (
    !Number.isFinite(heightValue) ||
    !Number.isFinite(weightValue) ||
    heightValue <= 0 ||
    weightValue <= 0
  ) {
    return null;
  }

  let heightMeters: number;
  const normalizedHeightUnit = heightUnit.trim().toLowerCase();
  if (normalizedHeightUnit === "cm") {
    heightMeters = heightValue / 100;
  } else if (normalizedHeightUnit === "m") {
    heightMeters = heightValue;
  } else if (normalizedHeightUnit === "in") {
    heightMeters = heightValue * 0.0254;
  } else if (normalizedHeightUnit === "ft") {
    heightMeters = heightValue * 0.3048;
  } else {
    return null;
  }

  let weightKg: number;
  const normalizedWeightUnit = weightUnit.trim().toLowerCase();
  if (normalizedWeightUnit === "kg") {
    weightKg = weightValue;
  } else if (normalizedWeightUnit === "lb" || normalizedWeightUnit === "lbs") {
    weightKg = weightValue * 0.45359237;
  } else {
    return null;
  }

  if (heightMeters < 0.3 || heightMeters > 3 || weightKg < 0.5 || weightKg > 700) {
    return null;
  }

  const bmi = Math.round((weightKg / (heightMeters * heightMeters)) * 10) / 10;
  if (!Number.isFinite(bmi) || bmi <= 0 || bmi > 200) {
    return null;
  }

  return {
    bmi,
    heightMeters: Math.round(heightMeters * 1000) / 1000,
    weightKg: Math.round(weightKg * 100) / 100,
  };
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
      return Math.round(num * 1000) / 1000;
    });
}

const requiredPositiveNumber = (label: string) =>
  z.union([z.number(), z.string()]).transform((val, ctx) => {
    const str = String(val ?? "").trim();
    if (!str) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${label} is required.`,
      });
      return z.NEVER;
    }
    const num = typeof val === "number" ? val : Number(str);
    if (!Number.isFinite(num) || num <= 0 || num > 10000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${label} must be a valid positive number up to 10,000.`,
      });
      return z.NEVER;
    }
    return Math.round(num * 1000) / 1000;
  });

const measuredAtSchema = z
  .string()
  .trim()
  .min(1, "Measurement date and time is required.")
  .refine((val) => {
    const parsed = Date.parse(val);
    if (Number.isNaN(parsed)) return false;
    const min = Date.parse("1900-01-01T00:00:00Z");
    const max = Date.now() + 5 * 60 * 1000; // allow minor clock skew
    return parsed >= min && parsed <= max;
  }, "Measurement date cannot be before 1900-01-01 or in the future.")
  .transform((val) => new Date(Date.parse(val)).toISOString());

function optionalUuidInput(message: string) {
  return z
    .union([z.string().trim().length(0), z.string().trim().uuid(message)])
    .nullish()
    .transform((val) =>
      typeof val === "string" && val.length > 0 ? val : null
    );
}

const measurementBaseFields = {
  measurementCategory: z.enum(MEASUREMENT_CATEGORIES).optional(),
  measurementType: z.enum(MEASUREMENT_TYPES),
  measurementLabel: optionalNullableText(120, "Measurement label"),
  numericValue: requiredPositiveNumber("Measurement value"),
  secondaryValue: optionalNullableNumber("Diastolic / secondary value"),
  unit: z
    .string()
    .trim()
    .min(1, "Unit is required.")
    .max(32, "Unit must be 32 characters or fewer."),
  measuredAt: measuredAtSchema,
  referenceRangeText: optionalNullableText(120, "Reference range note"),
  referenceRangeLow: optionalNullableNumber("Reference range lower bound"),
  referenceRangeHigh: optionalNullableNumber("Reference range upper bound"),
  isCalculated: z.boolean().optional().default(false),
  notes: optionalNullableText(1000, "Clinical notes"),
  relatedEncounterId: optionalUuidInput("Select a valid medical encounter."),
  relatedDocumentId: optionalUuidInput("Select a valid medical document."),
  source: patientSelectableSourceSchema.optional(),
  sourceDetails: optionalNullableText(240, "Source details"),
};

function refineMeasurementCrossFields(
  data: {
    measurementCategory?: MeasurementCategory;
    measurementType: MeasurementType;
    measurementLabel: string | null;
    numericValue: number;
    secondaryValue: number | null;
    unit: string;
    referenceRangeLow: number | null;
    referenceRangeHigh: number | null;
  },
  ctx: z.RefinementCtx
) {
  const allowedUnits = getAllowedUnitsForMeasurementType(data.measurementType);
  if (allowedUnits.length > 0 && !allowedUnits.includes(data.unit)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["unit"],
      message: `Select a supported unit (${allowedUnits.join(", ")}) for ${MEASUREMENT_TYPE_METADATA[data.measurementType].label}.`,
    });
  }

  if (
    data.measurementType === "other" &&
    (!data.measurementLabel || data.measurementLabel.length < 2)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["measurementLabel"],
      message: "Enter a name for this custom measurement.",
    });
  }

  if (data.measurementType === "blood_pressure") {
    if (data.secondaryValue === null || data.secondaryValue <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["secondaryValue"],
        message: "Diastolic pressure is required for blood pressure.",
      });
    } else if (data.numericValue <= data.secondaryValue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["numericValue"],
        message: "Systolic pressure must be greater than diastolic pressure.",
      });
    }
  }

  if (data.measurementType === "oxygen_saturation" && data.numericValue > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["numericValue"],
      message: "Oxygen saturation (SpO2) cannot exceed 100%.",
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
}

export const measurementCreateSchema = z
  .object(measurementBaseFields)
  .strict()
  .superRefine(refineMeasurementCrossFields);

export const measurementUpdateSchema = z
  .object(measurementBaseFields)
  .strict()
  .superRefine(refineMeasurementCrossFields);

export const measurementSortOptions = [
  "measured_desc",
  "measured_asc",
  "type_asc",
] as const;

export const measurementFilterSchema = z.object({
  query: z.string().trim().max(120).optional().default(""),
  category: z
    .enum([...MEASUREMENT_CATEGORIES, "all"])
    .optional()
    .default("all"),
  measurementType: z
    .enum([...MEASUREMENT_TYPES, "all"])
    .optional()
    .default("all"),
  sortBy: z.enum(measurementSortOptions).optional().default("measured_desc"),
});

export type ValidatedMeasurementInput = z.output<typeof measurementCreateSchema>;
export type MeasurementFilterInput = z.infer<typeof measurementFilterSchema>;
