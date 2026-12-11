import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database, PatientAllergyRow, PatientProfileRow } from "@/types/database";
import {
  createAllergyEntry,
  deleteAllergyEntry,
  evaluateAllergyDeclarationConflict,
  filterAndSortAllergies,
  findPotentialDuplicateAllergies,
  getAllergyRegistryData,
  updateAllergyDeclarationStatus,
  updateAllergyEntry,
  updateAllergyStatusEntry,
} from "./allergies.service";

const USER_ID = "user-allergy-1";
const PROFILE_ID = "patient-profile-1";
const ALLERGY_ID = "33333333-3333-4333-8333-333333333333";

function makeProfile(
  overrides: Partial<PatientProfileRow> = {}
): PatientProfileRow {
  return {
    id: PROFILE_ID,
    user_id: USER_ID,
    full_legal_name: "Priya Sharma",
    preferred_name: null,
    date_of_birth: "1991-03-14",
    biological_sex: "female",
    blood_group: "O+",
    height_cm: 164,
    weight_kg: 58,
    measurements_recorded_at: "2026-10-01",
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
    onboarding_completed_at: "2026-10-01T10:00:00Z",
    created_at: "2026-10-01T09:00:00Z",
    updated_at: "2026-10-01T10:00:00Z",
    ...overrides,
  };
}

function makeAllergy(
  overrides: Partial<PatientAllergyRow> = {}
): PatientAllergyRow {
  return {
    id: ALLERGY_ID,
    patient_id: PROFILE_ID,
    allergen_name: "Penicillin",
    allergen_category: "medication",
    reaction_type: "confirmed_allergy",
    symptoms: "Urticaria and airway tightness",
    severity: "life_threatening",
    first_reaction_date: "2018-04-12",
    last_reaction_date: "2018-04-12",
    status: "active",
    known_trigger: "Oral amoxicillin",
    notes: "Carry epinephrine alert card.",
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-10-10T09:00:00Z",
    updated_at: "2026-10-10T09:00:00Z",
    ...overrides,
  };
}

