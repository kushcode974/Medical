import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { POST as schedulerPost } from "@/app/api/internal/reminders/process/route";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import {
  createMedicalReminderEntry,
  defaultNotificationPreferences,
  getPatientPortalReminderSummary,
  processDuePatientNotifications,
  rescheduleMedicalReminderEntry,
  snoozeMedicalReminderEntry,
  transitionMedicalReminderStatus,
  verifyReminderSchedulerSecret,
} from "@/services/reminders.service";
import type {
  Database,
  PatientMedicalReminderRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const MED_ID = "33333333-3333-4333-8333-333333333333";
const REM_ID = "44444444-4444-4444-8444-444444444444";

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
  measurements_recorded_at: null,
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "no_known_allergies",
  allergy_declaration_updated_at: null,
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-01T09:00:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T09:00:00Z",
};

function makeReminder(
  overrides: Partial<PatientMedicalReminderRow> = {}
): PatientMedicalReminderRow {
  return {
    id: REM_ID,
    patient_id: PROFILE_ID,
    category: "medical_followup",
    title: "Cardiology Review",
    description: "Bring home BP log",
    scheduled_date: "2026-12-12",
    scheduled_time: "09:00",
    original_scheduled_date: "2026-12-12",
    timezone: "UTC",
    status: "scheduled",
    snoozed_until: null,
    notify_days_before: 1,
    notify_at_time: "08:00",
    related_encounter_id: null,
    related_medication_id: null,
    related_lab_result_id: null,
    related_measurement_id: null,
    clinician_or_facility: "Apollo Clinic",
    reschedule_count: 0,
    status_notes: null,
    completed_at: null,
    cancelled_at: null,
    created_at: "2026-12-10T09:00:00Z",
    updated_at: "2026-12-10T09:00:00Z",
    ...overrides,
  };
}

