import { describe, expect, it } from "vitest";
import {
  basicMedicalSchema,
  completeOnboardingSchema,
  emergencyContactSchema,
  familyHistorySchema,
  medicalConditionSchema,
  personalInfoSchema,
} from "@/lib/validations/onboarding";

describe("onboarding validation schemas", () => {
  it("validates Step 1 personal info and rejects future or pre-1900 DOB", () => {
    expect(
      personalInfoSchema.safeParse({
        fullLegalName: "Maya Patel",
        preferredName: "Maya",
        dateOfBirth: "1995-04-12",
        biologicalSex: "female",
      }).success
    ).toBe(true);

    expect(
      personalInfoSchema.safeParse({
        fullLegalName: "Maya Patel",
        dateOfBirth: "2099-01-01",
        biologicalSex: "female",
      }).success
    ).toBe(false);

    expect(
      personalInfoSchema.safeParse({
        fullLegalName: "Maya Patel",
        dateOfBirth: "1850-01-01",
        biologicalSex: "female",
      }).success
    ).toBe(false);
  });

  it("validates Step 2 basic medical info and rejects unrealistic numbers", () => {
    const valid = basicMedicalSchema.safeParse({
      bloodGroup: "O+",
      heightCm: "168.5",
      weightKg: "64.2",
    });
    expect(valid.success).toBe(true);

    expect(
      basicMedicalSchema.safeParse({
        bloodGroup: "unknown",
        heightCm: "170",
        weightKg: "70",
      }).success
    ).toBe(true);

    expect(
      basicMedicalSchema.safeParse({
        bloodGroup: "O+",
        heightCm: "-5",
        weightKg: "70",
      }).success
    ).toBe(false);

    expect(
      basicMedicalSchema.safeParse({
        bloodGroup: "Z+",
        heightCm: "170",
        weightKg: "900",
      }).success
    ).toBe(false);
  });

  it("validates Step 3 emergency contacts and rejects malformed phone numbers", () => {
    expect(
      emergencyContactSchema.safeParse({
        contactName: "Aarav Patel",
        relationship: "Spouse",
        phoneNumber: "+1 555 014 8820",
        isPrimary: true,
      }).success
    ).toBe(true);

    expect(
      emergencyContactSchema.safeParse({
        contactName: "Aarav Patel",
        relationship: "Spouse",
        phoneNumber: "123",
        isPrimary: false,
      }).success
    ).toBe(false);
  });

  it("validates Step 4 family history with Reported vs Unknown/Undisclosed", () => {
    expect(
      familyHistorySchema.safeParse({
        familyRelationship: "Mother",
        status: "reported",
        medicalCondition: "",
      }).success
    ).toBe(false);

    const unknownRes = familyHistorySchema.safeParse({
      familyRelationship: "Family",
      status: "unknown",
      medicalCondition: "",
    });
    expect(unknownRes.success).toBe(true);
    if (unknownRes.success) {
      expect(unknownRes.data.medicalCondition).toBe("Unknown family history");
    }
  });

  it("validates Step 5 medical conditions and rejects future diagnosis dates", () => {
    expect(
      medicalConditionSchema.safeParse({
        conditionName: "Asthma",
        status: "active",
        diagnosisDate: "2018-06-15",
      }).success
    ).toBe(true);

    expect(
      medicalConditionSchema.safeParse({
        conditionName: "Asthma",
        status: "active",
        diagnosisDate: "2099-01-01",
      }).success
    ).toBe(false);
  });

  it("requires confirmation acknowledgement on Step 6", () => {
    expect(
      completeOnboardingSchema.safeParse({ confirmAccuracy: false }).success
    ).toBe(false);
    expect(
      completeOnboardingSchema.safeParse({ confirmAccuracy: true }).success
    ).toBe(true);
  });
});
