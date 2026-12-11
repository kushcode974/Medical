import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildConditionTimeline,
  createConditionEntry,
  deleteConditionEntry,
  filterAndSortConditions,
  findPotentialDuplicateConditions,
  updateConditionEntry,
  updateConditionStatusEntry,
} from "@/services/medical-history.service";
import type {
  Database,
  MedicalConditionRow,
  PatientProfileRow,
} from "@/types/database";

const sampleProfile: PatientProfileRow = {
  id: "prof-1",
  user_id: "user-1",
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
  allergy_declaration_status: "not_recorded",
  allergy_declaration_updated_at: null,
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-10T12:00:00Z",
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

const sampleConditions: MedicalConditionRow[] = [
  {
    id: "c1",
    patient_id: "prof-1",
    condition_name: "Seasonal Asthma",
    description: "Mild spring trigger",
    medical_code: "J45.909",
    category: "respiratory",
    diagnosis_date: "2018-04-10",
    status: "active",
    severity: "moderate",
    symptoms: "Spring wheezing",
    diagnosing_clinician: "Dr. Patel",
    healthcare_organization: "City Clinic",
    treatment_notes: "Rescue inhaler as needed",
    related_medications_summary: "Albuterol PRN",
    related_encounters_summary: "Annual asthma review",
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-10T11:00:00Z",
  },
  {
    id: "c2",
    patient_id: "prof-1",
    condition_name: "Vitamin D Deficiency",
    description: null,
    medical_code: null,
    category: "endocrine_metabolic",
    diagnosis_date: null,
    status: "resolved",
    severity: "mild",
    symptoms: null,
    diagnosing_clinician: null,
    healthcare_organization: null,
    treatment_notes: null,
    related_medications_summary: null,
    related_encounters_summary: null,
    source: "clinician_reported",
    verification_status: "verified",
    verified_by: "clinician-1",
    verified_at: "2026-12-10T12:00:00Z",
    verification_notes: null,
    created_at: "2026-12-10T09:00:00Z",
    updated_at: "2026-12-10T12:00:00Z",
  },
];

describe("medical-history.service pure helpers", () => {
  it("filters by query, status, and verification, and sorts cleanly", () => {
    expect(
      filterAndSortConditions(sampleConditions, { query: "asthma" }).map(
        (c) => c.id
      )
    ).toEqual(["c1"]);

    expect(
      filterAndSortConditions(sampleConditions, { status: "resolved" }).map(
        (c) => c.id
      )
    ).toEqual(["c2"]);

    expect(
      filterAndSortConditions(sampleConditions, {
        verification: "verified",
      }).map((c) => c.id)
    ).toEqual(["c2"]);

    expect(
      filterAndSortConditions(sampleConditions, {
        sortBy: "updated_desc",
      }).map((c) => c.id)
    ).toEqual(["c2", "c1"]);

    expect(
      filterAndSortConditions(sampleConditions, {
        sortBy: "diagnosis_date_desc",
      }).map((c) => c.id)
    ).toEqual(["c1", "c2"]);
  });

  it("distinguishes explicit diagnosis_date from recorded fallback in timeline", () => {
    const timeline = buildConditionTimeline(sampleConditions);
    expect(timeline).toHaveLength(2);
    expect(timeline[0]?.condition.id).toBe("c2");
    expect(timeline[0]?.dateSource).toBe("recorded_fallback");
    expect(timeline[1]?.condition.id).toBe("c1");
    expect(timeline[1]?.dateSource).toBe("diagnosis_date");
    expect(timeline[1]?.sortDate).toBe("2018-04-10");
  });
});

describe("medical-history.service CRUD & security enforcement", () => {
  it("creates new patient conditions strictly as patient_reported and unverified", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const single = vi
      .fn()
      .mockResolvedValue({ data: sampleConditions[0], error: null });
    const insertSelect = vi.fn().mockReturnValue({ single });
    const insertFn = vi.fn().mockReturnValue({ select: insertSelect });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") return { select: profileSelect };
      return { insert: insertFn };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await createConditionEntry(supabase, "user-1", {
      conditionName: "Seasonal Asthma",
      description: "Mild spring trigger",
      diagnosisDate: "2018-04-10",
      status: "active",
    });

    expect(res.ok).toBe(true);
    expect(insertFn).toHaveBeenCalledWith({
      patient_id: "prof-1",
      condition_name: "Seasonal Asthma",
      description: "Mild spring trigger",
      medical_code: null,
      category: "other",
      diagnosis_date: "2018-04-10",
      status: "active",
      severity: "unknown",
      symptoms: null,
      diagnosing_clinician: null,
      healthcare_organization: null,
      treatment_notes: null,
      related_medications_summary: null,
      related_encounters_summary: null,
      source: "patient_reported",
      verification_status: "unverified",
    });
  });

  it("updates only owned unverified condition while preserving imported source and blocks verified overwrite", async () => {
    const profileMaybe = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileSelect = vi
      .fn()
      .mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybe }) });

    const existingImported = {
      ...sampleConditions[0],
      id: "c-imported",
      source: "imported_document" as const,
      verification_status: "unverified" as const,
    };
    const existingMaybe = vi
      .fn()
      .mockResolvedValueOnce({ data: existingImported, error: null })
      .mockResolvedValueOnce({ data: sampleConditions[1], error: null });
    const existingPatientEq = vi.fn().mockReturnValue({ maybeSingle: existingMaybe });
    const existingIdEq = vi.fn().mockReturnValue({ eq: existingPatientEq });
    const condSelect = vi.fn().mockReturnValue({ eq: existingIdEq });

    const updatedSingle = vi.fn().mockResolvedValue({
      data: {
        ...existingImported,
        status: "resolved",
        source: "imported_document",
        verification_status: "unverified",
      },
      error: null,
    });
    const updateSelect = vi.fn().mockReturnValue({ single: updatedSingle });
    const updatePatientEq = vi.fn().mockReturnValue({ select: updateSelect });
    const updateIdEq = vi.fn().mockReturnValue({ eq: updatePatientEq });
    const updateFn = vi.fn().mockReturnValue({ eq: updateIdEq });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") return { select: profileSelect };
      return { select: condSelect, update: updateFn };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await updateConditionEntry(supabase, "user-1", "c-imported", {
      conditionName: "Seasonal Asthma",
      description: null,
      diagnosisDate: null,
      status: "resolved",
    });

    expect(res.ok).toBe(true);
    expect(updatePatientEq).toHaveBeenCalledWith("patient_id", "prof-1");
    expect(updateFn).toHaveBeenCalledWith(
      expect.objectContaining({
        condition_name: "Seasonal Asthma",
        status: "resolved",
        source: "imported_document",
        verification_status: "unverified",
        verified_by: null,
        verified_at: null,
        verification_notes: null,
      })
    );

    const blockedVerified = await updateConditionEntry(supabase, "user-1", "c2", {
      conditionName: "Vitamin D Deficiency",
      description: null,
      diagnosisDate: null,
      status: "active",
    });
    expect(blockedVerified.ok).toBe(false);
    if (!blockedVerified.ok) {
      expect(blockedVerified.error.code).toBe("unauthorized");
    }
  });

  it("returns missing_record if delete targets a non-owned or missing condition", async () => {
    const profileMaybe = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileSelect = vi
      .fn()
      .mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybe }) });

    const deleteSelect = vi.fn().mockResolvedValue({ data: [], error: null });
    const deletePatientEq = vi.fn().mockReturnValue({ select: deleteSelect });
    const deleteIdEq = vi.fn().mockReturnValue({ eq: deletePatientEq });
    const deleteFn = vi.fn().mockReturnValue({ eq: deleteIdEq });

    const condSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") return { select: profileSelect };
      return { select: condSelect, delete: deleteFn };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await deleteConditionEntry(supabase, "user-1", "other-patient-cond");

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("missing_record");
    }
  });

  it("detects potential duplicate conditions without merging and filters by category and severity", () => {
    const dupes = findPotentialDuplicateConditions(
      sampleConditions,
      "seasonal asthma"
    );
    expect(dupes.map((d) => d.id)).toEqual(["c1"]);

    expect(
      filterAndSortConditions(sampleConditions, {
        category: "respiratory",
        severity: "moderate",
      }).map((c) => c.id)
    ).toEqual(["c1"]);

    expect(
      filterAndSortConditions(sampleConditions, { query: "J45.909" }).map(
        (c) => c.id
      )
    ).toEqual(["c1"]);
  });

  it("updates condition status without overwriting clinical fields or source and blocks restricted sources", async () => {
    const profileMaybe = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileSelect = vi
      .fn()
      .mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybe }) });
    const existingMaybe = vi
      .fn()
      .mockResolvedValue({ data: sampleConditions[0], error: null });
    const updateSingle = vi.fn().mockResolvedValue({
      data: {
        ...sampleConditions[0],
        status: "historical",
        verification_status: "unverified",
      },
      error: null,
    });
    const updateFn = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({ single: updateSingle }),
        }),
      }),
    });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") return { select: profileSelect };
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: existingMaybe }),
            }),
          }),
          update: updateFn,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const restricted = await createConditionEntry(supabase, "user-1", {
      conditionName: "Asthma",
      status: "active",
      source: "clinician_reported" as never,
    });
    expect(restricted.ok).toBe(false);
    if (!restricted.ok) {
      expect(restricted.error.code).toBe("unauthorized");
    }

    const statusRes = await updateConditionStatusEntry(
      supabase,
      "user-1",
      "c1",
      "historical"
    );
    expect(statusRes.ok).toBe(true);
    expect(updateFn).toHaveBeenCalledWith({
      status: "historical",
      verification_status: "unverified",
      verified_by: null,
      verified_at: null,
      verification_notes: null,
    });
  });
});