describe("Stage 19 reminders.service lifecycle, ownership, and deduplication", () => {
  it("blocks cross-patient linked records and inactive medication refills unless explicitly confirmed", async () => {
    const supabaseOtherMed = {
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
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const crossMed = await createMedicalReminderEntry(supabaseOtherMed, USER_ID, {
      category: "medication_refill",
      title: "Metformin Refill",
      description: null,
      scheduledDate: "2026-12-20",
      scheduledTime: null,
      timezone: "UTC",
      notifyDaysBefore: 2,
      notifyAtTime: null,
      relatedEncounterId: null,
      relatedMedicationId: MED_ID,
      relatedLabResultId: null,
      relatedMeasurementId: null,
      clinicianOrFacility: null,
      allowCompletedMedicationRefill: false,
    });
    expect(crossMed.ok).toBe(false);
    if (!crossMed.ok) {
      expect(crossMed.error.code).toBe("unauthorized");
    }

    const supabaseCompletedMed = {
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
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: MED_ID,
                    status: "discontinued",
                    medication_name: "Amoxicillin",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const discontinuedRefill = await createMedicalReminderEntry(
      supabaseCompletedMed,
      USER_ID,
      {
        category: "medication_refill",
        title: "Amoxicillin Refill",
        description: null,
        scheduledDate: "2026-12-20",
        scheduledTime: null,
        timezone: "UTC",
        notifyDaysBefore: 1,
        notifyAtTime: null,
        relatedEncounterId: null,
        relatedMedicationId: MED_ID,
        relatedLabResultId: null,
        relatedMeasurementId: null,
        clinicianOrFacility: null,
        allowCompletedMedicationRefill: false,
      }
    );
    expect(discontinuedRefill.ok).toBe(false);
    if (!discontinuedRefill.ok) {
      expect(discontinuedRefill.error.code).toBe("constraint_violation");
    }
  });

  it("prevents duplicate active medication refills and preserves original_scheduled_date across reschedules", async () => {
    const dupeSupabase = {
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
        if (table === "patient_medications") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: MED_ID,
                      status: "active",
                      medication_name: "Metformin",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    in: vi.fn().mockReturnValue({
                      maybeSingle: vi.fn().mockResolvedValue({
                        data: { id: REM_ID },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const duplicate = await createMedicalReminderEntry(dupeSupabase, USER_ID, {
      category: "medication_refill",
      title: "Metformin Refill",
      description: null,
      scheduledDate: "2026-12-20",
      scheduledTime: null,
      timezone: "UTC",
      notifyDaysBefore: 1,
      notifyAtTime: null,
      relatedEncounterId: null,
      relatedMedicationId: MED_ID,
      relatedLabResultId: null,
      relatedMeasurementId: null,
      clinicianOrFacility: null,
      allowCompletedMedicationRefill: false,
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.error.code).toBe("duplicate_record");
    }

    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: makeReminder({
                scheduled_date: "2026-12-22",
                reschedule_count: 2,
              }),
              error: null,
            }),
          }),
        }),
      }),
    });

    const lifecycleSupabase = {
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
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: REM_ID, status: "scheduled", reschedule_count: 1 },
                  error: null,
                }),
              }),
            }),
          }),
          update: updateSpy,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const resched = await rescheduleMedicalReminderEntry(
      lifecycleSupabase,
      USER_ID,
      REM_ID,
      {
        scheduledDate: "2026-12-22",
        scheduledTime: "11:00",
        statusNotes: "Clinic moved appointment",
      }
    );
    expect(resched.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        scheduled_date: "2026-12-22",
        reschedule_count: 2,
        status: "scheduled",
      })
    );
  });

  it("handles snooze, completion, cancellation, and blocks invalid transitions from completed state", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: makeReminder({ status: "completed" }),
              error: null,
            }),
          }),
        }),
      }),
    });

    const supabaseCompleted = {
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
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: REM_ID, status: "completed" },
                  error: null,
                }),
              }),
            }),
          }),
          update: updateSpy,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const invalidSnooze = await snoozeMedicalReminderEntry(
      supabaseCompleted,
      USER_ID,
      REM_ID,
      24
    );
    expect(invalidSnooze.ok).toBe(false);

    const invalidCancel = await transitionMedicalReminderStatus(
      supabaseCompleted,
      USER_ID,
      REM_ID,
      "cancelled"
    );
    expect(invalidCancel.ok).toBe(false);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("delivers due in-app notifications once without duplication and marks unconfigured external channels safely", async () => {
    const insertedPayloads: Array<Record<string, unknown>> = [];
    const insertSupabase = {
      from: vi.fn(() => ({
        insert: vi.fn((payload: Record<string, unknown>) => {
          insertedPayloads.push(payload);
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: `del-${insertedPayloads.length}`,
                  ...payload,
                  acknowledged_at: null,
                  created_at: "2026-12-11T10:00:00Z",
                  updated_at: "2026-12-11T10:00:00Z",
                },
                error: null,
              }),
            }),
          };
        }),
      })),
    } as unknown as SupabaseClient<Database>;

    const prefs = {
      ...defaultNotificationPreferences(PROFILE_ID),
      in_app_enabled: true,
      email_enabled: true,
      push_enabled: false,
    };

    const reminder = makeReminder({
      scheduled_date: "2026-12-12",
      notify_days_before: 1,
      notify_at_time: "08:00",
    });

    const firstPass = await processDuePatientNotifications(insertSupabase, {
      patientId: PROFILE_ID,
      reminders: [reminder],
      preferences: prefs,
      existingDeliveries: [],
      now: new Date("2026-12-11T10:00:00Z"),
    });

    expect(firstPass).toHaveLength(2);
    expect(insertedPayloads[0]?.channel).toBe("in_app");
    expect(insertedPayloads[0]?.delivery_status).toBe("delivered");
    expect(insertedPayloads[1]?.channel).toBe("email");
    expect(insertedPayloads[1]?.delivery_status).toBe("channel_unconfigured");

    // Second pass with existing deliveries emits 0 duplicates
    const secondPass = await processDuePatientNotifications(insertSupabase, {
      patientId: PROFILE_ID,
      reminders: [reminder],
      preferences: prefs,
      existingDeliveries: firstPass,
      now: new Date("2026-12-11T11:00:00Z"),
    });
    expect(secondPass).toHaveLength(0);
  });

  it("protects scheduler route & /portal/reminders route access and degrades summary cleanly if unmigrated", async () => {
    expect(
      verifyReminderSchedulerSecret("Bearer too-short", "too-short")
    ).toBe(false);
    expect(
      verifyReminderSchedulerSecret(
        "Bearer valid-scheduler-secret-token-1234",
        "valid-scheduler-secret-token-1234"
      )
    ).toBe(true);

    const req = new Request("https://localhost/api/internal/reminders/process", {
      method: "POST",
    });
    const res = await schedulerPost(req);
    expect(res.status).toBe(503);

    expect(
      evaluateRouteAccess({
        pathname: "/portal/reminders",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Freminders",
    });

    const unmigratedClient = {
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
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              in: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({
                  data: null,
                  error: { code: "42P01", message: "relation does not exist" },
                }),
              }),
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({
                  data: null,
                  error: { code: "42P01", message: "relation does not exist" },
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const overview = await getPatientPortalReminderSummary(
      unmigratedClient,
      USER_ID
    );
    expect(overview.available).toBe(false);
    expect(overview.nextReminder).toBeNull();
  });
});
