import { z } from "zod";
import {
  ALLERGEN_CATEGORIES,
  ALLERGY_REACTION_TYPES,
  ALLERGY_SEVERITIES,
  ALLERGY_STATUSES,
} from "@/lib/validations/allergies";
import { DOCUMENT_CATEGORIES } from "@/lib/validations/documents";
import {
  ENCOUNTER_EDITABLE_STATUSES,
  ENCOUNTER_TYPES,
} from "@/lib/validations/encounters";
import {
  LAB_ABNORMAL_FLAGS,
  LAB_QUALITATIVE_VALUES,
  LAB_RESULT_TYPES,
  LAB_TEST_CATEGORIES,
} from "@/lib/validations/laboratory";
import {
  MEASUREMENT_CATEGORIES,
  MEASUREMENT_TYPES,
  getAllowedUnitsForMeasurementType,
} from "@/lib/validations/measurements";
import {
  MEDICATION_CATEGORIES,
  MEDICATION_ROUTES,
  MEDICATION_STATUSES,
  MEDICATION_TYPES,
} from "@/lib/validations/medications";
import {
  CONDITION_CATEGORIES,
  CONDITION_SEVERITIES,
  CONDITION_STATUSES,
  isValidPastOrTodayDate,
} from "@/lib/validations/onboarding";
import type {
  ExtractionCandidateType,
  NormalizedBoundingBox,
  SuggestedProvenanceSource,
} from "@/types/database";

export const EXTRACTION_CANDIDATE_TYPES = [
  "lab_result",
  "measurement",
  "medication",
  "encounter",
  "condition",
  "allergy",
  "document_metadata",
] as const satisfies readonly ExtractionCandidateType[];

export const SUGGESTED_PROVENANCE_SOURCES = [
  "imported_document",
  "laboratory_report",
  "hospital_record",
] as const satisfies readonly SuggestedProvenanceSource[];

export const PIPELINE_VERSION = "v1" as const;

export const boundingBoxSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  width: z.number().finite().gt(0).max(1),
  height: z.number().finite().gt(0).max(1),
});

export const extractionEnvelopeSchema = z.object({
  candidateType: z.enum(EXTRACTION_CANDIDATE_TYPES),
  payload: z.record(z.string(), z.unknown()),
  sourcePageNumber: z.number().int().min(1).max(500).nullable(),
  sourceBoundingBox: boundingBoxSchema.nullable(),
  sourceExcerpt: z.string().trim().max(500).nullable(),
  extractionConfidence: z.number().finite().min(0).max(1).nullable(),
  uncertaintyReason: z.string().trim().min(1).max(500).nullable(),
  suggestedProvenanceSource: z
    .enum(SUGGESTED_PROVENANCE_SOURCES)
    .default("imported_document"),
});

const ISO_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const FINITE_NUMBER_RE = /^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function trimOrNull(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseFiniteNumeric(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || !FINITE_NUMBER_RE.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isValidIsoDateNotFuture(
  value: string,
  options?: { allowFutureDays?: number }
): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return false;
  }
  if (value < "1900-01-01") {
    return false;
  }
  if (options?.allowFutureDays !== undefined) {
    const maxDate = new Date();
    maxDate.setUTCDate(maxDate.getUTCDate() + options.allowFutureDays);
    return value <= maxDate.toISOString().slice(0, 10);
  }
  return isValidPastOrTodayDate(value);
}

function isValidIsoTimestampNotFuture(value: string): boolean {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  if (parsed.getTime() < Date.UTC(1900, 0, 1)) {
    return false;
  }
  const maxTime = Date.now() + 24 * 60 * 60 * 1000;
  return parsed.getTime() <= maxTime;
}

export interface CandidateValidationResult {
  ok: boolean;
  normalizedPayload: Record<string, unknown>;
  errors: string[];
  uncertaintyNotice: string | null;
}

/**
 * Validates an extracted or patient-edited payload against the strict rules for
 * its target candidateType. Never invents missing clinical values or diagnoses.
 */
