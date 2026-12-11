import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPortalOverviewData } from "@/services/portal.service";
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

describe("portal.service", () => {
  it("retrieves overview data strictly scoped to the verified patient profile", async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle });
    const profileSelect = vi.fn().mockReturnValue({ eq: profileEq });

    const conditionsLimit = vi.fn().mockResolvedValue({
      data: [],
      count: 0,
      error: null,
    });
    const conditionsOrder = vi.fn().mockReturnValue({ limit: conditionsLimit });
    const conditionsEq = vi.fn().mockReturnValue({ order: conditionsOrder });

    const activeStatusEq = vi.fn().mockResolvedValue({
      count: 0,
      error: null,
    });
    const activePatientEq = vi.fn().mockReturnValue({ eq: activeStatusEq });

    const conditionsSelect = vi.fn((_cols: string, opts?: { head?: boolean }) => {
      if (opts?.head) {
        return { eq: activePatientEq };
      }
      return { eq: conditionsEq };
    });

    const allergiesLimit = vi.fn().mockResolvedValue({
      data: [],
      count: 0,
      error: null,
    });
    const allergiesOrder = vi.fn().mockReturnValue({ limit: allergiesLimit });
    const allergiesEq = vi.fn().mockReturnValue({ order: allergiesOrder });
    const allergyHeadIn = vi.fn().mockResolvedValue({ count: 0, error: null });
    const allergyHeadEqVal = vi.fn().mockResolvedValue({ count: 0, error: null });
    const allergyHeadPatientEq = vi.fn().mockReturnValue({
      in: allergyHeadIn,
      eq: allergyHeadEqVal,
    });
    const allergiesSelect = vi.fn((_cols: string, opts?: { head?: boolean }) => {
      if (opts?.head) {
        return { eq: allergyHeadPatientEq };
      }
      return { eq: allergiesEq };
    });

    const contactsLimit = vi.fn().mockResolvedValue({
      data: [],
      count: 0,
      error: null,
    });
    const contactsOrder2 = vi.fn().mockReturnValue({ limit: contactsLimit });
    const contactsOrder1 = vi.fn().mockReturnValue({ order: contactsOrder2 });
    const contactsEq = vi.fn().mockReturnValue({ order: contactsOrder1 });
    const contactsSelect = vi.fn().mockReturnValue({ eq: contactsEq });

    const familyEq = vi.fn().mockResolvedValue({
      count: 0,
      error: null,
    });
    const familySelect = vi.fn().mockReturnValue({ eq: familyEq });

    const medsLimit = vi.fn().mockResolvedValue({
      data: [
        {
          id: "med-1",
          medication_name: "Metformin",
          medication_category: "endocrine_metabolic",
          medication_type: "prescription",
          strength: "500",
          strength_unit: "mg",
          dosage_amount: "1",
          dosage_unit: "tablet",
          route: "oral",
          frequency: "Twice daily",
          status: "active",
          start_date: "2026-11-01",
          source: "patient_reported",
          verification_status: "unverified",
          updated_at: "2026-12-10T12:00:00Z",
        },
      ],
      count: 1,
      error: null,
    });
    const medsOrder = vi.fn().mockReturnValue({ limit: medsLimit });
    const medsEq = vi.fn().mockReturnValue({ order: medsOrder });
    const medsStatusEq = vi.fn().mockResolvedValue({
      data: [{ status: "active" }],
      error: null,
    });
    const medicationsSelect = vi.fn((cols: string) => {
      if (cols === "status") {
        return { eq: medsStatusEq };
      }
      return { eq: medsEq };
    });

    const docsLimit = vi.fn().mockResolvedValue({
      data: [
        {
          id: "doc-1",
          title: "Complete Blood Count",
          category: "laboratory_reports",
          original_filename: "cbc.pdf",
          mime_type: "application/pdf",
          file_size: 2048,
          document_date: "2026-12-01",
          issuing_organization: "Sterling Lab",
          created_at: "2026-12-10T12:00:00Z",
        },
      ],
      count: 1,
      error: null,
    });
    const docsOrder = vi.fn().mockReturnValue({ limit: docsLimit });
    const docsEq = vi.fn().mockReturnValue({ order: docsOrder });
    const docsSelect = vi.fn().mockReturnValue({ eq: docsEq });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return { select: profileSelect };
      }
      if (table === "medical_conditions") {
        return { select: conditionsSelect };
      }
      if (table === "patient_allergies") {
        return { select: allergiesSelect };
      }
      if (table === "patient_medications") {
        return { select: medicationsSelect };
      }
      if (table === "emergency_contacts") {
        return { select: contactsSelect };
      }
      if (table === "family_medical_history") {
        return { select: familySelect };
      }
      if (table === "medical_documents") {
        return { select: docsSelect };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const result = await getPortalOverviewData(supabase, "user-uuid-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.profile.id).toBe("profile-uuid-1");
      expect(result.data.conditions).toEqual([]);
      expect(result.data.conditionsCount).toBe(0);
      expect(result.data.activeConditionsCount).toBe(0);
      expect(result.data.mostRecentlyUpdatedCondition).toBeNull();
      expect(result.data.emergencyContacts).toEqual([]);
      expect(result.data.familyHistoryCount).toBe(0);
      expect(result.data.documentsCount).toBe(1);
      expect(result.data.documents).toHaveLength(1);
      expect(result.data.documents[0]?.title).toBe("Complete Blood Count");
      expect(result.data.medicationsCount).toBe(1);
      expect(result.data.currentMedicationsCount).toBe(1);
      expect(result.data.historicalMedicationsCount).toBe(0);
    }
    expect(profileEq).toHaveBeenCalledWith("user_id", "user-uuid-1");
    expect(conditionsEq).toHaveBeenCalledWith("patient_id", "profile-uuid-1");
    expect(activeStatusEq).toHaveBeenCalledWith("status", "active");
    expect(contactsEq).toHaveBeenCalledWith("patient_id", "profile-uuid-1");
    expect(familyEq).toHaveBeenCalledWith("patient_id", "profile-uuid-1");
    expect(docsEq).toHaveBeenCalledWith("patient_id", "profile-uuid-1");
    const docsSelectedColumns = docsSelect.mock.calls[0]?.[0] as string;
    expect(docsSelectedColumns).not.toContain("storage_path");
  });
});
