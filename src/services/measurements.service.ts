import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import {
  calculateBmiFromMeasurements,
  getCategoryForMeasurementType,
  measurementFilterSchema,
  type MeasurementFilterInput,
  type ValidatedMeasurementInput,
} from "@/lib/validations/measurements";
import type { SafeLinkedDocumentSummary } from "@/services/medical-history.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import {
  listPatientAuditHistory,
  type AuditServiceResult,
  type PatientAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type {
  Database,
  MedicalEncounterRow,
  MeasurementType,
  PatientMeasurementRow,
  PatientMeasurementUpdate,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export type MeasurementEncounterSummary = Pick<
  MedicalEncounterRow,
  | "id"
  | "title"
  | "encounter_type"
  | "encounter_date"
  | "status"
  | "facility_name"
  | "clinician_name"
>;

export interface MeasurementTrendPoint {
  id: string;
  measuredAt: string;
  dateLabel: string;
  numericValue: number;
  secondaryValue: number | null;
  unit: string;
  isCalculated: boolean;
  referenceRangeLow: number | null;
  referenceRangeHigh: number | null;
  referenceRangeText: string | null;
}

export interface MeasurementTrendSeries {
  measurementType: MeasurementType;
  selectedUnit: string | null;
  availableUnits: string[];
  excludedIncompatibleCount: number;
  points: MeasurementTrendPoint[];
  referenceLow: number | null;
  referenceHigh: number | null;
  referenceRangeText: string | null;
}

export interface CalculatedBmiPreview {
  bmi: number;
  heightRecord: PatientMeasurementRow;
  weightRecord: PatientMeasurementRow;
  measuredAtNote: string;
}

export interface MeasurementsRegistryData {
  profile: PatientProfileRow;
  measurements: PatientMeasurementRow[];
  encounters: MeasurementEncounterSummary[];
  documents: SafeLinkedDocumentSummary[];
  encountersById: Record<string, MeasurementEncounterSummary>;
  documentsById: Record<string, SafeLinkedDocumentSummary>;
  latestByType: Partial<Record<MeasurementType, PatientMeasurementRow>>;
  calculatedBmiPreview: CalculatedBmiPreview | null;
  summary: {
    totalCount: number;
    vitalSignsCount: number;
    bodyMeasurementsCount: number;
    otherCount: number;
    verifiedCount: number;
    unverifiedCount: number;
    mostRecentAt: string | null;
  };
}

/**
 * Verifies same-patient ownership for optional encounter and document references
 * before writing measurement or laboratory records.
 */
export async function assertPatientOwnsEncounterAndDocument(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedEncounterId: string | null,
  relatedDocumentId: string | null
): Promise<DbResult<true>> {
  if (relatedEncounterId) {
    const { data, error } = await supabase
      .from("medical_encounters")
      .select("id")
      .eq("id", relatedEncounterId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected medical encounter does not belong to your MedPass account.",
        },
      };
    }
  }

  if (relatedDocumentId) {
    const { data, error } = await supabase
      .from("medical_documents")
      .select("id")
      .eq("id", relatedDocumentId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected medical document does not belong to your MedPass account.",
        },
      };
    }
  }

  return { ok: true, data: true };
}

