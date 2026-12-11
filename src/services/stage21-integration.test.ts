import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import {
  buildMedicalHistoryOverviewSections,
  computeMedicalDataCompleteness,
} from "@/lib/portal/completeness";
import { formatLabValueDisplay } from "@/lib/utils/format";
import {
  buildEncounterTimelineEntries,
  sortHealthPassportTimelineEntries,
} from "@/services/health-passport.service";
import { getPortalOverviewData } from "@/services/portal.service";
import type {
  Database,
  MedicalEncounterRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";

const baseProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: "Maya",
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 168,
  weight_kg: 64,
  measurements_recorded_at: "2026-12-10",
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "no_known_allergies",
  allergy_declaration_updated_at: "2026-12-10T12:00:00Z",
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-10T12:00:00Z",
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

function makeAwaitableChain(result: unknown) {
  const resolved = Promise.resolve(result);
  const node: Record<string, unknown> = {
    then: resolved.then.bind(resolved),
  };
  for (const m of [
    "select",
    "eq",
    "in",
    "not",
    "gte",
    "lte",
    "or",
    "order",
    "limit",
  ]) {
    node[m] = vi.fn().mockReturnValue(node);
  }
  node.single = vi.fn().mockResolvedValue(result);
  node.maybeSingle = vi.fn().mockResolvedValue(result);
  return node;
}

describe("Stage 21 Patient Portal Integration", () => {
  it("computes factual completeness distinguishing reviewed no-known-allergies from missing records without equating coverage with health", () => {
    const noKnownSummary = computeMedicalDataCompleteness({
      profile: baseProfile,
      conditionsCount: 1,
      familyHistoryCount: 0,
      allergiesCount: 0,
      allergyDeclarationStatus: "no_known_allergies",
      medicationsCount: 2,
      currentMedicationsCount: 1,
      historicalMedicationsCount: 1,
      encountersCount: 1,
      measurementsCount: 3,
      laboratoryResultsCount: 2,
      documentsCount: 2,
      emergencyContactsCount: 1,
    });

    const allergyItem = noKnownSummary.items.find((i) => i.key === "allergies");
    expect(allergyItem?.status).toBe("reviewed_not_applicable");
    expect(allergyItem?.statusLabel).toBe("Reviewed — No Known Allergies");
    expect(noKnownSummary.completedOrReviewedCount).toBe(8);
    expect(noKnownSummary.missingCount).toBe(0);
    expect(noKnownSummary.disclaimer).toContain("not a clinical assessment");

    const emptySummary = computeMedicalDataCompleteness({
      profile: {
        ...baseProfile,
        full_legal_name: null,
        date_of_birth: null,
        biological_sex: null,
        height_cm: null,
        weight_kg: null,
        allergy_declaration_status: "not_recorded",
        onboarding_completed: false,
        onboarding_status: "in_progress",
      },
      conditionsCount: 0,
      familyHistoryCount: 0,
      allergiesCount: 0,
      medicationsCount: 0,
      currentMedicationsCount: 0,
      historicalMedicationsCount: 0,
      encountersCount: 0,
      measurementsCount: 0,
      laboratoryResultsCount: 0,
      documentsCount: 0,
      emergencyContactsCount: 0,
    });

    expect(
      emptySummary.items.find((i) => i.key === "allergies")?.status
    ).toBe("not_recorded");
    expect(
      emptySummary.items.find((i) => i.key === "profile_identity")?.status
    ).toBe("partial");
    expect(emptySummary.missingCount).toBe(7);
  });

  it("builds readable longitudinal history summaries and formats lab values without inventing missing entries", () => {
    const sections = buildMedicalHistoryOverviewSections({
      conditionsCount: 2,
      activeConditionsCount: 1,
      allergiesCount: 0,
      allergyDeclarationStatus: "no_known_allergies",
      currentMedicationsCount: 1,
      historicalMedicationsCount: 2,
      encountersCount: 0,
      measurementsCount: 4,
      laboratoryResultsCount: 3,
      abnormalLabResultsCount: 1,
      documentsCount: 5,
      upcomingRemindersCount: 2,
      overdueRemindersCount: 1,
    });

    expect(sections).toHaveLength(6);
    expect(
      sections.find((s) => s.key === "encounters_treatments")?.hasRecords
    ).toBe(false);
    expect(
      sections.find((s) => s.key === "encounters_treatments")?.summary
    ).toContain("No medical encounters documented yet");
    expect(
      sections.find((s) => s.key === "measurements_laboratory")?.summary
    ).toContain("1 flagged outside reference range");

    expect(
      formatLabValueDisplay({
        result_type: "numeric",
        numeric_value: 13.4,
        qualitative_value: null,
        result_text: null,
        unit: "g/dL",
      })
    ).toBe("13.4 g/dL");
    expect(
      formatLabValueDisplay({
        result_type: "qualitative",
        numeric_value: null,
        qualitative_value: "negative",
        result_text: null,
        unit: null,
      })
    ).toBe("Negative");
  });

  it("aggregates dashboard measurements, lab results, encounters, and abnormal counts scoped strictly to verified patient_id", async () => {
    const tableFilters: Array<[string, string, string]> = [];

    const supabase = {
      from: vi.fn((table: string) => {
        const makeTracked = (result: unknown) => {
          const chain = makeAwaitableChain(result);
          const origEq = chain.eq as (col: string, val: string) => unknown;
          chain.eq = vi.fn((col: string, val: string) => {
            tableFilters.push([table, col, val]);
            return origEq(col, val);
          });
          return chain;
        };

        if (table === "patient_profiles") {
          return makeTracked({ data: baseProfile, error: null });
        }
        if (table === "patient_measurements") {
          return makeTracked({
            data: [
              {
                id: "meas-1",
                measurement_category: "vital_signs",
                measurement_type: "blood_pressure",
                measurement_label: null,
                numeric_value: 118,
                secondary_value: 76,
                unit: "mmHg",
                reference_range_text: "< 120/80 mmHg",
                measured_at: "2026-12-10T08:30:00Z",
                source: "patient_reported",
                verification_status: "unverified",
              },
            ],
            count: 1,
            error: null,
          });
        }
        if (table === "patient_laboratory_results") {
          return makeTracked({
            data: [
              {
                id: "lab-1",
                test_name: "HbA1c",
                test_category: "metabolic_endocrine",
                result_type: "numeric",
                numeric_value: 6.1,
                result_text: null,
                qualitative_value: null,
                unit: "%",
                reference_range_text: "4.0 - 5.6 %",
                abnormal_flag: "high",
                test_date: "2026-12-09",
                performing_laboratory: "Metro Diagnostics",
                source: "imported_document",
                verification_status: "unverified",
              },
            ],
            count: 1,
            error: null,
          });
        }
        if (table === "medical_encounters") {
          return makeTracked({
            data: [
              {
                id: "enc-1",
                title: "Annual Preventive Consultation",
                encounter_type: "clinic_consultation",
                encounter_date: "2026-12-08",
                status: "completed",
                facility_name: "City Care Clinic",
                clinician_name: "Dr. Rao",
                source: "patient_reported",
                verification_status: "unverified",
                updated_at: "2026-12-08T11:00:00Z",
              },
            ],
            count: 1,
            error: null,
          });
        }
        return makeTracked({ data: [], count: 0, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const overview = await getPortalOverviewData(supabase, USER_ID);
    expect(overview.ok).toBe(true);
    if (overview.ok) {
      expect(overview.data.modulesAvailable).toEqual({
        encounters: true,
        measurements: true,
        laboratory: true,
      });
      expect(overview.data.measurementsCount).toBe(1);
      expect(overview.data.measurements[0]?.numeric_value).toBe(118);
      expect(overview.data.laboratoryResultsCount).toBe(1);
      expect(overview.data.abnormalLabResultsCount).toBe(1);
      expect(overview.data.encountersCount).toBe(1);
    }

    expect(
      tableFilters.some(
        ([tbl, col, val]) =>
          tbl === "patient_measurements" &&
          col === "patient_id" &&
          val === PROFILE_ID
      )
    ).toBe(true);
    expect(
      tableFilters.some(
        ([tbl, col, val]) =>
          tbl === "patient_laboratory_results" &&
          col === "patient_id" &&
          val === PROFILE_ID
      )
    ).toBe(true);
  });

  it("merges encounter timeline entries without duplicates and enforces portal route protection", () => {
    const sampleEncounter: MedicalEncounterRow = {
      id: "enc-merge-1",
      patient_id: PROFILE_ID,
      title: "Cardiology Review",
      encounter_type: "clinic_consultation",
      encounter_date: "2026-12-10",
      encounter_end_date: null,
      admission_date: null,
      discharge_date: null,
      status: "completed",
      facility_name: "Heart Center",
      department: null,
      clinician_name: "Dr. Nair",
      clinician_specialty: "Cardiology",
      reason_for_visit: "Follow-up",
      chief_complaint: null,
      symptoms: null,
      clinical_summary: "Stable blood pressure",
      treatment_summary: null,
      outcome_notes: null,
      follow_up_instructions: null,
      follow_up_date: null,
      patient_notes: null,
      source: "patient_reported",
      source_details: null,
      verification_status: "unverified",
      verified_by: null,
      verified_at: null,
      verification_notes: null,
      created_at: "2026-12-10T09:00:00Z",
      updated_at: "2026-12-10T09:00:00Z",
    };

    const entries = buildEncounterTimelineEntries([sampleEncounter]);
    const map = new Map(entries.map((e) => [e.id, e]));
    for (const duplicate of entries) {
      map.set(duplicate.id, duplicate);
    }
    const sorted = sortHealthPassportTimelineEntries(Array.from(map.values()));
    expect(sorted).toHaveLength(1);
    expect(sorted[0]?.verificationStatus).toBe("unverified");

    expect(
      evaluateRouteAccess({
        pathname: "/portal/health-passport",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Fhealth-passport",
    });
  });
});