export function validateCandidatePayload(
  candidateType: ExtractionCandidateType,
  rawPayload: Record<string, unknown>,
  options: {
    mode: "extracted" | "edited_confirm" | "unedited_confirm";
    fallbackDocumentDate?: string | null;
  }
): CandidateValidationResult {
  const errors: string[] = [];
  const normalized: Record<string, unknown> = {};
  let uncertaintyNotice: string | null = null;

  const relEnc = trimOrNull(rawPayload.related_encounter_id);
  if (relEnc !== null) {
    if (!UUID_RE.test(relEnc)) {
      errors.push("Invalid related_encounter_id format.");
    } else {
      normalized.related_encounter_id = relEnc;
    }
  }

  const relCond = trimOrNull(rawPayload.related_condition_id);
  if (relCond !== null) {
    if (!UUID_RE.test(relCond)) {
      errors.push("Invalid related_condition_id format.");
    } else {
      normalized.related_condition_id = relCond;
    }
  }

  switch (candidateType) {
    case "lab_result": {
      const testName = trimOrNull(rawPayload.test_name);
      if (!testName || testName.length < 2 || testName.length > 160) {
        errors.push("Laboratory test_name must be 2 to 160 characters.");
      } else {
        normalized.test_name = testName;
      }

      const testCategory = trimOrNull(rawPayload.test_category) ?? "other";
      if (!LAB_TEST_CATEGORIES.includes(testCategory as never)) {
        errors.push(`Unsupported lab test_category: ${testCategory}`);
      } else {
        normalized.test_category = testCategory;
      }

      const resultType = trimOrNull(rawPayload.result_type) ?? "numeric";
      if (!LAB_RESULT_TYPES.includes(resultType as never)) {
        errors.push(`Unsupported lab result_type: ${resultType}`);
      } else {
        normalized.result_type = resultType;
      }

      const rawNum = rawPayload.numeric_value;
      if (rawNum !== null && rawNum !== undefined && String(rawNum).trim() !== "") {
        const parsed = parseFiniteNumeric(rawNum);
        if (parsed === null) {
          errors.push("Laboratory numeric_value must be a finite number.");
        } else {
          normalized.numeric_value = parsed;
        }
      }

      const resultText = trimOrNull(rawPayload.result_text);
      if (resultText !== null) {
        if (resultText.length > 500) {
          errors.push("Laboratory result_text exceeds 500 characters.");
        } else {
          normalized.result_text = resultText;
        }
      }

      if (resultType === "numeric" && normalized.numeric_value === undefined) {
        if (options.mode === "extracted") {
          uncertaintyNotice = "Numeric test result value is missing or unclear.";
        } else {
          errors.push("Numeric laboratory results require a finite numeric_value.");
        }
      }
      if (
        (resultType === "text" || resultType === "qualitative") &&
        !normalized.result_text
      ) {
        if (options.mode === "extracted") {
          uncertaintyNotice = "Qualitative or text laboratory result is missing.";
        } else {
          errors.push("Text or qualitative lab results require result_text.");
        }
      }

      const qualVal = trimOrNull(rawPayload.qualitative_value);
      if (qualVal !== null) {
        if (!LAB_QUALITATIVE_VALUES.includes(qualVal as never)) {
          errors.push(`Unsupported qualitative_value: ${qualVal}`);
        } else {
          normalized.qualitative_value = qualVal;
        }
      }

      const unit = trimOrNull(rawPayload.unit);
      if (unit !== null) {
        if (unit.length > 40) {
          errors.push("Laboratory unit exceeds 40 characters.");
        } else {
          normalized.unit = unit;
        }
      }

      const refLow = rawPayload.reference_range_low;
      const refHigh = rawPayload.reference_range_high;
      let parsedLow: number | null = null;
      let parsedHigh: number | null = null;
      if (refLow !== null && refLow !== undefined && String(refLow).trim() !== "") {
        parsedLow = parseFiniteNumeric(refLow);
        if (parsedLow === null) {
          errors.push("Invalid reference_range_low.");
        } else {
          normalized.reference_range_low = parsedLow;
        }
      }
      if (
        refHigh !== null &&
        refHigh !== undefined &&
        String(refHigh).trim() !== ""
      ) {
        parsedHigh = parseFiniteNumeric(refHigh);
        if (parsedHigh === null) {
          errors.push("Invalid reference_range_high.");
        } else {
          normalized.reference_range_high = parsedHigh;
        }
      }
      if (parsedLow !== null && parsedHigh !== null && parsedHigh < parsedLow) {
        errors.push("reference_range_high must be >= reference_range_low.");
      }

      const refText = trimOrNull(rawPayload.reference_range_text);
      if (refText !== null) {
        if (refText.length > 160) {
          errors.push("reference_range_text exceeds 160 characters.");
        } else {
          normalized.reference_range_text = refText;
        }
      }

      const abnormalFlag =
        trimOrNull(rawPayload.abnormal_flag) ?? "not_specified";
      if (!LAB_ABNORMAL_FLAGS.includes(abnormalFlag as never)) {
        errors.push(`Unsupported abnormal_flag: ${abnormalFlag}`);
      } else {
        normalized.abnormal_flag = abnormalFlag;
      }

      const testDate =
        trimOrNull(rawPayload.test_date) ?? options.fallbackDocumentDate ?? null;
      if (testDate !== null) {
        if (!isValidIsoDateNotFuture(testDate)) {
          errors.push("test_date must be a valid past or today YYYY-MM-DD date.");
        } else {
          normalized.test_date = testDate;
        }
      } else if (options.mode !== "extracted") {
        errors.push("test_date or fallback document_date is required.");
      } else {
        uncertaintyNotice ??= "Test date was not clearly found in the document.";
      }

      const resultDate = trimOrNull(rawPayload.result_date);
      if (resultDate !== null) {
        if (!isValidIsoDateNotFuture(resultDate)) {
          errors.push("result_date must be a valid past or today YYYY-MM-DD date.");
        } else if (
          typeof normalized.test_date === "string" &&
          resultDate < normalized.test_date
        ) {
          errors.push("result_date cannot precede test_date.");
        } else {
          normalized.result_date = resultDate;
        }
      }

      const labName = trimOrNull(rawPayload.performing_laboratory);
      if (labName) normalized.performing_laboratory = labName.slice(0, 160);
      const clinician = trimOrNull(rawPayload.ordering_clinician);
      if (clinician) normalized.ordering_clinician = clinician.slice(0, 160);
      const specimen = trimOrNull(rawPayload.specimen_type);
      if (specimen) normalized.specimen_type = specimen.slice(0, 100);
      const notes = trimOrNull(rawPayload.clinical_notes);
      if (notes) normalized.clinical_notes = notes.slice(0, 1000);
      break;
    }

    case "measurement": {
      const measType = trimOrNull(rawPayload.measurement_type);
      if (!measType || !MEASUREMENT_TYPES.includes(measType as never)) {
        errors.push(`Unsupported measurement_type: ${measType ?? "missing"}`);
      } else {
        normalized.measurement_type = measType;
      }

      const measCategory =
        trimOrNull(rawPayload.measurement_category) ?? "vital_signs";
      if (!MEASUREMENT_CATEGORIES.includes(measCategory as never)) {
        errors.push(`Unsupported measurement_category: ${measCategory}`);
      } else {
        normalized.measurement_category = measCategory;
      }

      const measLabel = trimOrNull(rawPayload.measurement_label);
      if (measType === "other" && (!measLabel || measLabel.length < 2)) {
        errors.push("Custom measurement requires measurement_label (2..120 chars).");
      } else if (measLabel) {
        if (measLabel.length > 120) {
          errors.push("measurement_label exceeds 120 characters.");
        } else {
          normalized.measurement_label = measLabel;
        }
      }

      const parsedVal = parseFiniteNumeric(rawPayload.numeric_value);
      if (parsedVal === null || parsedVal <= 0 || parsedVal > 10000) {
        errors.push("Measurement numeric_value must be > 0 and <= 10000.");
      } else {
        normalized.numeric_value = parsedVal;
      }

      const rawSec = rawPayload.secondary_value;
      if (rawSec !== null && rawSec !== undefined && String(rawSec).trim() !== "") {
        const parsedSec = parseFiniteNumeric(rawSec);
        if (parsedSec === null || parsedSec <= 0 || parsedSec > 10000) {
          errors.push("Measurement secondary_value must be > 0 and <= 10000.");
        } else {
          normalized.secondary_value = parsedSec;
        }
      }

      if (measType === "blood_pressure") {
        const sec = normalized.secondary_value as number | undefined;
        if (
          sec === undefined ||
          parsedVal === null ||
          parsedVal <= sec
        ) {
          errors.push(
            "Blood pressure requires systolic numeric_value > diastolic secondary_value."
          );
        }
      }

      const unit = trimOrNull(rawPayload.unit);
      if (!unit || unit.length > 32) {
        errors.push("Measurement unit is required (1..32 chars).");
      } else if (measType && MEASUREMENT_TYPES.includes(measType as never)) {
        const allowed = getAllowedUnitsForMeasurementType(measType as never);
        if (allowed.length > 0 && !allowed.includes(unit)) {
          errors.push(
            `Unit "${unit}" is invalid for measurement_type "${measType}". Allowed: ${allowed.join(", ")}.`
          );
        } else {
          normalized.unit = unit;
        }
      } else {
        normalized.unit = unit;
      }

      const measuredAt =
        trimOrNull(rawPayload.measured_at) ??
        (options.fallbackDocumentDate
          ? `${options.fallbackDocumentDate}T00:00:00Z`
          : null);
      if (measuredAt !== null) {
        if (!isValidIsoTimestampNotFuture(measuredAt)) {
          errors.push("measured_at must be a valid non-future timestamp.");
        } else {
          normalized.measured_at = measuredAt;
        }
      } else if (options.mode !== "extracted") {
        errors.push("measured_at or document_date is required.");
      } else {
        uncertaintyNotice ??= "Measurement timestamp was not clearly found.";
      }

      const notes = trimOrNull(rawPayload.notes);
      if (notes) normalized.notes = notes.slice(0, 1000);
      break;
    }

    case "medication": {
      const medName = trimOrNull(rawPayload.medication_name);
      if (!medName || medName.length < 2 || medName.length > 160) {
        errors.push("medication_name must be 2 to 160 characters.");
      } else {
        normalized.medication_name = medName;
      }

      const medCategory =
        trimOrNull(rawPayload.medication_category) ?? "other";
      if (!MEDICATION_CATEGORIES.includes(medCategory as never)) {
        errors.push(`Unsupported medication_category: ${medCategory}`);
      } else {
        normalized.medication_category = medCategory;
      }

      const medType =
        trimOrNull(rawPayload.medication_type) ?? "prescription";
      if (!MEDICATION_TYPES.includes(medType as never)) {
        errors.push(`Unsupported medication_type: ${medType}`);
      } else {
        normalized.medication_type = medType;
      }

      const route = trimOrNull(rawPayload.route);
      if (route !== null) {
        if (!MEDICATION_ROUTES.includes(route as never)) {
          errors.push(`Unsupported medication route: ${route}`);
        } else {
          normalized.route = route;
        }
      }

      const strength = trimOrNull(rawPayload.strength);
      const strengthUnit = trimOrNull(rawPayload.strength_unit);
      if (strength !== null) {
        if (strength.length > 40) errors.push("strength exceeds 40 chars.");
        else normalized.strength = strength;
      }
      if (strengthUnit !== null) {
        if (!strength) {
          errors.push("strength_unit requires strength.");
        } else if (strengthUnit.length > 40) {
          errors.push("strength_unit exceeds 40 chars.");
        } else {
          normalized.strength_unit = strengthUnit;
        }
      }

      const dosageAmount = trimOrNull(rawPayload.dosage_amount);
      const dosageUnit = trimOrNull(rawPayload.dosage_unit);
      if ((dosageAmount === null) !== (dosageUnit === null)) {
        errors.push("dosage_amount and dosage_unit must be provided together.");
      } else if (dosageAmount !== null && dosageUnit !== null) {
        if (dosageAmount.length > 40 || dosageUnit.length > 40) {
          errors.push("dosage_amount and dosage_unit must be <= 40 chars.");
        } else {
          normalized.dosage_amount = dosageAmount;
          normalized.dosage_unit = dosageUnit;
        }
      }

      const frequency = trimOrNull(rawPayload.frequency);
      if (frequency !== null) {
        if (frequency.length > 120) errors.push("frequency exceeds 120 chars.");
        else normalized.frequency = frequency;
      }

      const instructions = trimOrNull(rawPayload.instructions);
      if (instructions !== null) {
        if (instructions.length > 500) {
          errors.push("instructions exceed 500 chars.");
        } else {
          normalized.instructions = instructions;
        }
      }

      const startDate = trimOrNull(rawPayload.start_date);
      if (startDate !== null) {
        if (!isValidIsoDateNotFuture(startDate, { allowFutureDays: 30 })) {
          errors.push("start_date is invalid or too far in the future.");
        } else {
          normalized.start_date = startDate;
        }
      }

      const endDate = trimOrNull(rawPayload.end_date);
      if (endDate !== null) {
        if (!ISO_DATE_RE.test(endDate) || endDate < "1900-01-01") {
          errors.push("end_date must be a valid date >= 1900-01-01.");
        } else if (
          typeof normalized.start_date === "string" &&
          endDate < normalized.start_date
        ) {
          errors.push("end_date cannot precede start_date.");
        } else {
          normalized.end_date = endDate;
        }
      }

      const rawStatus = trimOrNull(rawPayload.status);
      if (options.mode === "edited_confirm" && rawStatus !== null) {
        if (!MEDICATION_STATUSES.includes(rawStatus as never)) {
          errors.push(`Unsupported medication status: ${rawStatus}`);
        } else {
          normalized.status = rawStatus;
        }
      } else {
        // Clinical safety: imported prescriptions default to "prescribed", never "active".
        normalized.status = "prescribed";
      }

      const genericName = trimOrNull(rawPayload.generic_name);
      if (genericName) normalized.generic_name = genericName.slice(0, 160);
      const brandName = trimOrNull(rawPayload.brand_name);
      if (brandName) normalized.brand_name = brandName.slice(0, 160);
      const indication = trimOrNull(rawPayload.indication);
      if (indication) normalized.indication = indication.slice(0, 240);
      const clinician = trimOrNull(rawPayload.prescribing_clinician);
      if (clinician) normalized.prescribing_clinician = clinician.slice(0, 160);
      const org = trimOrNull(rawPayload.prescribing_organization);
      if (org) normalized.prescribing_organization = org.slice(0, 160);
      break;
    }

    case "encounter": {
      const title = trimOrNull(rawPayload.title);
      if (!title || title.length < 2 || title.length > 160) {
        errors.push("Visit title must be 2 to 160 characters.");
      } else {
        normalized.title = title;
      }

      const encType =
        trimOrNull(rawPayload.encounter_type) ?? "clinic_consultation";
      if (!ENCOUNTER_TYPES.includes(encType as never)) {
        errors.push(`Unsupported encounter_type: ${encType}`);
      } else {
        normalized.encounter_type = encType;
      }

      const encStatus = trimOrNull(rawPayload.status) ?? "completed";
      if (!ENCOUNTER_EDITABLE_STATUSES.includes(encStatus as never)) {
        errors.push(`Unsupported encounter status: ${encStatus}`);
      } else {
        normalized.status = encStatus;
      }

      const encDate =
        trimOrNull(rawPayload.encounter_date) ??
        options.fallbackDocumentDate ??
        null;
      if (encDate !== null) {
        const allowFuture = encStatus === "planned" ? 365 : 0;
        if (!isValidIsoDateNotFuture(encDate, { allowFutureDays: allowFuture })) {
          errors.push("encounter_date is invalid or out of allowed range.");
        } else {
          normalized.encounter_date = encDate;
        }
      } else if (options.mode !== "extracted") {
        errors.push("encounter_date or fallback document_date is required.");
      } else {
        uncertaintyNotice ??= "Visit date was not clearly stated.";
      }

      const endDate = trimOrNull(rawPayload.encounter_end_date);
      if (endDate !== null) {
        if (
          !ISO_DATE_RE.test(endDate) ||
          endDate < "1900-01-01" ||
          (typeof normalized.encounter_date === "string" &&
            endDate < normalized.encounter_date)
        ) {
          errors.push("encounter_end_date is invalid or before encounter_date.");
        } else {
          normalized.encounter_end_date = endDate;
        }
      }

      const facility = trimOrNull(rawPayload.facility_name);
      if (facility && facility.length >= 2) {
        normalized.facility_name = facility.slice(0, 160);
      }
      const clinician = trimOrNull(rawPayload.clinician_name);
      if (clinician && clinician.length >= 2) {
        normalized.clinician_name = clinician.slice(0, 120);
      }
      const summary = trimOrNull(rawPayload.clinical_summary);
      if (summary) normalized.clinical_summary = summary.slice(0, 4000);
      const treatmentSummary = trimOrNull(rawPayload.treatment_summary);
      if (treatmentSummary) {
        normalized.treatment_summary = treatmentSummary.slice(0, 2000);
      }
      const followUp = trimOrNull(rawPayload.follow_up_instructions);
      if (followUp) normalized.follow_up_instructions = followUp.slice(0, 2000);
      break;
    }

    case "condition": {
      const condName = trimOrNull(rawPayload.condition_name);
      if (!condName || condName.length < 2 || condName.length > 160) {
        errors.push("condition_name must be 2 to 160 characters.");
      } else {
        normalized.condition_name = condName;
      }

      const category = trimOrNull(rawPayload.category) ?? "other";
      if (!CONDITION_CATEGORIES.includes(category as never)) {
        errors.push(`Unsupported condition category: ${category}`);
      } else {
        normalized.category = category;
      }

      const rawStatus = trimOrNull(rawPayload.status);
      if (options.mode === "edited_confirm" && rawStatus !== null) {
        if (!CONDITION_STATUSES.includes(rawStatus as never)) {
          errors.push(`Unsupported condition status: ${rawStatus}`);
        } else {
          normalized.status = rawStatus;
        }
      } else {
        // Clinical safety: OCR never auto-diagnoses active disease without review.
        normalized.status = "under_investigation";
      }

      const severity = trimOrNull(rawPayload.severity) ?? "unknown";
      if (!CONDITION_SEVERITIES.includes(severity as never)) {
        errors.push(`Unsupported condition severity: ${severity}`);
      } else {
        normalized.severity = severity;
      }

      const diagDate = trimOrNull(rawPayload.diagnosis_date);
      if (diagDate !== null) {
        if (!isValidIsoDateNotFuture(diagDate)) {
          errors.push("diagnosis_date must be a valid non-future YYYY-MM-DD date.");
        } else {
          normalized.diagnosis_date = diagDate;
        }
      }

      const description = trimOrNull(rawPayload.description);
      if (description) normalized.description = description.slice(0, 1000);
      const symptoms = trimOrNull(rawPayload.symptoms);
      if (symptoms) normalized.symptoms = symptoms.slice(0, 1000);
      const org = trimOrNull(rawPayload.healthcare_organization);
      if (org) normalized.healthcare_organization = org.slice(0, 160);
      break;
    }

    case "allergy": {
      const allergenName = trimOrNull(rawPayload.allergen_name);
      if (!allergenName || allergenName.length < 2 || allergenName.length > 160) {
        errors.push("allergen_name must be 2 to 160 characters.");
      } else {
        normalized.allergen_name = allergenName;
      }

      const allergenCategory =
        trimOrNull(rawPayload.allergen_category) ?? "unknown";
      if (!ALLERGEN_CATEGORIES.includes(allergenCategory as never)) {
        errors.push(`Unsupported allergen_category: ${allergenCategory}`);
      } else {
        normalized.allergen_category = allergenCategory;
      }

      const rawReactionType = trimOrNull(rawPayload.reaction_type);
      if (options.mode === "edited_confirm" && rawReactionType !== null) {
        if (!ALLERGY_REACTION_TYPES.includes(rawReactionType as never)) {
          errors.push(`Unsupported allergy reaction_type: ${rawReactionType}`);
        } else {
          normalized.reaction_type = rawReactionType;
        }
      } else {
        normalized.reaction_type = "suspected_allergy";
      }

      const severity = trimOrNull(rawPayload.severity) ?? "unknown";
      if (!ALLERGY_SEVERITIES.includes(severity as never)) {
        errors.push(`Unsupported allergy severity: ${severity}`);
      } else {
        normalized.severity = severity;
      }

      const rawStatus = trimOrNull(rawPayload.status);
      if (options.mode === "edited_confirm" && rawStatus !== null) {
        if (!ALLERGY_STATUSES.includes(rawStatus as never)) {
          errors.push(`Unsupported allergy status: ${rawStatus}`);
        } else {
          normalized.status = rawStatus;
        }
      } else {
        normalized.status = "under_investigation";
      }

      const firstRxDate = trimOrNull(rawPayload.first_reaction_date);
      if (firstRxDate !== null) {
        if (!isValidIsoDateNotFuture(firstRxDate)) {
          errors.push("first_reaction_date must be a valid non-future date.");
        } else {
          normalized.first_reaction_date = firstRxDate;
        }
      }

      const symptoms = trimOrNull(rawPayload.symptoms);
      if (symptoms) normalized.symptoms = symptoms.slice(0, 1000);
      const trigger = trimOrNull(rawPayload.known_trigger);
      if (trigger) normalized.known_trigger = trigger.slice(0, 300);
      const notes = trimOrNull(rawPayload.notes);
      if (notes) normalized.notes = notes.slice(0, 1000);
      break;
    }

    case "document_metadata": {
      const title = trimOrNull(rawPayload.title);
      if (title !== null) {
        if (title.length < 2 || title.length > 160) {
          errors.push("Document title must be 2 to 160 characters.");
        } else {
          normalized.title = title;
        }
      }

      const category = trimOrNull(rawPayload.category);
      if (category !== null) {
        if (!DOCUMENT_CATEGORIES.includes(category as never)) {
          errors.push(`Unsupported document category: ${category}`);
        } else {
          normalized.category = category;
        }
      }

      const docDate = trimOrNull(rawPayload.document_date);
      if (docDate !== null) {
        if (!isValidIsoDateNotFuture(docDate)) {
          errors.push("document_date must be a valid non-future date.");
        } else {
          normalized.document_date = docDate;
        }
      }

      const org = trimOrNull(rawPayload.issuing_organization);
      if (org !== null) {
        if (org.length > 160) {
          errors.push("issuing_organization exceeds 160 chars.");
        } else {
          normalized.issuing_organization = org;
        }
      }

      const auth = trimOrNull(rawPayload.issuing_authority);
      if (auth !== null) {
        if (auth.length > 160) {
          errors.push("issuing_authority exceeds 160 chars.");
        } else {
          normalized.issuing_authority = auth;
        }
      }

      const desc = trimOrNull(rawPayload.description);
      if (desc !== null) {
        if (desc.length > 1000) {
          errors.push("description exceeds 1000 chars.");
        } else {
          normalized.description = desc;
        }
      }

      if (Object.keys(normalized).length === 0) {
        errors.push("document_metadata candidate must contain at least one field.");
      }
      break;
    }
  }

  return {
    ok: errors.length === 0 && Object.keys(normalized).length > 0,
    normalizedPayload: normalized,
    errors,
    uncertaintyNotice,
  };
}

