import { describe, expect, it } from "vitest";
import {
  getAllowedMedicationNextStatuses,
  isAllowedMedicationTransition,
  medicationCreateSchema,
  medicationFilterSchema,
  medicationStatusChangeSchema,
} from "./medications";

describe("medication validation schemas", () => {
  it("accepts minimal patient-entered medication without optional dates or dosage details", () => {
    const parsed = medicationCreateSchema.safeParse({
      medicationName: "Metformin",
      medicationCategory: "endocrine_metabolic",
      medicationType: "prescription",
      status: "active",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.medicationName).toBe("Metformin");
      expect(parsed.data.startDate).toBeNull();
      expect(parsed.data.endDate).toBeNull();
      expect(parsed.data.route).toBeNull();
    }
  });

  it("rejects untrusted clinical or system provenance sources", () => {
    const parsed = medicationCreateSchema.safeParse({
      medicationName: "Atorvastatin",
      source: "clinician_reported",
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects end_date earlier than start_date and future dates", () => {
    const reversed = medicationCreateSchema.safeParse({
      medicationName: "Amoxicillin",
      startDate: "2026-05-10",
      endDate: "2026-05-01",
      status: "completed",
    });
    expect(reversed.success).toBe(false);

    const future = medicationCreateSchema.safeParse({
      medicationName: "Amoxicillin",
      startDate: "2099-01-01",
      status: "prescribed",
    });
    expect(future.success).toBe(false);
  });

  it("enforces controlled lifecycle transitions while blocking terminal reversals", () => {
    expect(isAllowedMedicationTransition("prescribed", "active")).toBe(true);
    expect(isAllowedMedicationTransition("active", "modified")).toBe(true);
    expect(isAllowedMedicationTransition("active", "on_hold")).toBe(true);
    expect(isAllowedMedicationTransition("on_hold", "active")).toBe(true);
    expect(isAllowedMedicationTransition("active", "discontinued")).toBe(true);
    expect(isAllowedMedicationTransition("completed", "active")).toBe(false);
    expect(isAllowedMedicationTransition("discontinued", "active")).toBe(false);
    expect(getAllowedMedicationNextStatuses("completed")).toEqual(["completed"]);
    expect(getAllowedMedicationNextStatuses("discontinued")).toEqual(["discontinued"]);
  });

  it("validates strict metadata keys and rejects unexpected fields", () => {
    const extraField = medicationCreateSchema.safeParse({
      medicationName: "Lisinopril",
      verificationStatus: "verified",
    });
    expect(extraField.success).toBe(false);

    const statusChange = medicationStatusChangeSchema.safeParse({
      status: "discontinued",
      effectiveDate: "2026-06-01",
      actionNote: "Switched after dry cough side effect",
      discontinuationReason: "Switched after dry cough side effect",
    });
    expect(statusChange.success).toBe(true);

    const futurePauseDate = medicationStatusChangeSchema.safeParse({
      status: "on_hold",
      effectiveDate: "2099-02-01",
      actionNote: "Holding before surgery",
    });
    expect(futurePauseDate.success).toBe(false);

    const filter = medicationFilterSchema.parse({
      status: "current",
      category: "cardiovascular",
    });
    expect(filter.status).toBe("current");
    expect(filter.sortBy).toBe("updated_desc");
  });
});
