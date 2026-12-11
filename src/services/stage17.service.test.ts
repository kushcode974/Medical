import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import {
  buildMeasurementTrendSeries,
  createMeasurementEntry,
  deleteMeasurementEntry,
  filterAndSortMeasurements,
  getMeasurementAuditHistory,
  getMeasurementsRegistryData,
  updateMeasurementEntry,
} from "@/services/measurements.service";
import {
  buildLaboratoryTrendSeries,
  createLaboratoryResultEntry,
  deleteLaboratoryResultEntry,
  filterAndSortLaboratoryResults,
  getLaboratoryAuditHistory,
  getLaboratoryRegistryData,
  updateLaboratoryResultEntry,
} from "@/services/laboratory.service";
import type {
  Database,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const ENCOUNTER_ID = "33333333-3333-4333-8333-333333333333";
const DOCUMENT_ID = "44444444-4444-4444-8444-444444444444";
const MEAS_ID = "55555555-5555-4555-8555-555555555555";
const LAB_ID = "66666666-6666-4666-8666-666666666666";

const sampleProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: null,
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 165,
  weight_kg: 62,
  measurements_recorded_at: "2026-12-01",
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "no_known_allergies",
  allergy_declaration_updated_at: "2026-12-01T09:00:00Z",
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-01T09:00:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T09:00:00Z",
};

const sampleMeasurements: PatientMeasurementRow[] = [
  {
    id: MEAS_ID,
    patient_id: PROFILE_ID,
    measurement_category: "vital_signs",
    measurement_type: "blood_pressure",
    measurement_label: null,
    numeric_value: 118,
    secondary_value: 76,
    unit: "mmHg",
    measured_at: "2026-12-10T09:00:00Z",
    reference_range_text: "< 120/80 mmHg",
    reference_range_low: 90,
    reference_range_high: 120,
    is_calculated: false,
    notes: "Resting morning reading",
    related_encounter_id: ENCOUNTER_ID,
    related_document_id: null,
    source: "patient_reported",
    source_details: "Home cuff",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-10T09:05:00Z",
    updated_at: "2026-12-10T09:05:00Z",
  },
  {
    id: "meas-weight-1",
    patient_id: PROFILE_ID,
    measurement_category: "body_measurement",
    measurement_type: "weight",
    measurement_label: null,
    numeric_value: 65,
    secondary_value: null,
    unit: "kg",
    measured_at: "2026-12-08T08:00:00Z",
    reference_range_text: null,
    reference_range_low: null,
    reference_range_high: null,
    is_calculated: false,
    notes: null,
    related_encounter_id: null,
    related_document_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-08T08:05:00Z",
    updated_at: "2026-12-08T08:05:00Z",
  },
  {
    id: "meas-weight-2",
    patient_id: PROFILE_ID,
    measurement_category: "body_measurement",
    measurement_type: "weight",
    measurement_label: null,
    numeric_value: 141,
    secondary_value: null,
    unit: "lb",
    measured_at: "2026-12-09T08:00:00Z",
    reference_range_text: null,
    reference_range_low: null,
    reference_range_high: null,
    is_calculated: false,
    notes: "Clinic scale in pounds",
    related_encounter_id: null,
    related_document_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "verified",
    verified_by: null,
    verified_at: "2026-12-09T09:00:00Z",
    verification_notes: null,
    created_at: "2026-12-09T08:05:00Z",
    updated_at: "2026-12-09T08:05:00Z",
  },
  {
    id: "meas-height-1",
    patient_id: PROFILE_ID,
    measurement_category: "body_measurement",
    measurement_type: "height",
    measurement_label: null,
    numeric_value: 170,
    secondary_value: null,
    unit: "cm",
    measured_at: "2026-12-01T08:00:00Z",
    reference_range_text: null,
    reference_range_low: null,
    reference_range_high: null,
    is_calculated: false,
    notes: null,
    related_encounter_id: null,
    related_document_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-01T08:05:00Z",
    updated_at: "2026-12-01T08:05:00Z",
  },
];

