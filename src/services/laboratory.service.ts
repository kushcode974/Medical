import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import {
  laboratoryFilterSchema,
  type LaboratoryFilterInput,
  type ValidatedLaboratoryResultInput,
} from "@/lib/validations/laboratory";
import {
  assertPatientOwnsEncounterAndDocument,
  type MeasurementEncounterSummary,
} from "@/services/measurements.service";
import type { SafeLinkedDocumentSummary } from "@/services/medical-history.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import {
  listPatientAuditHistory,
  type AuditServiceResult,
  type PatientAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type {
  Database,
  LabAbnormalFlag,
  PatientLaboratoryResultRow,
  PatientLaboratoryResultUpdate,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface LaboratoryTrendPoint {
  id: string;
  testDate: string;
  numericValue: number;
  unit: string;
  abnormalFlag: LabAbnormalFlag;
  referenceRangeLow: number | null;
  referenceRangeHigh: number | null;
  referenceRangeText: string | null;
  performingLaboratory: string | null;
}

export interface LaboratoryTrendSeries {
  testName: string;
  selectedUnit: string | null;
  availableUnits: string[];
  excludedIncompatibleCount: number;
  nonComparableCount: number;
  points: LaboratoryTrendPoint[];
  referenceLow: number | null;
  referenceHigh: number | null;
  referenceRangeText: string | null;
}

export interface ComparableLabTestGroup {
  normalizedName: string;
  displayName: string;
  totalCount: number;
  numericCount: number;
}

export interface LaboratoryRegistryData {
  profile: PatientProfileRow;
  results: PatientLaboratoryResultRow[];
  encounters: MeasurementEncounterSummary[];
  documents: SafeLinkedDocumentSummary[];
  encountersById: Record<string, MeasurementEncounterSummary>;
  documentsById: Record<string, SafeLinkedDocumentSummary>;
  comparableTests: ComparableLabTestGroup[];
  summary: {
    totalCount: number;
    numericCount: number;
    qualitativeOrTextCount: number;
    flaggedCount: number;
    verifiedCount: number;
    unverifiedCount: number;
    mostRecentTestDate: string | null;
  };
}

export function filterAndSortLaboratoryResults(
  results: PatientLaboratoryResultRow[],
  rawFilter?: Partial<LaboratoryFilterInput>
): PatientLaboratoryResultRow[] {
  const parsed = laboratoryFilterSchema.safeParse(rawFilter ?? {});
  const filter: LaboratoryFilterInput = parsed.success
    ? parsed.data
    : {
        query: "",
        category: "all",
        resultType: "all",
        flaggedOnly: false,
        sortBy: "test_date_desc",
      };

  const q = filter.query.toLowerCase();

  const filtered = results.filter((row) => {
    if (filter.category !== "all" && row.test_category !== filter.category) {
      return false;
    }
    if (filter.resultType !== "all" && row.result_type !== filter.resultType) {
      return false;
    }
    if (
      filter.flaggedOnly &&
      (row.abnormal_flag === "not_specified" || row.abnormal_flag === "normal")
    ) {
      return false;
    }
    if (q.length > 0) {
      const searchable = [
        row.test_name,
        row.test_category.replace(/_/g, " "),
        row.result_text,
        row.qualitative_value,
        row.numeric_value !== null ? String(row.numeric_value) : null,
        row.unit,
        row.specimen_type,
        row.performing_laboratory,
        row.ordering_clinician,
        row.clinical_notes,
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
    if (filter.sortBy === "test_date_asc") {
      const cmp = a.test_date.localeCompare(b.test_date);
      return cmp !== 0 ? cmp : a.created_at.localeCompare(b.created_at);
    }
    if (filter.sortBy === "name_asc") {
      const cmp = a.test_name.localeCompare(b.test_name);
      if (cmp !== 0) return cmp;
    }
    const cmp = b.test_date.localeCompare(a.test_date);
    return cmp !== 0 ? cmp : b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Prepares comparable numeric trend points for a named laboratory test.
 * Never mixes incompatible units or converts qualitative/text values into numbers.
 */
export function buildLaboratoryTrendSeries(
  results: PatientLaboratoryResultRow[],
  testName: string,
  preferredUnit?: string
): LaboratoryTrendSeries {
  const normalizedTarget = testName.trim().toLowerCase();
  const testRows = results.filter(
    (row) => row.test_name.trim().toLowerCase() === normalizedTarget
  );

  const numericRows = testRows.filter(
    (row) => row.result_type === "numeric" && row.numeric_value !== null
  );
  const nonComparableCount = testRows.length - numericRows.length;

  if (numericRows.length === 0) {
    return {
      testName: testRows[0]?.test_name ?? testName,
      selectedUnit: null,
      availableUnits: [],
      excludedIncompatibleCount: 0,
      nonComparableCount,
      points: [],
      referenceLow: null,
      referenceHigh: null,
      referenceRangeText: null,
    };
  }

  const unitCounts = new Map<string, number>();
  for (const row of numericRows) {
    const unitKey = row.unit?.trim() || "(no unit)";
    unitCounts.set(unitKey, (unitCounts.get(unitKey) ?? 0) + 1);
  }

  const availableUnits = Array.from(unitCounts.keys());
  const selectedUnit =
    preferredUnit && availableUnits.includes(preferredUnit)
      ? preferredUnit
      : [...unitCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const comparableRows = selectedUnit
    ? numericRows.filter((row) => (row.unit?.trim() || "(no unit)") === selectedUnit)
    : [];
  const excludedIncompatibleCount = numericRows.length - comparableRows.length;

  const sortedAsc = [...comparableRows].sort((a, b) => {
    const cmp = a.test_date.localeCompare(b.test_date);
    return cmp !== 0 ? cmp : a.created_at.localeCompare(b.created_at);
  });

  const points: LaboratoryTrendPoint[] = sortedAsc.map((row) => ({
    id: row.id,
    testDate: row.test_date,
    numericValue: Number(row.numeric_value),
    unit: row.unit?.trim() || "",
    abnormalFlag: row.abnormal_flag,
    referenceRangeLow:
      row.reference_range_low !== null ? Number(row.reference_range_low) : null,
    referenceRangeHigh:
      row.reference_range_high !== null
        ? Number(row.reference_range_high)
        : null,
    referenceRangeText: row.reference_range_text,
    performingLaboratory: row.performing_laboratory,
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
    testName: comparableRows[0]?.test_name ?? testRows[0]?.test_name ?? testName,
    selectedUnit,
    availableUnits,
    excludedIncompatibleCount,
    nonComparableCount,
    points,
    referenceLow: lastWithBounds?.referenceRangeLow ?? null,
    referenceHigh: lastWithBounds?.referenceRangeHigh ?? null,
    referenceRangeText: lastWithBounds?.referenceRangeText ?? null,
  };
}

export async function getLaboratoryRegistryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<LaboratoryRegistryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [labRes, encRes, docsRes] = await Promise.all([
      supabase
        .from("patient_laboratory_results")
        .select("*")
        .eq("patient_id", profile.id)
        .order("test_date", { ascending: false })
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

    const firstError = labRes.error ?? encRes.error ?? docsRes.error;
    if (firstError) {
      const mapped = mapDatabaseError(firstError);
      if (mapped.code === "schema_not_migrated") {
        return {
          ok: false,
          error: {
            code: "schema_not_migrated",
            message:
              "Laboratory tables are not initialized on Supabase yet. Apply supabase/migrations/202612110009_measurements_and_laboratory_history.sql in the Supabase SQL Editor.",
          },
        };
      }
      return { ok: false, error: mapped };
    }

    const results = labRes.data ?? [];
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

    const testGroupMap = new Map<string, ComparableLabTestGroup>();
    for (const row of results) {
      const key = row.test_name.trim().toLowerCase();
      const existing = testGroupMap.get(key);
      const isNumeric = row.result_type === "numeric" && row.numeric_value !== null;
      if (existing) {
        existing.totalCount += 1;
        if (isNumeric) existing.numericCount += 1;
      } else {
        testGroupMap.set(key, {
          normalizedName: key,
          displayName: row.test_name.trim(),
          totalCount: 1,
          numericCount: isNumeric ? 1 : 0,
        });
      }
    }

    const comparableTests = Array.from(testGroupMap.values()).sort(
      (a, b) =>
        b.numericCount - a.numericCount ||
        a.displayName.localeCompare(b.displayName)
    );

    const verifiedCount = results.filter(
      (r) => r.verification_status === "verified"
    ).length;

    return {
      ok: true,
      data: {
        profile,
        results,
        encounters,
        documents,
        encountersById,
        documentsById,
        comparableTests,
        summary: {
          totalCount: results.length,
          numericCount: results.filter((r) => r.result_type === "numeric")
            .length,
          qualitativeOrTextCount: results.filter(
            (r) => r.result_type !== "numeric"
          ).length,
          flaggedCount: results.filter(
            (r) =>
              r.abnormal_flag !== "not_specified" &&
              r.abnormal_flag !== "normal"
          ).length,
          verifiedCount,
          unverifiedCount: results.length - verifiedCount,
          mostRecentTestDate: results[0]?.test_date ?? null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createLaboratoryResultEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: ValidatedLaboratoryResultInput
): Promise<DbResult<PatientLaboratoryResultRow>> {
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

  const resolvedResultText =
    input.resultType === "numeric"
      ? input.resultText
      : input.resultText ??
        (input.qualitativeValue ? input.qualitativeValue.replace(/_/g, " ") : null);

  try {
    const { data, error } = await supabase
      .from("patient_laboratory_results")
      .insert({
        patient_id: profileResult.data.id,
        test_name: input.testName,
        test_category: input.testCategory,
        result_type: input.resultType,
        numeric_value:
          input.resultType === "numeric" ? input.numericValue : null,
        result_text: resolvedResultText,
        qualitative_value:
          input.resultType === "qualitative" ? input.qualitativeValue : null,
        unit: input.unit,
        reference_range_text: input.referenceRangeText,
        reference_range_low: input.referenceRangeLow,
        reference_range_high: input.referenceRangeHigh,
        abnormal_flag: input.abnormalFlag,
        specimen_type: input.specimenType,
        performing_laboratory: input.performingLaboratory,
        ordering_clinician: input.orderingClinician,
        test_date: input.testDate,
        result_date: input.resultDate,
        clinical_notes: input.clinicalNotes,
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

export async function updateLaboratoryResultEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  resultId: string,
  input: ValidatedLaboratoryResultInput
): Promise<DbResult<PatientLaboratoryResultRow>> {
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
      .from("patient_laboratory_results")
      .select("id, source, verification_status")
      .eq("id", resultId)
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
            "The laboratory result record could not be found in your MedPass account.",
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

    const resolvedResultText =
      input.resultType === "numeric"
        ? input.resultText
        : input.resultText ??
          (input.qualitativeValue ? input.qualitativeValue.replace(/_/g, " ") : null);

    // Strictly includes only columns permitted by Migration 0009 column-level UPDATE grant.
    const updatePayload: PatientLaboratoryResultUpdate = {
      test_name: input.testName,
      test_category: input.testCategory,
      result_type: input.resultType,
      numeric_value: input.resultType === "numeric" ? input.numericValue : null,
      result_text: resolvedResultText,
      qualitative_value:
        input.resultType === "qualitative" ? input.qualitativeValue : null,
      unit: input.unit,
      reference_range_text: input.referenceRangeText,
      reference_range_low: input.referenceRangeLow,
      reference_range_high: input.referenceRangeHigh,
      abnormal_flag: input.abnormalFlag,
      specimen_type: input.specimenType,
      performing_laboratory: input.performingLaboratory,
      ordering_clinician: input.orderingClinician,
      test_date: input.testDate,
      result_date: input.resultDate,
      clinical_notes: input.clinicalNotes,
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
      .from("patient_laboratory_results")
      .update(updatePayload)
      .eq("id", resultId)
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

export async function deleteLaboratoryResultEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  resultId: string
): Promise<DbResult<true>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_laboratory_results")
      .select("id, source, verification_status")
      .eq("id", resultId)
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
            "The laboratory result record could not be found in your MedPass account.",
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
      .from("patient_laboratory_results")
      .delete()
      .eq("id", resultId)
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
            "The laboratory result record could not be found in your MedPass account.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function getLaboratoryAuditHistory(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  resultId?: string,
  limit = 25
): Promise<AuditServiceResult<PatientAuditHistoryItem[]>> {
  return listPatientAuditHistory(supabase, {
    entityType: "laboratory_result",
    entityId: resultId,
    limit,
    expectedUserId: verifiedUserId,
  });
}
