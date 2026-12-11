import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ensurePatientProfile,
  getPatientProfileByUserId,
  updatePatientProfile,
} from "@/services/patient-profile.service";
import type { Database, PatientProfileRow } from "@/types/database";

const sampleProfile: PatientProfileRow = {
  id: "profile-uuid-1",
  user_id: "user-uuid-1",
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

describe("patient-profile.service", () => {
  it("retrieves an existing patient profile scoped to verified user_id", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const result = await getPatientProfileByUserId(supabase, "user-uuid-1");

    expect(from).toHaveBeenCalledWith("patient_profiles");
    expect(eq).toHaveBeenCalledWith("user_id", "user-uuid-1");
    expect(result).toEqual({ ok: true, data: sampleProfile });
  });

  it("provisions missing profile idempotently via upsert with ignoreDuplicates", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: sampleProfile, error: null });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ select, upsert });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const result = await ensurePatientProfile(supabase, "user-uuid-1");

    expect(upsert).toHaveBeenCalledWith(
      { user_id: "user-uuid-1" },
      { onConflict: "user_id", ignoreDuplicates: true }
    );
    expect(result).toEqual({ ok: true, data: sampleProfile });
  });

  it("strips immutable ownership fields on updatePatientProfile", async () => {
    const single = vi
      .fn()
      .mockResolvedValue({
        data: { ...sampleProfile, preferred_name: "Maya" },
        error: null,
      });
    const select = vi.fn().mockReturnValue({ single });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const tamperedPatch = {
      preferred_name: "Maya",
      user_id: "attacker-user-id",
      id: "attacker-profile-id",
    } as unknown as Parameters<typeof updatePatientProfile>[2];

    const result = await updatePatientProfile(
      supabase,
      "user-uuid-1",
      tamperedPatch
    );

    expect(update).toHaveBeenCalledWith({ preferred_name: "Maya" });
    expect(eq).toHaveBeenCalledWith("user_id", "user-uuid-1");
    expect(result.ok).toBe(true);
  });

  it("maps RLS violation and constraint errors safely", async () => {
    const single = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "42501", message: "new row violates row-level security" },
    });
    const select = vi.fn().mockReturnValue({ single });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const result = await updatePatientProfile(supabase, "user-uuid-2", {
      preferred_name: "Test",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("unauthorized");
    }
  });
});