const sampleLabResults: PatientLaboratoryResultRow[] = [
  {
    id: LAB_ID,
    patient_id: PROFILE_ID,
    test_name: "HbA1c",
    test_category: "metabolic_endocrine",
    result_type: "numeric",
    numeric_value: 5.8,
    result_text: null,
    qualitative_value: null,
    unit: "%",
    reference_range_text: "4.0 - 5.6 %",
    reference_range_low: 4.0,
    reference_range_high: 5.6,
    abnormal_flag: "high",
    specimen_type: "Whole Blood",
    performing_laboratory: "Metro Diagnostics",
    ordering_clinician: "Dr. Mehta",
    test_date: "2026-12-09",
    result_date: "2026-12-10",
    clinical_notes: "Repeat in 3 months",
    related_encounter_id: ENCOUNTER_ID,
    related_document_id: DOCUMENT_ID,
    source: "patient_reported",
    source_details: "Patient portal PDF",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-10T12:00:00Z",
    updated_at: "2026-12-10T12:00:00Z",
  },
  {
    id: "lab-hba1c-alt",
    patient_id: PROFILE_ID,
    test_name: "HbA1c",
    test_category: "metabolic_endocrine",
    result_type: "numeric",
    numeric_value: 40,
    result_text: null,
    qualitative_value: null,
    unit: "mmol/mol",
    reference_range_text: "20 - 38 mmol/mol",
    reference_range_low: 20,
    reference_range_high: 38,
    abnormal_flag: "high",
    specimen_type: "Whole Blood",
    performing_laboratory: "City Lab",
    ordering_clinician: null,
    test_date: "2026-09-01",
    result_date: "2026-09-02",
    clinical_notes: null,
    related_encounter_id: null,
    related_document_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-09-02T12:00:00Z",
    updated_at: "2026-09-02T12:00:00Z",
  },
  {
    id: "lab-hba1c-text",
    patient_id: PROFILE_ID,
    test_name: "HbA1c",
    test_category: "metabolic_endocrine",
    result_type: "text",
    numeric_value: null,
    result_text: "Sample hemolyzed - redraw requested",
    qualitative_value: null,
    unit: null,
    reference_range_text: null,
    reference_range_low: null,
    reference_range_high: null,
    abnormal_flag: "not_specified",
    specimen_type: "Whole Blood",
    performing_laboratory: "City Lab",
    ordering_clinician: null,
    test_date: "2026-08-01",
    result_date: "2026-08-01",
    clinical_notes: null,
    related_encounter_id: null,
    related_document_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-08-01T12:00:00Z",
    updated_at: "2026-08-01T12:00:00Z",
  },
];

describe("Stage 17 trend & filter helpers", () => {
  it("separates incompatible units in measurement trend series without distorting values", () => {
    const seriesKg = buildMeasurementTrendSeries(sampleMeasurements, "weight", "kg");
    expect(seriesKg.selectedUnit).toBe("kg");
    expect(seriesKg.availableUnits).toEqual(["kg", "lb"]);
    expect(seriesKg.excludedIncompatibleCount).toBe(1);
    expect(seriesKg.points).toHaveLength(1);
    expect(seriesKg.points[0]?.numericValue).toBe(65);
  });

  it("excludes text/qualitative rows and separates incompatible units in lab trend series", () => {
    const series = buildLaboratoryTrendSeries(sampleLabResults, "HbA1c", "%");
    expect(series.selectedUnit).toBe("%");
    expect(series.availableUnits).toEqual(["%", "mmol/mol"]);
    expect(series.nonComparableCount).toBe(1);
    expect(series.excludedIncompatibleCount).toBe(1);
    expect(series.points).toHaveLength(1);
    expect(series.points[0]?.numericValue).toBe(5.8);
  });

  it("filters measurements and lab results accurately", () => {
    expect(
      filterAndSortMeasurements(sampleMeasurements, {
        query: "cuff",
        category: "vital_signs",
      })
    ).toHaveLength(1);

    expect(
      filterAndSortLaboratoryResults(sampleLabResults, {
        flaggedOnly: true,
        resultType: "numeric",
      })
    ).toHaveLength(2);
  });
});

