import { describe, expect, it } from "vitest";
import {
  PATIENT_SELECTABLE_RECORD_SOURCES,
  RECORD_SOURCES,
  VERIFICATION_STATUSES,
  isRecordClinicallyVerified,
  normalizeRecordSource,
  normalizeVerificationStatus,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import {
  formatRecordSource,
  formatVerificationStatus,
  recordSourceBadgeVariant,
  verificationStatusBadgeVariant,
} from "@/lib/utils/format";

describe("Stage 8 provenance classification & verification lifecycle", () => {
  it("defines all 8 canonical record sources and all 5 verification lifecycle states", () => {
    expect(RECORD_SOURCES).toEqual([
      "patient_reported",
      "clinician_reported",
      "imported_document",
      "laboratory_report",
      "hospital_record",
      "external_system",
      "system_generated",
      "unknown",
    ]);

    expect(VERIFICATION_STATUSES).toEqual([
      "unverified",
      "pending_review",
      "verified",
      "rejected",
      "requires_reconfirmation",
    ]);

    expect(PATIENT_SELECTABLE_RECORD_SOURCES).toEqual([
      "patient_reported",
      "unknown",
    ]);
    expect(PATIENT_SELECTABLE_RECORD_SOURCES).not.toContain("clinician_reported");
    expect(PATIENT_SELECTABLE_RECORD_SOURCES).not.toContain("system_generated");
    expect(PATIENT_SELECTABLE_RECORD_SOURCES).not.toContain("imported_document");
    expect(PATIENT_SELECTABLE_RECORD_SOURCES).not.toContain("laboratory_report");
    expect(PATIENT_SELECTABLE_RECORD_SOURCES).not.toContain("hospital_record");
    expect(PATIENT_SELECTABLE_RECORD_SOURCES).not.toContain("external_system");
  });

  it("separates source from verification status and normalizes legacy values safely", () => {
    expect(normalizeRecordSource("clinician_verified")).toBe(
      "clinician_reported"
    );
    expect(normalizeRecordSource("laboratory_report")).toBe("laboratory_report");
    expect(normalizeRecordSource(null)).toBe("unknown");
    expect(normalizeRecordSource("unexpected_origin")).toBe("unknown");

    // Source never implies verification
    expect(normalizeVerificationStatus(null)).toBe("unverified");
    expect(normalizeVerificationStatus("bogus")).toBe("unverified");
    expect(isRecordClinicallyVerified("unverified")).toBe(false);
    expect(isRecordClinicallyVerified("pending_review")).toBe(false);
    expect(isRecordClinicallyVerified("requires_reconfirmation")).toBe(false);
    expect(isRecordClinicallyVerified("rejected")).toBe(false);
    expect(isRecordClinicallyVerified("verified")).toBe(true);

    expect(formatRecordSource("laboratory_report")).toBe("Laboratory Report");
    expect(formatRecordSource("clinician_verified")).toBe("Clinician Reported");
    expect(formatVerificationStatus("requires_reconfirmation")).toBe(
      "Requires Reconfirmation"
    );
    expect(recordSourceBadgeVariant("laboratory_report")).toBe("info");
    expect(recordSourceBadgeVariant("patient_reported")).toBe("neutral");
    expect(verificationStatusBadgeVariant("verified")).toBe("verified");
    expect(verificationStatusBadgeVariant("rejected")).toBe("error");
    expect(verificationStatusBadgeVariant("pending_review")).toBe("caution");
  });

  it("blocks patient attempts to self-verify, supply verifier metadata, or claim clinician/system provenance", () => {
    const selfVerify = validatePatientProvenanceInput({
      source: "patient_reported",
      verification_status: "verified",
    });
    expect(selfVerify.ok).toBe(false);
    if (!selfVerify.ok) {
      expect(selfVerify.code).toBe("unauthorized");
    }

    const verifierSpoof = validatePatientProvenanceInput({
      source: "laboratory_report",
      verified_by: "11111111-1111-4111-8111-111111111111",
    });
    expect(verifierSpoof.ok).toBe(false);
    if (!verifierSpoof.ok) {
      expect(verifierSpoof.code).toBe("unauthorized");
    }

    const reconfirmSpoof = validatePatientProvenanceInput({
      verificationStatus: "requires_reconfirmation",
    });
    expect(reconfirmSpoof.ok).toBe(false);

    for (const restricted of [
      "clinician_reported",
      "imported_document",
      "laboratory_report",
      "hospital_record",
      "external_system",
      "system_generated",
    ]) {
      const blockedResult = validatePatientProvenanceInput({
        source: restricted,
      });
      expect(blockedResult.ok).toBe(false);
      if (!blockedResult.ok) {
        expect(blockedResult.code).toBe("unauthorized");
      }
    }

    const validPatientInput = validatePatientProvenanceInput({
      source: "patient_reported",
    });
    expect(validPatientInput).toEqual({
      ok: true,
      source: "patient_reported",
      verificationStatus: "unverified",
    });

    const validUnknownInput = validatePatientProvenanceInput({
      source: "unknown",
    });
    expect(validUnknownInput).toEqual({
      ok: true,
      source: "unknown",
      verificationStatus: "unverified",
    });
  });
});
