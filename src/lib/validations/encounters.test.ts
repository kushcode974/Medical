import { describe, expect, it } from "vitest";
import {
  encounterConditionLinkSchema,
  encounterCreateSchema,
  encounterFilterSchema,
  encounterMedicationCorrectionSchema,
  encounterMedicationEventCreateSchema,
} from "@/lib/validations/encounters";

describe("Stage 13.4 encounter validation schemas", () => {
  it("accepts valid outpatient, inpatient, and planned encounters", () => {
    const outpatient = encounterCreateSchema.safeParse({
      encounterType: "clinic_consultation",
      title: "Annual Cardiology Review",
      encounterDate: "2026-03-10",
      status: "completed",
      facilityName: "City Heart Clinic",
      reasonForVisit: "Routine hypertension follow-up",
    });
    expect(outpatient.success).toBe(true);

    const inpatient = encounterCreateSchema.safeParse({
      encounterType: "hospital_admission",
      title: "Observation Stay",
      encounterDate: "2026-03-01",
      admissionDate: "2026-03-02",
      dischargeDate: "2026-03-05",
      encounterEndDate: "2026-03-05",
      followUpDate: "2026-03-19",
      status: "completed",
    });
    expect(inpatient.success).toBe(true);

    const planned = encounterCreateSchema.safeParse({
      encounterType: "follow_up",
      title: "Upcoming Lab Check",
      encounterDate: "2099-01-15",
      status: "planned",
    });
    expect(planned.success).toBe(true);
  });

  it("rejects future encounter dates unless status is planned and enforces intra-row date bounds", () => {
    const futureCompleted = encounterCreateSchema.safeParse({
      encounterType: "doctor_visit",
      title: "Future Visit",
      encounterDate: "2099-06-01",
      status: "completed",
    });
    expect(futureCompleted.success).toBe(false);

    const endBeforeDischarge = encounterCreateSchema.safeParse({
      encounterType: "hospital_discharge",
      title: "Inpatient Stay",
      encounterDate: "2026-03-01",
      admissionDate: "2026-03-01",
      dischargeDate: "2026-03-05",
      encounterEndDate: "2026-03-03",
      status: "completed",
    });
    expect(endBeforeDischarge.success).toBe(false);

    const startAfterDischarge = encounterCreateSchema.safeParse({
      encounterType: "hospital_discharge",
      title: "Inpatient Stay",
      encounterDate: "2026-03-06",
      admissionDate: "2026-03-01",
      dischargeDate: "2026-03-05",
      status: "completed",
    });
    expect(startAfterDischarge.success).toBe(false);

    const dischargeBeforeAdmission = encounterCreateSchema.safeParse({
      encounterType: "hospital_admission",
      title: "Inpatient Stay",
      encounterDate: "2026-03-01",
      admissionDate: "2026-03-05",
      dischargeDate: "2026-03-03",
      status: "completed",
    });
    expect(dischargeBeforeAdmission.success).toBe(false);

    const followUpBeforeVisit = encounterCreateSchema.safeParse({
      encounterType: "doctor_visit",
      title: "Follow-up contradiction",
      encounterDate: "2026-03-10",
      followUpDate: "2026-03-08",
      status: "completed",
    });
    expect(followUpBeforeVisit.success).toBe(false);
  });

  it("validates condition links, clinical medication events, and mandatory correction notes", () => {
    const validLink = encounterConditionLinkSchema.safeParse({
      encounterId: "11111111-1111-4111-8111-111111111111",
      conditionId: "22222222-2222-4222-8222-222222222222",
      relationshipType: "primary_diagnosis",
      clinicalNotes: "Evaluated during inpatient workup",
    });
    expect(validLink.success).toBe(true);

    const validMedEvent = encounterMedicationEventCreateSchema.safeParse({
      encounterId: "11111111-1111-4111-8111-111111111111",
      medicationId: "33333333-3333-4333-8333-333333333333",
      changeType: "dosage_changed",
      dosageSnapshot: "20 mg",
      frequencySnapshot: "Once daily",
      statusSnapshot: "modified",
      eventAt: "2026-03-10T10:30:00Z",
    });
    expect(validMedEvent.success).toBe(true);

    const missingReasonCorrection =
      encounterMedicationCorrectionSchema.safeParse({
        encounterId: "11111111-1111-4111-8111-111111111111",
        medicationId: "33333333-3333-4333-8333-333333333333",
        supersedesEventId: "44444444-4444-4444-8444-444444444444",
        correctionKind: "entered_in_error",
        changeNotes: "",
      });
    expect(missingReasonCorrection.success).toBe(false);

    const defaultFilter = encounterFilterSchema.parse({});
    expect(defaultFilter.includeArchived).toBe(false);
    expect(defaultFilter.sortBy).toBe("date_desc");
  });
});
