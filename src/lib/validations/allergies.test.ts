import { describe, expect, it } from "vitest";
import {
  ALLERGEN_CATEGORIES,
  ALLERGY_DECLARATION_STATUSES,
  ALLERGY_REACTION_TYPES,
  ALLERGY_SEVERITIES,
  ALLERGY_STATUSES,
  allergyDeclarationSchema,
  patientAllergySchema,
} from "./allergies";

describe("allergy validation schemas", () => {
  it("validates all controlled allergy declaration states distinctly", () => {
    for (const status of ALLERGY_DECLARATION_STATUSES) {
      expect(allergyDeclarationSchema.safeParse({ status }).success).toBe(true);
    }
    expect(
      allergyDeclarationSchema.safeParse({ status: "none" }).success
    ).toBe(false);
  });

  it("accepts valid allergy categories, reaction types, severities, and statuses", () => {
    for (const allergenCategory of ALLERGEN_CATEGORIES) {
      for (const reactionType of ALLERGY_REACTION_TYPES) {
        const res = patientAllergySchema.safeParse({
          allergenName: "Amoxicillin",
          allergenCategory,
          reactionType,
          severity: ALLERGY_SEVERITIES[3], // life_threatening
          status: ALLERGY_STATUSES[0], // active
        });
        expect(res.success).toBe(true);
      }
    }
  });

  it("rejects future reaction dates, pre-1900 dates, and inverted reaction date order", () => {
    const inverted = patientAllergySchema.safeParse({
      allergenName: "Peanuts",
      allergenCategory: "food",
      reactionType: "confirmed_allergy",
      firstReactionDate: "2024-06-15",
      lastReactionDate: "2024-01-10",
    });
    expect(inverted.success).toBe(false);
    if (!inverted.success) {
      expect(
        inverted.error.issues.some((i) => i.path.includes("lastReactionDate"))
      ).toBe(true);
    }

    const pre1900 = patientAllergySchema.safeParse({
      allergenName: "Peanuts",
      allergenCategory: "food",
      reactionType: "suspected_allergy",
      firstReactionDate: "1899-12-31",
    });
    expect(pre1900.success).toBe(false);

    const futureDate = patientAllergySchema.safeParse({
      allergenName: "Peanuts",
      allergenCategory: "food",
      reactionType: "suspected_allergy",
      lastReactionDate: "2099-01-01",
    });
    expect(futureDate.success).toBe(false);
  });

  it("enforces the patient-allowed source policy on patient-submitted allergy records", () => {
    expect(
      patientAllergySchema.safeParse({
        allergenName: "Latex",
        allergenCategory: "latex",
        reactionType: "suspected_allergy",
        source: "patient_reported",
      }).success
    ).toBe(true);

    expect(
      patientAllergySchema.safeParse({
        allergenName: "Latex",
        allergenCategory: "latex",
        reactionType: "suspected_allergy",
        source: "unknown",
      }).success
    ).toBe(true);

    for (const blocked of [
      "clinician_reported",
      "imported_document",
      "laboratory_report",
      "hospital_record",
      "external_system",
      "system_generated",
    ]) {
      expect(
        patientAllergySchema.safeParse({
          allergenName: "Latex",
          allergenCategory: "latex",
          reactionType: "suspected_allergy",
          source: blocked,
        }).success
      ).toBe(false);
    }
  });
});