describe("allergies.service", () => {
  it("distinguishes not_recorded from no_known_allergies and surfaces declaration conflicts without auto-overwriting", () => {
    const emptyConflict = evaluateAllergyDeclarationConflict("not_recorded", []);
    expect(emptyConflict.hasConflict).toBe(false);

    const nkaConflict = evaluateAllergyDeclarationConflict("no_known_allergies", [
      makeAllergy({ status: "active" }),
    ]);
    expect(nkaConflict.hasConflict).toBe(true);
    expect(nkaConflict.message).toContain("No Known Allergies");

    const unrecordedConflict = evaluateAllergyDeclarationConflict(
      "unknown",
      [makeAllergy({ status: "under_investigation" })]
    );
    expect(unrecordedConflict.hasConflict).toBe(true);
  });

  it("loads patient-scoped allergies and safe linked documents without exposing storage_path", async () => {
    const profile = makeProfile({ allergy_declaration_status: "known_allergies" });
    const allergy = makeAllergy();

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
            }),
          }),
        };
      }
      if (table === "patient_allergies") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: [allergy], error: null }),
            }),
          }),
        };
      }
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            not: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: "doc-1",
                    title: "Allergy Skin Test Report",
                    category: "laboratory_reports",
                    document_date: "2025-05-11",
                    mime_type: "application/pdf",
                    file_size: 20480,
                    source: "patient_reported",
                    verification_status: "unverified",
                    created_at: "2026-10-10T10:00:00Z",
                    related_allergy_id: ALLERGY_ID,
                  },
                ],
                error: null,
              }),
            }),
          }),
        }),
      };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const result = await getAllergyRegistryData(supabase, USER_ID);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.summary.totalCount).toBe(1);
      expect(result.data.summary.lifeThreateningCount).toBe(1);
      expect(result.data.linkedDocumentsByAllergy[ALLERGY_ID]).toHaveLength(1);
      expect(
        "storage_path" in result.data.linkedDocumentsByAllergy[ALLERGY_ID]![0]!
      ).toBe(false);
    }
  });

  it("creates patient-reported unverified allergy entries and blocks restricted sources", async () => {
    const profile = makeProfile();
    const insertSingle = vi
      .fn()
      .mockResolvedValue({ data: makeAllergy(), error: null });
    const insertFn = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ single: insertSingle }),
    });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
              }),
            }),
          };
        }
        return { insert: insertFn };
      }),
    } as unknown as SupabaseClient<Database>;

    const restricted = await createAllergyEntry(supabase, USER_ID, {
      allergenName: "Penicillin",
      allergenCategory: "medication",
      reactionType: "confirmed_allergy",
      symptoms: null,
      severity: "severe",
      firstReactionDate: null,
      lastReactionDate: null,
      status: "active",
      knownTrigger: null,
      notes: null,
      source: "laboratory_report" as never,
    });
    expect(restricted.ok).toBe(false);
    if (!restricted.ok) {
      expect(restricted.error.code).toBe("unauthorized");
    }
    expect(insertFn).not.toHaveBeenCalled();

    const okRes = await createAllergyEntry(supabase, USER_ID, {
      allergenName: "Penicillin",
      allergenCategory: "medication",
      reactionType: "confirmed_allergy",
      symptoms: "Hives",
      severity: "life_threatening",
      firstReactionDate: "2018-04-12",
      lastReactionDate: null,
      status: "active",
      knownTrigger: "Oral dose",
      notes: null,
      source: "patient_reported",
    });
    expect(okRes.ok).toBe(true);
    expect(insertFn).toHaveBeenCalledWith(
      expect.objectContaining({
        patient_id: PROFILE_ID,
        source: "patient_reported",
        verification_status: "unverified",
      })
    );
  });

  it("updates only column-grant-allowed allergy fields while preserving provenance and blocks verified overwrite", async () => {
    const profile = makeProfile();
    const existingUnverified = makeAllergy({
      source: "unknown",
      verification_status: "unverified",
    });

    const updateSingle = vi.fn().mockResolvedValue({
      data: { ...existingUnverified, severity: "severe", verification_status: "unverified" },
      error: null,
    });
    const updateEqPatient = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ single: updateSingle }),
    });
    const updateEqId = vi.fn().mockReturnValue({ eq: updateEqPatient });
    const updateFn = vi.fn().mockReturnValue({ eq: updateEqId });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: existingUnverified,
                  error: null,
                }),
              }),
            }),
          }),
          update: updateFn,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const res = await updateAllergyEntry(supabase, USER_ID, ALLERGY_ID, {
      allergenName: "Penicillin",
      allergenCategory: "medication",
      reactionType: "confirmed_allergy",
      symptoms: "Rash",
      severity: "severe",
      firstReactionDate: "2018-04-12",
      lastReactionDate: "2018-04-12",
      status: "active",
      knownTrigger: "Oral amoxicillin",
      notes: null,
    });

    expect(res.ok).toBe(true);
    const payload = updateFn.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.source).toBe("unknown");
    expect("verification_status" in payload).toBe(false);
    expect("verified_by" in payload).toBe(false);
    expect("patient_id" in payload).toBe(false);

    const verifiedClient = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: makeAllergy({ source: "hospital_record", verification_status: "verified" }),
                  error: null,
                }),
              }),
            }),
          }),
          update: updateFn,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const blockedVerified = await updateAllergyEntry(
      verifiedClient,
      USER_ID,
      ALLERGY_ID,
      {
        allergenName: "Penicillin",
        allergenCategory: "medication",
        reactionType: "confirmed_allergy",
        symptoms: "Rash",
        severity: "mild",
        firstReactionDate: "2018-04-12",
        lastReactionDate: "2018-04-12",
        status: "resolved",
        knownTrigger: "Oral amoxicillin",
        notes: null,
      }
    );
    expect(blockedVerified.ok).toBe(false);
    if (!blockedVerified.ok) {
      expect(blockedVerified.error.code).toBe("unauthorized");
    }
  });

  it("updates status cleanly, updates declaration explicitly, and deletes scoped to patient_id", async () => {
    const profile = makeProfile();
    const existing = makeAllergy();

    const declSingle = vi.fn().mockResolvedValue({
      data: makeProfile({ allergy_declaration_status: "no_known_allergies" }),
      error: null,
    });
    const statusSingle = vi.fn().mockResolvedValue({
      data: makeAllergy({ status: "historical" }),
      error: null,
    });
    const deleteSelect = vi
      .fn()
      .mockResolvedValue({ data: [{ id: ALLERGY_ID }], error: null });

    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
              }),
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({ single: declSingle }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: existing, error: null }),
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({ single: statusSingle }),
              }),
            }),
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ select: deleteSelect }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const declRes = await updateAllergyDeclarationStatus(
      supabase,
      USER_ID,
      "no_known_allergies"
    );
    expect(declRes.ok).toBe(true);

    const statusRes = await updateAllergyStatusEntry(
      supabase,
      USER_ID,
      ALLERGY_ID,
      "historical"
    );
    expect(statusRes.ok).toBe(true);

    const delRes = await deleteAllergyEntry(supabase, USER_ID, ALLERGY_ID);
    expect(delRes.ok).toBe(true);
  });

  it("detects potential duplicate allergens and filters/sorts cleanly", () => {
    const items = [
      makeAllergy({
        id: "1",
        allergen_name: "Penicillin G",
        severity: "mild",
        status: "historical",
      }),
      makeAllergy({
        id: "2",
        allergen_name: "Peanut Butter",
        allergen_category: "food",
        severity: "life_threatening",
        status: "active",
      }),
    ];

    expect(
      findPotentialDuplicateAllergies(items, "penicillin").map((x) => x.id)
    ).toEqual(["1"]);

    const sorted = filterAndSortAllergies(items, { sortBy: "severity_desc" });
    expect(sorted[0]?.id).toBe("2");

    const foodOnly = filterAndSortAllergies(items, { category: "food" });
    expect(foodOnly).toHaveLength(1);
    expect(foodOnly[0]?.id).toBe("2");
  });
});