export interface ValidatedExtractionCandidate {
  candidateType: ExtractionCandidateType;
  extractedPayload: Record<string, unknown>;
  sourcePageNumber: number | null;
  sourceBoundingBox: NormalizedBoundingBox | null;
  sourceExcerpt: string | null;
  extractionConfidence: number | null;
  uncertaintyReason: string | null;
  suggestedProvenanceSource: SuggestedProvenanceSource;
}

export interface BatchValidationResult {
  validCandidates: ValidatedExtractionCandidate[];
  rejectedItemsCount: number;
  validationWarnings: string[];
}

/**
 * Filters and normalizes raw structured extraction candidates before persistence.
 * Malformed items are cleanly dropped with warnings rather than polluting review queues
 * or inventing clinical values.
 */
export function validateExtractionBatchResponse(
  rawItems: unknown,
  fallbackDocumentDate?: string | null
): BatchValidationResult {
  if (!Array.isArray(rawItems)) {
    return {
      validCandidates: [],
      rejectedItemsCount: 1,
      validationWarnings: [
        "Structured extractor returned a non-array response; skipped safely.",
      ],
    };
  }

  const validCandidates: ValidatedExtractionCandidate[] = [];
  const validationWarnings: string[] = [];
  let rejectedItemsCount = 0;

  for (const rawItem of rawItems) {
    const parsedEnvelope = extractionEnvelopeSchema.safeParse(rawItem);
    if (!parsedEnvelope.success) {
      rejectedItemsCount += 1;
      validationWarnings.push(
        "Skipped malformed extraction candidate envelope."
      );
      continue;
    }

    const env = parsedEnvelope.data;
    const payloadCheck = validateCandidatePayload(env.candidateType, env.payload, {
      mode: "extracted",
      fallbackDocumentDate,
    });

    if (!payloadCheck.ok) {
      rejectedItemsCount += 1;
      validationWarnings.push(
        `Skipped invalid ${env.candidateType} candidate: ${payloadCheck.errors.join("; ")}`
      );
      continue;
    }

    const combinedUncertainty =
      env.uncertaintyReason ?? payloadCheck.uncertaintyNotice ?? null;

    validCandidates.push({
      candidateType: env.candidateType,
      extractedPayload: payloadCheck.normalizedPayload,
      sourcePageNumber: env.sourcePageNumber,
      sourceBoundingBox: env.sourceBoundingBox,
      sourceExcerpt: env.sourceExcerpt,
      extractionConfidence: env.extractionConfidence,
      uncertaintyReason: combinedUncertainty,
      suggestedProvenanceSource: env.suggestedProvenanceSource,
    });
  }

  return {
    validCandidates,
    rejectedItemsCount,
    validationWarnings,
  };
}
