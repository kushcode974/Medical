import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addEmergencyContact,
  addMedicalCondition,
  completePatientOnboarding,
  determineResumeStep,
  removeEmergencyContact,
  removeFamilyHistoryEntry,
  removeMedicalCondition,
  savePersonalInfo,
  setPrimaryEmergencyContact,
} from "@/services/onboarding.service";
import type { Database, PatientProfileRow } from "@/types/database";

const blankProfile: PatientProfileRow = {
  id: "prof-1",
  user_id: "user-1",
  full_legal_name: null,
  preferred_name: null,
  date_of_birth: null,
  biological_sex: null,
  blood_group: null,
  height_cm: null,
  weight_kg: null,
  measurements_recorded_at: null,
  measurements_source: "unknown",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "not_recorded",
  allergy_declaration_updated_at: null,
  profile_photo_path: null,
  onboarding_status: "not_started",
  onboarding_completed: false,
  onboarding_completed_at: null,
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

const completeBaseProfile: PatientProfileRow = {
  ...blankProfile,
  full_legal_name: "Maya Patel",
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 168,
  weight_kg: 64,
  onboarding_status: "in_progress",
};

describe("onboarding.service", () => {
  it("computes deterministic resume step from saved DB state", () => {
    expect(
      determineResumeStep({
        profile: blankProfile,
        emergencyContacts: [],
        familyHistory: [],
        medicalConditions: [],
      })
    ).toBe(1);

    expect(
      determineResumeStep({
        profile: {
          ...blankProfile,
          full_legal_name: "Maya Patel",
          date_of_birth: "1995-04-12",
          biological_sex: "female",
        },
        emergencyContacts: [],
        familyHistory: [],
        medicalConditions: [],
      })
    ).toBe(2);

    expect(
      determineResumeStep({
        profile: completeBaseProfile,
        emergencyContacts: [],
        familyHistory: [],
        medicalConditions: [],
      })
    ).toBe(3);

    expect(
      determineResumeStep({
        profile: completeBaseProfile,
        emergencyContacts: [
          {
            id: "ec-1",
            patient_id: "prof-1",
            contact_name: "Aarav Patel",
            relationship: "Spouse",
            phone_number: "+1 555 0101",
            is_secondary: false,
            created_at: "2026-12-10T12:00:00Z",
            updated_at: "2026-12-10T12:00:00Z",
          },
        ],
        familyHistory: [],
        medicalConditions: [],
      })
    ).toBe(4);
  });

  it("saves personal info without overwriting completion status when incomplete", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: blankProfile, error: null });
    const selectEq = vi.fn().mockReturnValue({ maybeSingle });
    const selectFn = vi.fn().mockReturnValue({ eq: selectEq });

    const single = vi.fn().mockResolvedValue({
      data: {
        ...blankProfile,
        full_legal_name: "Maya Patel",
        onboarding_status: "in_progress",
      },
      error: null,
    });
    const updateSelect = vi.fn().mockReturnValue({ single });
    const updateEq = vi.fn().mockReturnValue({ select: updateSelect });
    const updateFn = vi.fn().mockReturnValue({ eq: updateEq });

    const from = vi.fn().mockReturnValue({
      select: selectFn,
      update: updateFn,
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await savePersonalInfo(supabase, "user-1", {
      fullLegalName: "Maya Patel",
      preferredName: null,
      dateOfBirth: "1995-04-12",
      biologicalSex: "female",
    });

    expect(res.ok).toBe(true);
    expect(updateFn).toHaveBeenCalledWith({
      full_legal_name: "Maya Patel",
      preferred_name: null,
      date_of_birth: "1995-04-12",
      biological_sex: "female",
      onboarding_status: "in_progress",
    });
  });

  it("prevents duplicate emergency contacts", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: completeBaseProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const contactsEq = vi.fn().mockResolvedValue({
      data: [
        {
          id: "ec-1",
          contact_name: "Aarav Patel",
          phone_number: "+1 555 0101",
          is_secondary: false,
        },
      ],
      error: null,
    });
    const contactsSelect = vi.fn().mockReturnValue({ eq: contactsEq });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return { select: profileSelect };
      }
      return { select: contactsSelect };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await addEmergencyContact(supabase, "user-1", {
      contactName: "aarav patel",
      relationship: "Spouse",
      phoneNumber: "15550101",
      isPrimary: false,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("duplicate_record");
    }
  });

  it("forces patient_reported and unverified on new medical conditions", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: completeBaseProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const single = vi.fn().mockResolvedValue({
      data: {
        id: "cond-1",
        patient_id: "prof-1",
        condition_name: "Asthma",
        description: null,
        diagnosis_date: null,
        status: "active",
        source: "patient_reported",
        verification_status: "unverified",
        verified_by: null,
        verified_at: null,
        verification_notes: null,
        created_at: "2026-12-10T12:00:00Z",
        updated_at: "2026-12-10T12:00:00Z",
      },
      error: null,
    });
    const insertSelect = vi.fn().mockReturnValue({ single });
    const insertFn = vi.fn().mockReturnValue({ select: insertSelect });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return { select: profileSelect };
      }
      return { insert: insertFn };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await addMedicalCondition(supabase, "user-1", {
      conditionName: "Asthma",
      description: null,
      diagnosisDate: null,
      status: "active",
    });

    expect(res.ok).toBe(true);
    expect(insertFn).toHaveBeenCalledWith({
      patient_id: "prof-1",
      condition_name: "Asthma",
      description: null,
      diagnosis_date: null,
      status: "active",
      source: "patient_reported",
      verification_status: "unverified",
    });
  });

  it("blocks onboarding completion if required emergency contact is missing", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: completeBaseProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const emptyOrder = vi.fn().mockResolvedValue({ data: [], error: null });
    const contactsOrder1 = vi.fn().mockReturnValue({ order: emptyOrder });
    const contactsEq = vi.fn().mockReturnValue({ order: contactsOrder1 });
    const listEq = vi.fn().mockReturnValue({ order: emptyOrder });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return { select: profileSelect };
      }
      if (table === "emergency_contacts") {
        return { select: vi.fn().mockReturnValue({ eq: contactsEq }) };
      }
      return { select: vi.fn().mockReturnValue({ eq: listEq }) };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await completePatientOnboarding(supabase, "user-1");

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("constraint_violation");
    }
  });

  it("rejects malformed UUIDs before querying patient-owned delete or primary updates", async () => {
    const from = vi.fn();
    const supabase = { from } as unknown as SupabaseClient<Database>;

    const r1 = await removeEmergencyContact(supabase, "user-1", "not-a-uuid");
    const r2 = await removeFamilyHistoryEntry(supabase, "user-1", "bad-id");
    const r3 = await removeMedicalCondition(supabase, "user-1", "");
    const r4 = await setPrimaryEmergencyContact(supabase, "user-1", "bad-uuid");

    for (const res of [r1, r2, r3, r4]) {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("constraint_violation");
      }
    }
    expect(from).not.toHaveBeenCalled();
  });

  it("returns missing_record when deleting non-existent or cross-patient onboarding entries", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: completeBaseProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const delSelectEmpty = vi.fn().mockResolvedValue({ data: [], error: null });
    const delPatientEq = vi.fn().mockReturnValue({ select: delSelectEmpty });
    const delIdEq = vi.fn().mockReturnValue({ eq: delPatientEq });
    const delFn = vi.fn().mockReturnValue({ eq: delIdEq });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return { select: profileSelect };
      }
      return { delete: delFn };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const validUuid = "11111111-1111-4111-8111-111111111111";

    const r1 = await removeEmergencyContact(supabase, "user-1", validUuid);
    const r2 = await removeFamilyHistoryEntry(supabase, "user-1", validUuid);
    const r3 = await removeMedicalCondition(supabase, "user-1", validUuid);

    for (const res of [r1, r2, r3]) {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("missing_record");
      }
    }
    expect(delPatientEq).toHaveBeenCalledWith("patient_id", "prof-1");
  });

  it("returns deletedId when patient-owned onboarding deletion removes a matching row", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: completeBaseProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const validUuid = "22222222-2222-4222-8222-222222222222";
    const delSelectMatch = vi
      .fn()
      .mockResolvedValue({ data: [{ id: validUuid }], error: null });
    const delPatientEq = vi.fn().mockReturnValue({ select: delSelectMatch });
    const delIdEq = vi.fn().mockReturnValue({ eq: delPatientEq });
    const delFn = vi.fn().mockReturnValue({ eq: delIdEq });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return { select: profileSelect };
      }
      return { delete: delFn };
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const res = await removeEmergencyContact(supabase, "user-1", validUuid);

    expect(res).toEqual({ ok: true, data: { deletedId: validUuid } });
  });
});
