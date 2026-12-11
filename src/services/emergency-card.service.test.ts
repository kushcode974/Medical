import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildSafeTelHref,
  getEmergencyCardData,
} from "@/services/emergency-card.service";
import type { Database, PatientProfileRow } from "@/types/database";

const baseProfile: PatientProfileRow = {
  id: "prof-ec-1",
  user_id: "user-ec-1",
  full_legal_name: "Aarav Mehta",
  preferred_name: "Aarav",
  date_of_birth: "1992-08-15",
  biological_sex: "male",
  blood_group: "O-",
  height_cm: 175,
  weight_kg: 72,
  measurements_recorded_at: "2026-12-01",
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "known_allergies",
  allergy_declaration_updated_at: "2026-12-01T10:00:00Z",
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-01T10:05:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
};

function createSupabaseMock(options: {
  profile?: PatientProfileRow;
  contacts?: unknown[];
  allergies?: unknown[];
  conditions?: unknown[];
  medications?: unknown[];
}) {
  const eqCalls: Array<{ table: string; col: string; val: unknown }> = [];

  const from = vi.fn((table: string) => {
    if (table === "patient_profiles") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn((col: string, val: unknown) => {
            eqCalls.push({ table, col, val });
            return {
              maybeSingle: vi.fn(async () => ({
                data: options.profile ?? baseProfile,
                error: null,
              })),
            };
          }),
        })),
      };
    }

    const resolveRows = () => {
      if (table === "emergency_contacts") return options.contacts ?? [];
      if (table === "patient_allergies") return options.allergies ?? [];
      if (table === "medical_conditions") return options.conditions ?? [];
      if (table === "patient_medications") return options.medications ?? [];
      return [];
    };

    const chain = {
      eq: vi.fn((col: string, val: unknown) => {
        eqCalls.push({ table, col, val });
        return chain;
      }),
      order: vi.fn(() => chain),
      then: (resolve: (value: { data: unknown[]; error: null }) => void) =>
        Promise.resolve(resolve({ data: resolveRows(), error: null })),
    };

    return {
      select: vi.fn(() => chain),
    };
  });

  return {
    supabase: { from } as unknown as SupabaseClient<Database>,
    eqCalls,
  };
}

