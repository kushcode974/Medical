import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type {
  Database,
  MedicalEncounterMedicationRow,
  PatientMedicationRow,
  PatientProfileRow,
} from "@/types/database";
import {
  changeMedicationStatus,
  createMedicationEntry,
  extractMedicationRegimenChanges,
  filterAndSortMedications,
  findPotentialDuplicateMedications,
  getMedicationAuditHistory,
  getMedicationRegistryData,
  updateMedicationEntry,
} from "./medications.service";
import type { PatientAuditHistoryItem } from "./provenance-audit.service";

const MOCK_PROFILE: PatientProfileRow = {
  id: "patient-a",
  user_id: "user-a",
  full_legal_name: "Test Patient A",
  preferred_name: null,
  date_of_birth: "1990-01-01",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 165,
  weight_kg: 62,
  measurements_recorded_at: "2026-01-01",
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
  onboarding_completed_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function makeMedRow(overrides: Partial<PatientMedicationRow> = {}): PatientMedicationRow {
  return {
    id: "med-1",
    patient_id: "patient-a",
    medication_name: "Metformin",
    generic_name: "Metformin hydrochloride",
    brand_name: "Glucophage",
    medication_category: "endocrine_metabolic",
    medication_type: "prescription",
    strength: "500",
    strength_unit: "mg",
    dosage_amount: "1",
    dosage_unit: "tablet",
    route: "oral",
    frequency: "Twice daily with meals",
    instructions: "Take after breakfast and dinner",
    administration_notes: null,
    start_date: "2026-01-15",
    end_date: null,
    adherence_notes: null,
    related_condition_id: null,
    related_document_id: null,
    indication: "Blood glucose management",
    prescribing_clinician: "Dr. Patel",
    prescribing_organization: "City Clinic",
    status: "active",
    discontinuation_reason: null,
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-01-15T00:00:00Z",
    updated_at: "2026-02-01T00:00:00Z",
    ...overrides,
  };
}

describe("medications.service", () => {
  it("filters current vs historical medications and sorts cleanly", () => {
    const activeMed = makeMedRow({ id: "m1", medication_name: "Metformin", status: "active" });
    const pausedMed = makeMedRow({ id: "m2", medication_name: "Albuterol", status: "on_hold" });
    const pastMed = makeMedRow({
      id: "m3",
      medication_name: "Amoxicillin",
      status: "completed",
      medication_category: "anti_infective",
    });

    const current = filterAndSortMedications([activeMed, pausedMed, pastMed], {
      status: "current",
      sortBy: "name_asc",
    });
    expect(current.map((m) => m.id)).toEqual(["m2", "m1"]);

    const historical = filterAndSortMedications([activeMed, pausedMed, pastMed], {
      status: "historical",
    });
    expect(historical.map((m) => m.id)).toEqual(["m3"]);
  });

  it("warns about potential duplicate medication names without auto-merging", () => {
    const existing = [makeMedRow({ medication_name: "Metformin", generic_name: "Metformin HCl" })];
    const matches = findPotentialDuplicateMedications(existing, "Metformin XR");
    expect(matches).toHaveLength(1);

    const selfExcluded = findPotentialDuplicateMedications(existing, "Metformin", "med-1");
    expect(selfExcluded).toHaveLength(0);
  });

  it("rejects linking another patient's condition or document during creation", async () => {
    const mockClient = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: MOCK_PROFILE, error: null }),
              }),
            }),
          };
        }
        if (table === "medical_conditions") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const result = await createMedicationEntry(mockClient, "user-a", {
      medicationName: "Lisinopril",
      genericName: null,
      brandName: null,
      medicationCategory: "cardiovascular",
      medicationType: "prescription",
      strength: "10",
      strengthUnit: "mg",
      dosageAmount: "1",
      dosageUnit: "tablet",
      route: "oral",
      frequency: "Once daily",
      instructions: null,
      administrationNotes: null,
      startDate: null,
      endDate: null,
      adherenceNotes: null,
      relatedConditionId: "550e8400-e29b-41d4-a716-446655440000",
      relatedDocumentId: null,
      indication: null,
      prescribingClinician: null,
      prescribingOrganization: null,
      status: "active",
      discontinuationReason: null,
      source: "patient_reported",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("unauthorized");
    }
  });

  it("blocks invalid transitions from completed/discontinued status and omits verification columns on update", async () => {
    const updateSpy = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return {
        eq: () => ({
          eq: () => ({
            select: () => ({
              single: async () => ({
                data: makeMedRow({ status: "modified" }),
                error: null,
              }),
            }),
          }),
        }),
      };
    });

    const completedClient = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: MOCK_PROFILE, error: null }),
              }),
            }),
          };
        }
        if (table === "patient_medications") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: "med-1",
                      status: "completed",
                      start_date: "2026-01-01",
                      end_date: "2026-01-10",
                      discontinuation_reason: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: updateSpy,
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const blocked = await changeMedicationStatus(completedClient, "user-a", "med-1", {
      status: "active",
      endDate: null,
      discontinuationReason: null,
    });
    expect(blocked.ok).toBe(false);
    expect(updateSpy).not.toHaveBeenCalled();

    const activeClient = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: MOCK_PROFILE, error: null }),
              }),
            }),
          };
        }
        if (table === "patient_medications") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: "med-1", status: "active", source: "patient_reported" },
                    error: null,
                  }),
                }),
              }),
            }),
            update: updateSpy,
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const updated = await updateMedicationEntry(activeClient, "user-a", "med-1", {
      medicationName: "Metformin",
      genericName: null,
      brandName: null,
      medicationCategory: "endocrine_metabolic",
      medicationType: "prescription",
      strength: "1000",
      strengthUnit: "mg",
      dosageAmount: "1",
      dosageUnit: "tablet",
      route: "oral",
      frequency: "Once daily",
      instructions: null,
      administrationNotes: null,
      startDate: null,
      endDate: null,
      adherenceNotes: null,
      relatedConditionId: null,
      relatedDocumentId: null,
      indication: null,
      prescribingClinician: null,
      prescribingOrganization: null,
      status: "modified",
      discontinuationReason: null,
      source: "patient_reported",
    });

    expect(updated.ok).toBe(true);
    const payload = updateSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).toBeDefined();
    expect("verification_status" in payload).toBe(false);
    expect("verified_by" in payload).toBe(false);
    expect("patient_id" in payload).toBe(false);
  });

  it("deduplicates bidirectional linked documents, resolves originating encounters, and summarizes lifecycle counts", async () => {
    const med = makeMedRow({ id: "med-1", related_document_id: "doc-1", status: "active" });
    const encMedEvents: MedicalEncounterMedicationRow[] = [
      {
        id: "eme-1",
        patient_id: "patient-a",
        encounter_id: "enc-1",
        medication_id: "med-1",
        change_type: "prescribed",
        dosage_snapshot: "500 mg",
        frequency_snapshot: "Twice daily",
        route_snapshot: "oral",
        status_snapshot: "prescribed",
        change_notes: "Initial prescription",
        event_at: "2026-01-15T10:00:00Z",
        event_sequence: 1,
        supersedes_event_id: null,
        source: "patient_reported",
        source_details: null,
        verification_status: "unverified",
        verified_by: null,
        verified_at: null,
        verification_notes: null,
        created_at: "2026-01-15T10:00:00Z",
        updated_at: "2026-01-15T10:00:00Z",
      },
      {
        id: "eme-2",
        patient_id: "patient-a",
        encounter_id: "enc-2",
        medication_id: "med-1",
        change_type: "dosage_changed",
        dosage_snapshot: "1000 mg",
        frequency_snapshot: "Once daily",
        route_snapshot: "oral",
        status_snapshot: "modified",
        change_notes: "Adjusted during follow-up",
        event_at: "2026-02-01T11:00:00Z",
        event_sequence: 1,
        supersedes_event_id: null,
        source: "patient_reported",
        source_details: null,
        verification_status: "unverified",
        verified_by: null,
        verified_at: null,
        verification_notes: null,
        created_at: "2026-02-01T11:00:00Z",
        updated_at: "2026-02-01T11:00:00Z",
      },
    ];

    const mockClient = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: MOCK_PROFILE, error: null }),
              }),
            }),
          };
        }
        if (table === "patient_medications") {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({ data: [med], error: null }),
              }),
            }),
          };
        }
        if (table === "medical_conditions") {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        if (table === "medical_documents") {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    {
                      id: "doc-1",
                      title: "Metformin Prescription",
                      category: "prescriptions",
                      document_date: "2026-01-15",
                      mime_type: "application/pdf",
                      file_size: 2048,
                      source: "patient_reported",
                      verification_status: "unverified",
                      created_at: "2026-01-15T00:00:00Z",
                      related_medication_id: "med-1",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "medical_encounter_medications") {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  order: async () => ({ data: encMedEvents, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "medical_encounters") {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    {
                      id: "enc-1",
                      title: "Initial Diabetes Consultation",
                      encounter_type: "clinic_consultation",
                      encounter_date: "2026-01-15",
                      status: "completed",
                      facility_name: "City Clinic",
                      clinician_name: "Dr. Patel",
                    },
                    {
                      id: "enc-2",
                      title: "Follow-up Visit",
                      encounter_type: "follow_up",
                      encounter_date: "2026-02-01",
                      status: "completed",
                      facility_name: "City Clinic",
                      clinician_name: "Dr. Patel",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    const res = await getMedicationRegistryData(mockClient, "user-a");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.summary.totalCount).toBe(1);
      expect(res.data.summary.currentCount).toBe(1);
      expect(res.data.summary.historicalCount).toBe(0);
      expect(res.data.linkedDocumentsByMedication["med-1"]).toHaveLength(1);
      expect(res.data.originatingEncounterByMedication["med-1"]?.encounter.id).toBe(
        "enc-1"
      );
      expect(res.data.encounterEventsByMedication["med-1"]).toHaveLength(2);
    }
  });

  it("supports pausing without setting end_date, resuming, completing/discontinuing with date validation, and extracting dosage history", async () => {
    const updatePayloads: Record<string, unknown>[] = [];
    let currentStatus: PatientMedicationRow["status"] = "active";

    const lifecycleClient = {
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: MOCK_PROFILE, error: null }),
              }),
            }),
          };
        }
        if (table === "patient_medications") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: "med-1",
                      status: currentStatus,
                      start_date: "2026-02-01",
                      end_date: null,
                      adherence_notes: null,
                      discontinuation_reason: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updatePayloads.push(payload);
              currentStatus = payload.status as PatientMedicationRow["status"];
              return {
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      single: async () => ({
                        data: makeMedRow({ status: currentStatus }),
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient<Database>;

    // Pause before start_date is rejected
    const badDatePause = await changeMedicationStatus(
      lifecycleClient,
      "user-a",
      "med-1",
      {
        status: "on_hold",
        effectiveDate: "2026-01-15",
        endDate: null,
        actionNote: "Pre-procedure hold",
        discontinuationReason: null,
      }
    );
    expect(badDatePause.ok).toBe(false);

    // Valid pause preserves null end_date & records adherence pause entry
    const paused = await changeMedicationStatus(lifecycleClient, "user-a", "med-1", {
      status: "on_hold",
      effectiveDate: "2026-02-10",
      endDate: null,
      actionNote: "Holding temporarily before fasting lab test",
      discontinuationReason: null,
    });
    expect(paused.ok).toBe(true);
    expect(updatePayloads[0]?.end_date).toBeUndefined();
    expect(String(updatePayloads[0]?.adherence_notes)).toContain(
      "Paused (2026-02-10): Holding temporarily"
    );

    // Pausing an already paused medication is blocked
    const doublePause = await changeMedicationStatus(
      lifecycleClient,
      "user-a",
      "med-1",
      {
        status: "on_hold",
        effectiveDate: "2026-02-11",
        endDate: null,
        actionNote: null,
        discontinuationReason: null,
      }
    );
    expect(doublePause.ok).toBe(false);

    // Resume back to active cleanly
    const resumed = await changeMedicationStatus(lifecycleClient, "user-a", "med-1", {
      status: "active",
      effectiveDate: "2026-02-12",
      endDate: null,
      actionNote: "Restarted after lab draw",
      discontinuationReason: null,
    });
    expect(resumed.ok).toBe(true);
    expect(String(updatePayloads[1]?.adherence_notes)).toContain(
      "Resumed (2026-02-12): Restarted after lab draw"
    );

    // Discontinue sets end_date and discontinuation_reason
    const stopped = await changeMedicationStatus(lifecycleClient, "user-a", "med-1", {
      status: "discontinued",
      effectiveDate: "2026-03-01",
      endDate: "2026-03-01",
      actionNote: "Switched to alternative therapy",
      discontinuationReason: "Switched to alternative therapy",
    });
    expect(stopped.ok).toBe(true);
    expect(updatePayloads[2]?.end_date).toBe("2026-03-01");
    expect(updatePayloads[2]?.discontinuation_reason).toBe(
      "Switched to alternative therapy"
    );

    // Extract dosage & prescription history from audit logs
    const auditItems: PatientAuditHistoryItem[] = [
      {
        entityType: "medication",
        entityLabel: "Medication",
        eventType: "updated",
        eventLabel: "Updated",
        actorRole: "patient",
        actorRoleLabel: "Patient",
        previousSourceLabel: "Patient Reported",
        newSourceLabel: "Patient Reported",
        previousVerificationLabel: "Unverified",
        newVerificationLabel: "Unverified",
        previousValues: { strength: "500", frequency: "Twice daily" },
        newValues: { strength: "1000", frequency: "Once daily" },
        changeSummary: "Medication updated: Metformin",
        occurredAt: "2026-02-15T09:00:00Z",
      },
    ];
    const regimenChanges = extractMedicationRegimenChanges(auditItems);
    expect(regimenChanges).toHaveLength(1);
    expect(regimenChanges[0]?.fieldsChanged).toEqual([
      { label: "Strength", previousValue: "500", newValue: "1000" },
      {
        label: "Frequency",
        previousValue: "Twice daily",
        newValue: "Once daily",
      },
    ]);

    // Unauthorized access check via audit history rejects unverified user cleanly
    const unauthClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    } as unknown as SupabaseClient<Database>;
    const auditRes = await getMedicationAuditHistory(
      unauthClient,
      "user-a",
      "med-1"
    );
    expect(auditRes.ok).toBe(false);
    if (!auditRes.ok) {
      expect(auditRes.error.code).toBe("authentication_failure");
    }
  });
});
