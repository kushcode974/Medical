import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  correctEncounterMedicationEvent,
  createEncounterEntry,
  createEncounterMedicationEvent,
  deleteUnlinkedEncounterEntry,
  filterAndSortEncounters,
  linkConditionToEncounter,
  resolveEncounterMedicationEventStates,
  transitionEncounterStatus,
  updateEncounterEntry,
} from "@/services/encounters.service";
import type {
  Database,
  MedicalEncounterMedicationRow,
  MedicalEncounterRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const ENCOUNTER_ID = "33333333-3333-4333-8333-333333333333";
const CONDITION_ID = "44444444-4444-4444-8444-444444444444";
const MEDICATION_ID = "55555555-5555-4555-8555-555555555555";
const EVENT_1_ID = "66666666-6666-4666-8666-666666666661";
const EVENT_2_ID = "66666666-6666-4666-8666-666666666662";
const EVENT_3_ID = "66666666-6666-4666-8666-666666666663";

const sampleProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: null,
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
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
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-01T10:00:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

function makeEncounter(
  overrides: Partial<MedicalEncounterRow> = {}
): MedicalEncounterRow {
  return {
    id: ENCOUNTER_ID,
    patient_id: PROFILE_ID,
    encounter_type: "clinic_consultation",
    title: "Cardiology Review",
    encounter_date: "2026-03-10",
    encounter_end_date: null,
    admission_date: null,
    discharge_date: null,
    status: "completed",
    facility_name: "Sterling Clinic",
    department: "Cardiology",
    clinician_name: "Dr. Patel",
    clinician_specialty: "Cardiology",
    reason_for_visit: "Follow-up",
    chief_complaint: null,
    symptoms: null,
    clinical_summary: null,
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
    created_at: "2026-03-10T10:00:00Z",
    updated_at: "2026-03-10T10:00:00Z",
    ...overrides,
  };
}

function makeMedEvent(
  overrides: Partial<MedicalEncounterMedicationRow> = {}
): MedicalEncounterMedicationRow {
  return {
    id: EVENT_1_ID,
    patient_id: PROFILE_ID,
    encounter_id: ENCOUNTER_ID,
    medication_id: MEDICATION_ID,
    change_type: "started",
    dosage_snapshot: "10 mg",
    frequency_snapshot: "Once daily",
    route_snapshot: "oral",
    status_snapshot: "active",
    change_notes: "Initial start",
    event_at: "2026-03-10T10:00:00Z",
    event_sequence: 1,
    supersedes_event_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-03-10T10:00:00Z",
    updated_at: "2026-03-10T10:00:00Z",
    ...overrides,
  };
}

function mockProfileOnlySupabase() {
  const maybeSingle = vi
    .fn()
    .mockResolvedValue({ data: sampleProfile, error: null });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn((table: string) => {
    if (table === "patient_profiles") {
      return { select };
    }
    throw new Error(`Unexpected table: ${table}`);
  });
  return { from } as unknown as SupabaseClient<Database>;
}

describe("Stage 13.4 encounters.service", () => {
  it("resolves effective active, superseded, and entered_in_error medication events accurately", () => {
    const e1 = makeMedEvent({
      id: EVENT_1_ID,
      change_type: "started",
      dosage_snapshot: "10 mg",
      event_at: "2026-03-10T10:00:00Z",
      event_sequence: 1,
    });
    const e2 = makeMedEvent({
      id: EVENT_2_ID,
      change_type: "corrected",
      dosage_snapshot: "20 mg",
      supersedes_event_id: EVENT_1_ID,
      change_notes: "Corrected tablet strength",
      event_at: "2026-03-10T10:05:00Z",
      event_sequence: 1,
    });
    const e3 = makeMedEvent({
      id: EVENT_3_ID,
      change_type: "held",
      supersedes_event_id: null,
      change_notes: "Temporarily held pending lab review",
      event_at: "2026-03-10T10:05:00Z",
      event_sequence: 2,
    });
    const e4 = makeMedEvent({
      id: "66666666-6666-4666-8666-666666666664",
      change_type: "entered_in_error",
      dosage_snapshot: null,
      supersedes_event_id: EVENT_3_ID,
      change_notes: "Hold applied to wrong visit",
      event_at: "2026-03-10T10:10:00Z",
      event_sequence: 1,
    });

    const resolved = resolveEncounterMedicationEventStates([e1, e2, e3, e4]);
    const byId = new Map(resolved.map((r) => [r.event.id, r]));

    expect(byId.get(EVENT_1_ID)?.isSuperseded).toBe(true);
    expect(byId.get(EVENT_1_ID)?.isEffectiveActive).toBe(false);
    expect(byId.get(EVENT_1_ID)?.canCorrectOrRetract).toBe(false);

    expect(byId.get(EVENT_2_ID)?.isSuperseded).toBe(false);
    expect(byId.get(EVENT_2_ID)?.isEffectiveActive).toBe(true);
    expect(byId.get(EVENT_2_ID)?.canCorrectOrRetract).toBe(true);

    expect(byId.get(EVENT_3_ID)?.isSuperseded).toBe(true);
    expect(byId.get(EVENT_3_ID)?.isRetracted).toBe(true);
    expect(byId.get(EVENT_3_ID)?.isEffectiveActive).toBe(false);

    expect(byId.get("66666666-6666-4666-8666-666666666664")?.isRetracted).toBe(
      true
    );
    expect(
      byId.get("66666666-6666-4666-8666-666666666664")?.canCorrectOrRetract
    ).toBe(false);
  });

  it("blocks patient attempts to forge clinician source or verification metadata on encounters", async () => {
    const supabase = mockProfileOnlySupabase();

    const forgedSource = await createEncounterEntry(supabase, USER_ID, {
      encounterType: "doctor_visit",
      title: "Clinic Visit",
      encounterDate: "2026-03-10",
      status: "completed",
      source: "clinician_reported",
    });
    expect(forgedSource.ok).toBe(false);
    if (!forgedSource.ok) {
      expect(forgedSource.error.code).toBe("unauthorized");
    }

    const forgedVerified = await createEncounterEntry(supabase, USER_ID, {
      encounterType: "doctor_visit",
      title: "Clinic Visit",
      encounterDate: "2026-03-10",
      status: "completed",
      verification_status: "verified",
    });
    expect(forgedVerified.ok).toBe(false);
    if (!forgedVerified.ok) {
      expect(forgedVerified.error.code).toBe("unauthorized");
    }
  });

  it("blocks editing or changing status of entered_in_error encounters", async () => {
    const profileMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const encMaybeSingle = vi.fn().mockResolvedValue({
      data: makeEncounter({ status: "entered_in_error" }),
      error: null,
    });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
          }),
        };
      }
      if (table === "medical_encounters") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ maybeSingle: encMaybeSingle }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;

    const editRes = await updateEncounterEntry(supabase, USER_ID, ENCOUNTER_ID, {
      encounterType: "clinic_consultation",
      title: "Attempted Reactivation",
      encounterDate: "2026-03-10",
      encounterEndDate: null,
      admissionDate: null,
      dischargeDate: null,
      status: "completed",
      facilityName: null,
      department: null,
      clinicianName: null,
      clinicianSpecialty: null,
      reasonForVisit: null,
      chiefComplaint: null,
      symptoms: null,
      clinicalSummary: null,
      treatmentSummary: null,
      outcomeNotes: null,
      followUpInstructions: null,
      followUpDate: null,
      patientNotes: null,
      sourceDetails: null,
    });
    expect(editRes.ok).toBe(false);
    if (!editRes.ok) {
      expect(editRes.error.code).toBe("constraint_violation");
    }

    const statusRes = await transitionEncounterStatus(
      supabase,
      USER_ID,
      ENCOUNTER_ID,
      "archived"
    );
    expect(statusRes.ok).toBe(false);
    if (!statusRes.ok) {
      expect(statusRes.error.code).toBe("constraint_violation");
    }
  });

  it("blocks physical deletion when condition links or medication events exist and guides to archival", async () => {
    const profileMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
          }),
        };
      }
      if (table === "medical_encounter_conditions") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
            }),
          }),
        };
      }
      if (table === "medical_encounter_medications") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ count: 2, error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;
    const delRes = await deleteUnlinkedEncounterEntry(
      supabase,
      USER_ID,
      ENCOUNTER_ID
    );
    expect(delRes.ok).toBe(false);
    if (!delRes.ok) {
      expect(delRes.error.code).toBe("constraint_violation");
      expect(delRes.error.message).toContain("Archive");
    }

    const fromDocsLinked = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
          }),
        };
      }
      if (table === "medical_encounter_conditions" || table === "medical_encounter_medications") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
            }),
          }),
        };
      }
      if (table === "medical_documents") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ count: 1, error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const docDelRes = await deleteUnlinkedEncounterEntry(
      { from: fromDocsLinked } as unknown as SupabaseClient<Database>,
      USER_ID,
      ENCOUNTER_ID
    );
    expect(docDelRes.ok).toBe(false);
    if (!docDelRes.ok) {
      expect(docDelRes.error.code).toBe("constraint_violation");
      expect(docDelRes.error.message).toContain("medical documents");
    }
  });

  it("rejects cross-patient condition linking and cross-patient medication events", async () => {
    const profileMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
          }),
        };
      }
      if (table === "medical_encounters") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: ENCOUNTER_ID,
                    patient_id: PROFILE_ID,
                    status: "completed",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "medical_conditions") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: null, // Not owned by patient A
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "patient_medications") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: MEDICATION_ID,
                    patient_id: "99999999-9999-4999-8999-999999999999",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;

    const crossCond = await linkConditionToEncounter(supabase, USER_ID, {
      encounterId: ENCOUNTER_ID,
      conditionId: CONDITION_ID,
      relationshipType: "addressed",
      clinicalNotes: null,
    });
    expect(crossCond.ok).toBe(false);
    if (!crossCond.ok) {
      expect(crossCond.error.code).toBe("unauthorized");
    }

    const crossMed = await createEncounterMedicationEvent(supabase, USER_ID, {
      encounterId: ENCOUNTER_ID,
      medicationId: MEDICATION_ID,
      changeType: "started",
      dosageSnapshot: "10 mg",
      frequencySnapshot: null,
      routeSnapshot: null,
      statusSnapshot: "active",
      changeNotes: null,
      eventAt: "2026-03-10T12:00:00Z",
      sourceDetails: null,
    });
    expect(crossMed.ok).toBe(false);
    if (!crossMed.ok) {
      expect(crossMed.error.code).toBe("unauthorized");
    }
  });

  it("prevents double supersession and allows append-only correction with monotonic event_at", async () => {
    const profileMaybeSingle = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });

    let existingSupersedingRow: { id: string } | null = { id: EVENT_2_ID };
    let capturedInsert: Record<string, unknown> | null = null;

    const from = vi.fn((table: string) => {
      if (table === "patient_profiles") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ maybeSingle: profileMaybeSingle }),
          }),
        };
      }
      if (table === "medical_encounter_medications") {
        return {
          select: vi.fn((cols: string) => {
            if (cols === "*") {
              return {
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: makeMedEvent({
                        id: EVENT_1_ID,
                        event_at: "2026-03-10T15:00:00Z",
                      }),
                      error: null,
                    }),
                  }),
                }),
              };
            }
            return {
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: existingSupersedingRow,
                    error: null,
                  }),
                }),
              }),
            };
          }),
          insert: vi.fn((payload: Record<string, unknown>) => {
            capturedInsert = payload;
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: makeMedEvent({
                    id: EVENT_2_ID,
                    change_type: "corrected",
                    supersedes_event_id: EVENT_1_ID,
                    event_at: String(payload.event_at),
                    event_sequence: 2,
                  }),
                  error: null,
                }),
              }),
            };
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const supabase = { from } as unknown as SupabaseClient<Database>;

    const duplicateSup = await correctEncounterMedicationEvent(
      supabase,
      USER_ID,
      {
        encounterId: ENCOUNTER_ID,
        medicationId: MEDICATION_ID,
        supersedesEventId: EVENT_1_ID,
        correctionKind: "corrected",
        dosageSnapshot: "20 mg",
        frequencySnapshot: null,
        routeSnapshot: null,
        statusSnapshot: null,
        changeNotes: "Attempt second branch",
        eventAt: "2026-03-10T16:00:00Z",
      }
    );
    expect(duplicateSup.ok).toBe(false);
    if (!duplicateSup.ok) {
      expect(duplicateSup.error.code).toBe("duplicate_record");
    }

    existingSupersedingRow = null;
    const validSup = await correctEncounterMedicationEvent(supabase, USER_ID, {
      encounterId: ENCOUNTER_ID,
      medicationId: MEDICATION_ID,
      supersedesEventId: EVENT_1_ID,
      correctionKind: "corrected",
      dosageSnapshot: "20 mg",
      frequencySnapshot: "Once daily",
      routeSnapshot: "oral",
      statusSnapshot: "active",
      changeNotes: "Corrected tablet dosage",
      // Older supplied eventAt clamps cleanly up to target event_at
      eventAt: "2026-03-10T12:00:00Z",
    });
    expect(validSup.ok).toBe(true);
    expect(capturedInsert).not.toBeNull();
    expect(
      (capturedInsert as unknown as { event_at: string }).event_at
    ).toBe("2026-03-10T15:00:00.000Z");
  });

  it("filters archived and entered_in_error encounters cleanly by default", () => {
    const items = [
      makeEncounter({ id: "1", title: "Active ER Visit", status: "completed" }),
      makeEncounter({ id: "2", title: "Archived Stay", status: "archived" }),
      makeEncounter({
        id: "3",
        title: "Mistaken Entry",
        status: "entered_in_error",
      }),
    ];

    const defaultVisible = filterAndSortEncounters(items, {
      includeArchived: false,
    });
    expect(defaultVisible.map((i) => i.id)).toEqual(["1"]);

    const allVisible = filterAndSortEncounters(items, {
      includeArchived: true,
    });
    expect(allVisible).toHaveLength(3);
  });
});