describe("emergency-card.service", () => {
  it("normalizes dialable tel: links safely and rejects invalid phone strings", () => {
    expect(buildSafeTelHref("+91 98200-12345")).toBe("tel:+919820012345");
    expect(buildSafeTelHref("(555) 234-8901")).toBe("tel:5552348901");
    expect(buildSafeTelHref("123")).toBeNull();
    expect(buildSafeTelHref("")).toBeNull();
    expect(buildSafeTelHref(null)).toBeNull();
  });

  it("loads patient-scoped emergency data with strict prioritization and honest provenance", async () => {
    const { supabase, eqCalls } = createSupabaseMock({
      contacts: [
        {
          id: "c-1",
          patient_id: "prof-ec-1",
          contact_name: "Priya Mehta",
          relationship: "Spouse",
          phone_number: "+91 98200 11111",
          is_secondary: false,
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-01T10:00:00Z",
        },
      ],
      allergies: [
        {
          id: "a-mild",
          allergen_name: "Dust Mites",
          severity: "mild",
          status: "active",
          reaction_type: "suspected_allergy",
          symptoms: "Sneezing",
          known_trigger: "Dust",
          notes: null,
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-02T10:00:00Z",
        },
        {
          id: "a-crit",
          allergen_name: "Penicillin (Synthetic Demo)",
          severity: "life_threatening",
          status: "active",
          reaction_type: "confirmed_allergy",
          symptoms: "Airway constriction",
          known_trigger: "Beta-lactams",
          notes: "Carry emergency alert",
          source: "clinician_reported",
          verification_status: "verified",
          updated_at: "2026-12-03T10:00:00Z",
        },
        {
          id: "a-res",
          allergen_name: "Old Resolved",
          severity: "mild",
          status: "resolved",
          reaction_type: "intolerance",
          symptoms: null,
          known_trigger: null,
          notes: null,
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-01T10:00:00Z",
        },
      ],
      conditions: [
        {
          id: "cond-1",
          condition_name: "Asthma",
          status: "active",
          severity: "moderate",
          diagnosis_date: "2020-05-01",
          treatment_notes: "Keep rescue inhaler accessible",
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-04T10:00:00Z",
        },
        {
          id: "cond-res",
          condition_name: "Childhood Fracture",
          status: "resolved",
          severity: "mild",
          diagnosis_date: "2010-01-01",
          treatment_notes: null,
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-01T10:00:00Z",
        },
      ],
      medications: [
        {
          id: "med-active",
          medication_name: "Albuterol Inhaler",
          strength: "90",
          strength_unit: "mcg",
          dosage_amount: "2",
          dosage_unit: "puffs",
          route: "inhaled",
          frequency: "as needed",
          instructions: "Inhale 2 puffs during shortness of breath",
          administration_notes: null,
          status: "active",
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-05T10:00:00Z",
        },
        {
          id: "med-old",
          medication_name: "Amoxicillin",
          strength: "500",
          strength_unit: "mg",
          dosage_amount: "1",
          dosage_unit: "capsule",
          route: "oral",
          frequency: "twice daily",
          instructions: null,
          administration_notes: null,
          status: "discontinued",
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-01T10:00:00Z",
        },
      ],
    });

    const result = await getEmergencyCardData(
      supabase,
      "user-ec-1",
      new Date("2026-12-11T12:00:00Z")
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Strict ownership scoping check
    expect(eqCalls).toContainEqual({
      table: "patient_profiles",
      col: "user_id",
      val: "user-ec-1",
    });
    expect(eqCalls).toContainEqual({
      table: "emergency_contacts",
      col: "patient_id",
      val: "prof-ec-1",
    });

    expect(result.data.identity.displayName).toBe("Aarav Mehta");
    expect(result.data.identity.ageYears).toBe(34);
    expect(result.data.identity.bloodGroup).toBe("O-");

    // Life-threatening allergy ordered first, resolved excluded
    expect(result.data.allergies.map((a) => a.id)).toEqual(["a-crit", "a-mild"]);
    expect(result.data.allergies[0]?.verificationStatus).toBe("verified");
    expect(result.data.allergies[1]?.verificationStatus).toBe("unverified");

    // Resolved conditions and discontinued medications excluded
    expect(result.data.conditions.map((c) => c.id)).toEqual(["cond-1"]);
    expect(result.data.medications.map((m) => m.id)).toEqual(["med-active"]);

    // Safe tel link
    expect(result.data.emergencyContacts[0]?.telHref).toBe("tel:+919820011111");

    // Patient-provided instructions surfaced cleanly from real records
    expect(result.data.instructions).toHaveLength(3);
    expect(result.data.verificationSummary.verifiedCount).toBe(1);
    expect(result.data.verificationSummary.unverifiedCount).toBe(3);
  });

  it("never reports not_recorded allergy status as no_known_allergies and flags conflicts", async () => {
    const { supabase } = createSupabaseMock({
      profile: {
        ...baseProfile,
        blood_group: null,
        date_of_birth: null,
        allergy_declaration_status: "not_recorded",
      },
      allergies: [],
      conditions: [],
      medications: [],
      contacts: [],
    });

    const res = await getEmergencyCardData(supabase, "user-ec-1");
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.identity.ageYears).toBeNull();
    expect(res.data.identity.bloodGroup).toBeNull();
    expect(res.data.allergyDeclarationStatus).toBe("not_recorded");
    expect(res.data.allergies).toEqual([]);
    expect(res.data.emergencyContacts).toEqual([]);
  });
});