export function filterAndSortMeasurements(
  measurements: PatientMeasurementRow[],
  rawFilter?: Partial<MeasurementFilterInput>
): PatientMeasurementRow[] {
  const parsed = measurementFilterSchema.safeParse(rawFilter ?? {});
  const filter: MeasurementFilterInput = parsed.success
    ? parsed.data
    : { query: "", category: "all", measurementType: "all", sortBy: "measured_desc" };

  const q = filter.query.toLowerCase();
  const filtered = measurements.filter((m) => {
    if (filter.category !== "all" && m.measurement_category !== filter.category) {
      return false;
    }
    if (
      filter.measurementType !== "all" &&
      m.measurement_type !== filter.measurementType
    ) {
      return false;
    }
    if (q.length > 0) {
      const searchable = [
        m.measurement_type.replace(/_/g, " "),
        m.measurement_label,
        m.unit,
        m.notes,
        m.source_details,
        m.reference_range_text,
        String(m.numeric_value),
        m.secondary_value !== null ? String(m.secondary_value) : null,
      ]
        .filter((v): v is string => Boolean(v))
        .join(" ")
        .toLowerCase();
      if (!searchable.includes(q)) {
        return false;
      }
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (filter.sortBy === "measured_asc") {
      const diff = Date.parse(a.measured_at) - Date.parse(b.measured_at);
      return diff !== 0 ? diff : a.created_at.localeCompare(b.created_at);
    }
    if (filter.sortBy === "type_asc") {
      const cmp = a.measurement_type.localeCompare(b.measurement_type);
      if (cmp !== 0) return cmp;
    }
    const diff = Date.parse(b.measured_at) - Date.parse(a.measured_at);
    return diff !== 0 ? diff : b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Prepares comparable chronological trend points for a single measurement type.
 * Strictly separates incompatible units instead of plotting mismatched quantities together.
 */
export function buildMeasurementTrendSeries(
  measurements: PatientMeasurementRow[],
  measurementType: MeasurementType,
  preferredUnit?: string
): MeasurementTrendSeries {
  const typeRows = measurements.filter(
    (m) => m.measurement_type === measurementType
  );

  if (typeRows.length === 0) {
    return {
      measurementType,
      selectedUnit: null,
      availableUnits: [],
      excludedIncompatibleCount: 0,
      points: [],
      referenceLow: null,
      referenceHigh: null,
      referenceRangeText: null,
    };
  }

  const unitCounts = new Map<string, number>();
  for (const row of typeRows) {
    unitCounts.set(row.unit, (unitCounts.get(row.unit) ?? 0) + 1);
  }

  const availableUnits = Array.from(unitCounts.keys());
  const selectedUnit =
    preferredUnit && availableUnits.includes(preferredUnit)
      ? preferredUnit
      : [...unitCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const matchingRows = selectedUnit
    ? typeRows.filter((row) => row.unit === selectedUnit)
    : [];
  const excludedIncompatibleCount = typeRows.length - matchingRows.length;

  const sortedAsc = [...matchingRows].sort((a, b) => {
    const tDiff = Date.parse(a.measured_at) - Date.parse(b.measured_at);
    return tDiff !== 0 ? tDiff : a.created_at.localeCompare(b.created_at);
  });

  const points: MeasurementTrendPoint[] = sortedAsc.map((row) => ({
    id: row.id,
    measuredAt: row.measured_at,
    dateLabel: row.measured_at.slice(0, 10),
    numericValue: Number(row.numeric_value),
    secondaryValue:
      row.secondary_value !== null ? Number(row.secondary_value) : null,
    unit: row.unit,
    isCalculated: row.is_calculated,
    referenceRangeLow:
      row.reference_range_low !== null ? Number(row.reference_range_low) : null,
    referenceRangeHigh:
      row.reference_range_high !== null
        ? Number(row.reference_range_high)
        : null,
    referenceRangeText: row.reference_range_text,
  }));

  const lastWithBounds = [...points]
    .reverse()
    .find(
      (p) =>
        p.referenceRangeLow !== null ||
        p.referenceRangeHigh !== null ||
        p.referenceRangeText !== null
    );

  return {
    measurementType,
    selectedUnit,
    availableUnits,
    excludedIncompatibleCount,
    points,
    referenceLow: lastWithBounds?.referenceRangeLow ?? null,
    referenceHigh: lastWithBounds?.referenceRangeHigh ?? null,
    referenceRangeText: lastWithBounds?.referenceRangeText ?? null,
  };
}

export async function getMeasurementsRegistryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<MeasurementsRegistryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [measRes, encRes, docsRes] = await Promise.all([
      supabase
        .from("patient_measurements")
        .select("*")
        .eq("patient_id", profile.id)
        .order("measured_at", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("medical_encounters")
        .select(
          "id, title, encounter_type, encounter_date, status, facility_name, clinician_name"
        )
        .eq("patient_id", profile.id)
        .not("status", "in", "(archived,entered_in_error)")
        .order("encounter_date", { ascending: false }),
      supabase
        .from("medical_documents")
        .select(
          "id, title, category, document_date, mime_type, file_size, source, verification_status, created_at"
        )
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: false }),
    ]);

    const firstError = measRes.error ?? encRes.error ?? docsRes.error;
    if (firstError) {
      const mapped = mapDatabaseError(firstError);
      if (mapped.code === "schema_not_migrated") {
        return {
          ok: false,
          error: {
            code: "schema_not_migrated",
            message:
              "Measurements tables are not initialized on Supabase yet. Apply supabase/migrations/202612110009_measurements_and_laboratory_history.sql in the Supabase SQL Editor.",
          },
        };
      }
      return { ok: false, error: mapped };
    }

    const measurements = measRes.data ?? [];
    const encounters = (encRes.data ?? []) as MeasurementEncounterSummary[];
    const documents = (docsRes.data ?? []) as SafeLinkedDocumentSummary[];

    const encountersById: Record<string, MeasurementEncounterSummary> = {};
    for (const enc of encounters) {
      encountersById[enc.id] = enc;
    }

    const documentsById: Record<string, SafeLinkedDocumentSummary> = {};
    for (const doc of documents) {
      documentsById[doc.id] = doc;
    }

    const latestByType: Partial<Record<MeasurementType, PatientMeasurementRow>> =
      {};
    for (const m of measurements) {
      if (!latestByType[m.measurement_type]) {
        latestByType[m.measurement_type] = m;
      }
    }

    let calculatedBmiPreview: CalculatedBmiPreview | null = null;
    const latestHeight = latestByType.height;
    const latestWeight = latestByType.weight;
    if (latestHeight && latestWeight) {
      const calc = calculateBmiFromMeasurements({
        heightValue: Number(latestHeight.numeric_value),
        heightUnit: latestHeight.unit,
        weightValue: Number(latestWeight.numeric_value),
        weightUnit: latestWeight.unit,
      });
      if (calc) {
        calculatedBmiPreview = {
          bmi: calc.bmi,
          heightRecord: latestHeight,
          weightRecord: latestWeight,
          measuredAtNote: `Derived from Height (${latestHeight.numeric_value} ${latestHeight.unit}) & Weight (${latestWeight.numeric_value} ${latestWeight.unit})`,
        };
      }
    }

    const verifiedCount = measurements.filter(
      (m) => m.verification_status === "verified"
    ).length;

    return {
      ok: true,
      data: {
        profile,
        measurements,
        encounters,
        documents,
        encountersById,
        documentsById,
        latestByType,
        calculatedBmiPreview,
        summary: {
          totalCount: measurements.length,
          vitalSignsCount: measurements.filter(
            (m) => m.measurement_category === "vital_signs"
          ).length,
          bodyMeasurementsCount: measurements.filter(
            (m) => m.measurement_category === "body_measurement"
          ).length,
          otherCount: measurements.filter(
            (m) => m.measurement_category === "other"
          ).length,
          verifiedCount,
          unverifiedCount: measurements.length - verifiedCount,
          mostRecentAt: measurements[0]?.measured_at ?? null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createMeasurementEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: ValidatedMeasurementInput
): Promise<DbResult<PatientMeasurementRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    input.source ? { source: input.source } : {},
    { defaultSource: "patient_reported" }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const ownership = await assertPatientOwnsEncounterAndDocument(
    supabase,
    profileResult.data.id,
    input.relatedEncounterId,
    input.relatedDocumentId
  );
  if (!ownership.ok) {
    return ownership;
  }

  try {
    const resolvedCategory =
      input.measurementCategory ??
      getCategoryForMeasurementType(input.measurementType);

    const { data, error } = await supabase
      .from("patient_measurements")
      .insert({
        patient_id: profileResult.data.id,
        measurement_category: resolvedCategory,
        measurement_type: input.measurementType,
        measurement_label: input.measurementLabel,
        numeric_value: input.numericValue,
        secondary_value: input.secondaryValue,
        unit: input.unit,
        measured_at: input.measuredAt,
        reference_range_text: input.referenceRangeText,
        reference_range_low: input.referenceRangeLow,
        reference_range_high: input.referenceRangeHigh,
        is_calculated: input.isCalculated,
        notes: input.notes,
        related_encounter_id: input.relatedEncounterId,
        related_document_id: input.relatedDocumentId,
        source: provenanceResult.source,
        source_details: input.sourceDetails,
        verification_status: "unverified",
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateMeasurementEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  measurementId: string,
  input: ValidatedMeasurementInput
): Promise<DbResult<PatientMeasurementRow>> {
  const provenanceResult = validatePatientProvenanceInput(
    input.source ? { source: input.source } : {},
    { defaultSource: "patient_reported" }
  );
  if (!provenanceResult.ok) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: provenanceResult.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_measurements")
      .select("id, source, verification_status")
      .eq("id", measurementId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message:
            "The measurement record could not be found in your MedPass account.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "edit",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const ownership = await assertPatientOwnsEncounterAndDocument(
      supabase,
      profileResult.data.id,
      input.relatedEncounterId,
      input.relatedDocumentId
    );
    if (!ownership.ok) {
      return ownership;
    }

    const resolvedCategory =
      input.measurementCategory ??
      getCategoryForMeasurementType(input.measurementType);

    // Strictly includes only columns permitted by Migration 0009 column-level UPDATE grant.
    const updatePayload: PatientMeasurementUpdate = {
      measurement_category: resolvedCategory,
      measurement_type: input.measurementType,
      measurement_label: input.measurementLabel,
      numeric_value: input.numericValue,
      secondary_value: input.secondaryValue,
      unit: input.unit,
      measured_at: input.measuredAt,
      reference_range_text: input.referenceRangeText,
      reference_range_low: input.referenceRangeLow,
      reference_range_high: input.referenceRangeHigh,
      is_calculated: input.isCalculated,
      notes: input.notes,
      related_encounter_id: input.relatedEncounterId,
      related_document_id: input.relatedDocumentId,
      source: resolvePreservedSourceOnUpdate(
        existing.source,
        input.source,
        provenanceResult.source
      ),
      source_details: input.sourceDetails,
    };

    const { data, error } = await supabase
      .from("patient_measurements")
      .update(updatePayload)
      .eq("id", measurementId)
      .eq("patient_id", profileResult.data.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function deleteMeasurementEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  measurementId: string
): Promise<DbResult<true>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_measurements")
      .select("id, source, verification_status")
      .eq("id", measurementId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message:
            "The measurement record could not be found in your MedPass account.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "delete",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const { data, error } = await supabase
      .from("patient_measurements")
      .delete()
      .eq("id", measurementId)
      .eq("patient_id", profileResult.data.id)
      .select("id")
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }
    if (!data) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message:
            "The measurement record could not be found in your MedPass account.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function getMeasurementAuditHistory(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  measurementId?: string,
  limit = 25
): Promise<AuditServiceResult<PatientAuditHistoryItem[]>> {
  return listPatientAuditHistory(supabase, {
    entityType: "measurement",
    entityId: measurementId,
    limit,
    expectedUserId: verifiedUserId,
  });
}
