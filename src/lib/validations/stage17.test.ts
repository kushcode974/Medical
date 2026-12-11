import { describe, expect, it } from "vitest";
import {
  calculateBmiFromMeasurements,
  measurementCreateSchema,
  measurementFilterSchema,
  measurementUpdateSchema,
} from "@/lib/validations/measurements";
import {
  laboratoryFilterSchema,
  laboratoryResultCreateSchema,
  laboratoryResultUpdateSchema,
} from "@/lib/validations/laboratory";

describe("Stage 17 measurement validations", () => {
  it("validates a blood pressure reading with systolic > diastolic", () => {
    const parsed = measurementCreateSchema.safeParse({
      measurementType: "blood_pressure",
      numericValue: 122,
      secondaryValue: 78,
      unit: "mmHg",
      measuredAt: "2026-12-08T08:30:00Z",
      referenceRangeText: "< 120/80 mmHg",
      source: "patient_reported",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.numericValue).toBe(122);
      expect(parsed.data.secondaryValue).toBe(78);
      expect(parsed.data.unit).toBe("mmHg");
      expect(parsed.data.isCalculated).toBe(false);
    }
  });

  it("rejects blood pressure where diastolic is missing or >= systolic", () => {
    const missingDiastolic = measurementCreateSchema.safeParse({
      measurementType: "blood_pressure",
      numericValue: 120,
      unit: "mmHg",
      measuredAt: "2026-12-08T08:30:00Z",
    });
    expect(missingDiastolic.success).toBe(false);

    const inverted = measurementCreateSchema.safeParse({
      measurementType: "blood_pressure",
      numericValue: 80,
      secondaryValue: 110,
      unit: "mmHg",
      measuredAt: "2026-12-08T08:30:00Z",
    });
    expect(inverted.success).toBe(false);
  });

  it("rejects SpO2 above 100%, unsupported units, future dates, and untrusted source", () => {
    const spo2High = measurementCreateSchema.safeParse({
      measurementType: "oxygen_saturation",
      numericValue: 102,
      unit: "%",
      measuredAt: "2026-12-08T08:30:00Z",
    });
    expect(spo2High.success).toBe(false);

    const wrongUnit = measurementCreateSchema.safeParse({
      measurementType: "weight",
      numericValue: 68,
      unit: "mmHg",
      measuredAt: "2026-12-08T08:30:00Z",
    });
    expect(wrongUnit.success).toBe(false);

    const futureDate = measurementCreateSchema.safeParse({
      measurementType: "heart_rate",
      numericValue: 72,
      unit: "bpm",
      measuredAt: "2099-01-01T10:00:00Z",
    });
    expect(futureDate.success).toBe(false);

    const untrustedSource = measurementUpdateSchema.safeParse({
      measurementType: "heart_rate",
      numericValue: 72,
      unit: "bpm",
      measuredAt: "2026-12-08T08:30:00Z",
      source: "hospital_record",
    });
    expect(untrustedSource.success).toBe(false);
  });

  it("requires custom label for other measurement types and validates reference bounds", () => {
    const missingLabel = measurementCreateSchema.safeParse({
      measurementType: "other",
      numericValue: 5.5,
      unit: "L",
      measuredAt: "2026-12-08T08:30:00Z",
    });
    expect(missingLabel.success).toBe(false);

    const badRefBounds = measurementCreateSchema.safeParse({
      measurementType: "blood_glucose",
      numericValue: 96,
      unit: "mg/dL",
      measuredAt: "2026-12-08T08:30:00Z",
      referenceRangeLow: 110,
      referenceRangeHigh: 70,
    });
    expect(badRefBounds.success).toBe(false);
  });

  it("calculates BMI accurately across metric and imperial units and rejects impossible values", () => {
    const metric = calculateBmiFromMeasurements({
      heightValue: 170,
      heightUnit: "cm",
      weightValue: 70,
      weightUnit: "kg",
    });
    expect(metric).toEqual({
      bmi: 24.2,
      heightMeters: 1.7,
      weightKg: 70,
    });

    const imperial = calculateBmiFromMeasurements({
      heightValue: 70,
      heightUnit: "in",
      weightValue: 176.37,
      weightUnit: "lb",
    });
    expect(imperial?.bmi).toBe(25.3);

    expect(
      calculateBmiFromMeasurements({
        heightValue: 10,
        heightUnit: "cm",
        weightValue: 70,
        weightUnit: "kg",
      })
    ).toBeNull();
  });

  it("parses measurement filter defaults cleanly", () => {
    expect(measurementFilterSchema.parse({})).toEqual({
      query: "",
      category: "all",
      measurementType: "all",
      sortBy: "measured_desc",
    });
  });
});

describe("Stage 17 laboratory validations", () => {
  it("validates numeric, qualitative, and text laboratory results without forcing text into numbers", () => {
    const numeric = laboratoryResultCreateSchema.safeParse({
      testName: "HbA1c",
      testCategory: "metabolic_endocrine",
      resultType: "numeric",
      numericValue: 5.7,
      unit: "%",
      referenceRangeLow: 4.0,
      referenceRangeHigh: 5.6,
      referenceRangeText: "4.0 - 5.6 %",
      abnormalFlag: "high",
      testDate: "2026-12-07",
      resultDate: "2026-12-08",
      source: "patient_reported",
    });
    expect(numeric.success).toBe(true);

    const qualitative = laboratoryResultCreateSchema.safeParse({
      testName: "Hepatitis B Surface Antigen",
      testCategory: "immunology",
      resultType: "qualitative",
      qualitativeValue: "non_reactive",
      abnormalFlag: "normal",
      testDate: "2026-12-07",
    });
    expect(qualitative.success).toBe(true);

    const narrative = laboratoryResultUpdateSchema.safeParse({
      testName: "Urine Culture",
      testCategory: "microbiology",
      resultType: "text",
      resultText: "No significant bacterial growth after 48 hours",
      testDate: "2026-12-07",
    });
    expect(narrative.success).toBe(true);
    if (narrative.success) {
      expect(narrative.data.numericValue).toBeNull();
      expect(narrative.data.abnormalFlag).toBe("not_specified");
    }
  });

  it("rejects numeric labs missing numeric value, reversed result dates, future dates, and untrusted source", () => {
    const missingNumeric = laboratoryResultCreateSchema.safeParse({
      testName: "Serum Creatinine",
      resultType: "numeric",
      unit: "mg/dL",
      testDate: "2026-12-07",
    });
    expect(missingNumeric.success).toBe(false);

    const earlyResultDate = laboratoryResultCreateSchema.safeParse({
      testName: "CBC Hemoglobin",
      resultType: "numeric",
      numericValue: 13.8,
      unit: "g/dL",
      testDate: "2026-12-08",
      resultDate: "2026-12-06",
    });
    expect(earlyResultDate.success).toBe(false);

    const untrusted = laboratoryResultCreateSchema.safeParse({
      testName: "TSH",
      resultType: "numeric",
      numericValue: 2.1,
      testDate: "2026-12-07",
      source: "lab_integration",
    });
    expect(untrusted.success).toBe(false);
  });

  it("parses laboratory filter defaults cleanly", () => {
    expect(laboratoryFilterSchema.parse({})).toEqual({
      query: "",
      category: "all",
      resultType: "all",
      flaggedOnly: false,
      sortBy: "test_date_desc",
    });
  });
});