describe("Stage 17 service CRUD, ownership isolation, and audit", () => {
  it("loads measurement & lab registries with calculated BMI preview", async () => {
    const buildListChain = (rows: unknown[]) => {
      const node: Record<string, unknown> = {
        then: (resolve: (val: unknown) => void) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      node.eq = vi.fn().mockReturnValue(node);
      node.not = vi.fn().mockReturnValue(node);
      node.order = vi.fn().mockReturnValue(node);
      return node;
    };

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: sampleProfile,
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "patient_measurements") {
          return {
            select: vi.fn().mockReturnValue(buildListChain(sampleMeasurements)),
          };
        }
        if (table === "patient_laboratory_results") {
          return {
            select: vi.fn().mockReturnValue(buildListChain(sampleLabResults)),
          };
        }
        return {
          select: vi.fn().mockReturnValue(buildListChain([])),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const measRegistry = await getMeasurementsRegistryData(supabase, USER_ID);
    expect(measRegistry.ok).toBe(true);
    if (measRegistry.ok) {
      expect(measRegistry.data.summary.totalCount).toBe(4);
      // Latest weight in sampleMeasurements[1] is weight-1 = 65 kg with height = 170 cm -> BMI 22.5
      expect(measRegistry.data.calculatedBmiPreview?.bmi).toBe(22.5);
    }

    const labRegistry = await getLaboratoryRegistryData(supabase, USER_ID);
    expect(labRegistry.ok).toBe(true);
    if (labRegistry.ok) {
      expect(labRegistry.data.summary.totalCount).toBe(3);
      expect(labRegistry.data.summary.flaggedCount).toBe(2);
      expect(labRegistry.data.summary.qualitativeOrTextCount).toBe(1);
    }
  });

  it("blocks cross-patient encounter/document linking on create/update", async () => {
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: sampleProfile,
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "medical_encounters" || table === "medical_documents") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: null,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected write on ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const badMeas = await createMeasurementEntry(supabase, USER_ID, {
      measurementCategory: "vital_signs",
      measurementType: "heart_rate",
      measurementLabel: null,
      numericValue: 72,
      secondaryValue: null,
      unit: "bpm",
      measuredAt: "2026-12-10T09:00:00Z",
      referenceRangeText: null,
      referenceRangeLow: null,
      referenceRangeHigh: null,
      isCalculated: false,
      notes: null,
      relatedEncounterId: ENCOUNTER_ID,
      relatedDocumentId: null,
      source: "patient_reported",
      sourceDetails: null,
    });
    expect(badMeas.ok).toBe(false);
    if (!badMeas.ok) {
      expect(badMeas.error.code).toBe("unauthorized");
    }

    const badLab = await createLaboratoryResultEntry(supabase, USER_ID, {
      testName: "TSH",
      testCategory: "thyroid",
      resultType: "numeric",
      numericValue: 2.2,
      resultText: null,
      qualitativeValue: null,
      unit: "mIU/L",
      referenceRangeText: null,
      referenceRangeLow: null,
      referenceRangeHigh: null,
      abnormalFlag: "normal",
      specimenType: null,
      performingLaboratory: null,
      orderingClinician: null,
      testDate: "2026-12-09",
      resultDate: null,
      clinicalNotes: null,
      relatedEncounterId: null,
      relatedDocumentId: DOCUMENT_ID,
      source: "patient_reported",
      sourceDetails: null,
    });
    expect(badLab.ok).toBe(false);
    if (!badLab.ok) {
      expect(badLab.error.code).toBe("unauthorized");
    }
  });

  it("handles update, delete, missing-record isolation, and audit history", async () => {
    const deletedChain = {
      delete: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        }),
      }),
    };

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email_confirmed_at: "2026-12-01T09:00:00Z",
            },
          },
          error: null,
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: sampleProfile,
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "patient_measurements") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn((col: string, val: string) => ({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data:
                      col === "id" && val !== MEAS_ID ? null : { id: MEAS_ID },
                    error: null,
                  }),
                }),
              })),
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  select: vi.fn().mockReturnValue({
                    single: vi.fn().mockResolvedValue({
                      data: sampleMeasurements[0],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            ...deletedChain,
          };
        }
        if (table === "patient_laboratory_results") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn((col: string, val: string) => ({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data:
                      col === "id" && val !== LAB_ID ? null : { id: LAB_ID },
                    error: null,
                  }),
                }),
              })),
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  select: vi.fn().mockReturnValue({
                    single: vi.fn().mockResolvedValue({
                      data: sampleLabResults[0],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            ...deletedChain,
          };
        }
        if (table === "medical_record_audit_logs") {
          const auditNode: Record<string, unknown> = {
            then: (resolve: (val: unknown) => void) =>
              Promise.resolve({
                data: [
                  {
                    id: "audit-1",
                    patient_id: PROFILE_ID,
                    entity_type: "measurement",
                    entity_id: MEAS_ID,
                    event_type: "created",
                    actor_role: "patient",
                    previous_source: null,
                    new_source: "patient_reported",
                    previous_verification_status: null,
                    new_verification_status: "unverified",
                    previous_values: null,
                    new_values: { measurement_type: "blood_pressure" },
                    change_summary: "Recorded blood pressure measurement",
                    occurred_at: "2026-12-10T09:05:00Z",
                  },
                ],
                error: null,
              }).then(resolve),
          };
          auditNode.eq = vi.fn().mockReturnValue(auditNode);
          auditNode.order = vi.fn().mockReturnValue(auditNode);
          auditNode.limit = vi.fn().mockReturnValue(auditNode);
          return {
            select: vi.fn().mockReturnValue(auditNode),
          };
        }
        return deletedChain;
      }),
    } as unknown as SupabaseClient<Database>;

    const measUpdate = await updateMeasurementEntry(supabase, USER_ID, MEAS_ID, {
      measurementCategory: "vital_signs",
      measurementType: "blood_pressure",
      measurementLabel: null,
      numericValue: 118,
      secondaryValue: 76,
      unit: "mmHg",
      measuredAt: "2026-12-10T09:00:00Z",
      referenceRangeText: "< 120/80 mmHg",
      referenceRangeLow: 90,
      referenceRangeHigh: 120,
      isCalculated: false,
      notes: "Resting",
      relatedEncounterId: null,
      relatedDocumentId: null,
      source: "patient_reported",
      sourceDetails: null,
    });
    expect(measUpdate.ok).toBe(true);

    const labUpdate = await updateLaboratoryResultEntry(supabase, USER_ID, LAB_ID, {
      testName: "HbA1c",
      testCategory: "metabolic_endocrine",
      resultType: "numeric",
      numericValue: 5.8,
      resultText: null,
      qualitativeValue: null,
      unit: "%",
      referenceRangeText: "4.0 - 5.6 %",
      referenceRangeLow: 4.0,
      referenceRangeHigh: 5.6,
      abnormalFlag: "high",
      specimenType: "Whole Blood",
      performingLaboratory: "Metro Diagnostics",
      orderingClinician: "Dr. Mehta",
      testDate: "2026-12-09",
      resultDate: "2026-12-10",
      clinical_notes: undefined as never,
      clinicalNotes: "Repeat in 3 months",
      relatedEncounterId: null,
      relatedDocumentId: null,
      source: "patient_reported",
      sourceDetails: null,
    } as Parameters<typeof updateLaboratoryResultEntry>[3]);
    expect(labUpdate.ok).toBe(true);

    const missingMeasDelete = await deleteMeasurementEntry(
      supabase,
      USER_ID,
      "other-patient-meas"
    );
    expect(missingMeasDelete.ok).toBe(false);
    if (!missingMeasDelete.ok) {
      expect(missingMeasDelete.error.code).toBe("missing_record");
    }

    const missingLabDelete = await deleteLaboratoryResultEntry(
      supabase,
      USER_ID,
      "other-patient-lab"
    );
    expect(missingLabDelete.ok).toBe(false);
    if (!missingLabDelete.ok) {
      expect(missingLabDelete.error.code).toBe("missing_record");
    }

    const measAudit = await getMeasurementAuditHistory(supabase, USER_ID, MEAS_ID);
    expect(measAudit.ok).toBe(true);
    if (measAudit.ok) {
      expect(measAudit.data).toHaveLength(1);
    }

    const labAudit = await getLaboratoryAuditHistory(supabase, USER_ID, LAB_ID);
    expect(labAudit.ok).toBe(true);
  });

  it("enforces route protection for /portal/measurements and /portal/laboratory", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal/measurements",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Fmeasurements",
    });

    expect(
      evaluateRouteAccess({
        pathname: "/portal/laboratory",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Flaboratory",
    });
  });
});
