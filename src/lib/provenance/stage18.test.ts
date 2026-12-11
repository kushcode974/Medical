import { describe, expect, it } from "vitest";
import {
  assertClinicianVerificationAuthority,
  evaluatePatientRecordMutationPolicy,
  normalizeRecordSource,
  normalizeVerificationStatus,
  resolvePreservedSourceOnUpdate,
  validateClinicianVerificationTransition,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";

describe("Stage 18 provenance, source preservation & mutation policies", () => {
  it("normalizes record sources and verification states safely without inflating trust", () => {
    expect(normalizeRecordSource("patient_reported")).toBe("patient_reported");
    expect(normalizeRecordSource("imported_document")).toBe("imported_document");
    expect(normalizeRecordSource("hospital_record")).toBe("hospital_record");
    expect(normalizeRecordSource("clinician_verified")).toBe("clinician_reported");
    expect(normalizeRecordSource("something_unknown")).toBe("unknown");
    expect(normalizeRecordSource(null)).toBe("unknown");

    expect(normalizeVerificationStatus(undefined)).toBe("unverified");
    expect(normalizeVerificationStatus("verified")).toBe("verified");
    expect(normalizeVerificationStatus("requires_reconfirmation")).toBe(
      "requires_reconfirmation"
    );
  });

  it("blocks patient attempts to claim clinician/imported/hospital sources or self-verify", () => {
    const blockedSource = validatePatientProvenanceInput({
      source: "imported_document",
    });
    expect(blockedSource.ok).toBe(false);
    if (!blockedSource.ok) {
      expect(blockedSource.code).toBe("unauthorized");
    }

    const blockedVerify = validatePatientProvenanceInput({
      source: "patient_reported",
      verification_status: "verified",
    });
    expect(blockedVerify.ok).toBe(false);

    const blockedVerifierId = validatePatientProvenanceInput({
      verifiedBy: "clinician-uuid",
    });
    expect(blockedVerifierId.ok).toBe(false);

    const allowedPatient = validatePatientProvenanceInput({});
    expect(allowedPatient).toEqual({
      ok: true,
      source: "patient_reported",
      verificationStatus: "unverified",
    });
  });

  it("preserves imported, hospital, laboratory, and clinician provenance when editing records", () => {
    expect(
      resolvePreservedSourceOnUpdate(
        "imported_document",
        "patient_reported",
        "patient_reported"
      )
    ).toBe("imported_document");

    expect(
      resolvePreservedSourceOnUpdate(
        "hospital_record",
        undefined,
        "patient_reported"
      )
    ).toBe("hospital_record");

    expect(
      resolvePreservedSourceOnUpdate(
        "patient_reported",
        "unknown",
        "unknown"
      )
    ).toBe("unknown");
  });

  it("protects clinician-verified and entered-in-error records from patient overwrite or delete", () => {
    const verifiedEdit = evaluatePatientRecordMutationPolicy({
      existingSource: "hospital_record",
      existingVerificationStatus: "verified",
      operation: "edit",
    });
    expect(verifiedEdit.allowed).toBe(false);
    if (!verifiedEdit.allowed) {
      expect(verifiedEdit.code).toBe("unauthorized");
      expect(verifiedEdit.classification).toBe(
        "clinician_verified_or_reported_edit"
      );
    }

    const clinicianReportedDelete = evaluatePatientRecordMutationPolicy({
      existingSource: "clinician_reported",
      existingVerificationStatus: "unverified",
      operation: "delete",
    });
    expect(clinicianReportedDelete.allowed).toBe(false);

    const errorImmutable = evaluatePatientRecordMutationPolicy({
      existingSource: "patient_reported",
      existingVerificationStatus: "unverified",
      existingLifecycleStatus: "entered_in_error",
      operation: "edit",
    });
    expect(errorImmutable.allowed).toBe(false);
    if (!errorImmutable.allowed) {
      expect(errorImmutable.classification).toBe("entered_in_error_invalidation");
    }

    const importedUnverifiedEdit = evaluatePatientRecordMutationPolicy({
      existingSource: "imported_document",
      existingVerificationStatus: "unverified",
      operation: "edit",
    });
    expect(importedUnverifiedEdit).toEqual({
      allowed: true,
      classification: "imported_record_correction",
      preservedSource: "imported_document",
    });
  });
});

describe("Stage 18 clinician verification authorization & transition guards", () => {
  it("fails closed on patient accounts and browser-supplied clinician role/verifier claims", () => {
    const spoofed = assertClinicianVerificationAuthority({
      authenticatedUserId: "user-1",
      emailVerified: true,
      serverRole: "clinician",
      isVerifiedClinician: true,
      clientSuppliedRole: "clinician",
    });
    expect(spoofed.ok).toBe(false);
    if (!spoofed.ok) {
      expect(spoofed.code).toBe("unauthorized");
    }

    const patientSession = assertClinicianVerificationAuthority({
      authenticatedUserId: "patient-1",
      emailVerified: true,
      serverRole: "patient",
      isVerifiedClinician: false,
    });
    expect(patientSession.ok).toBe(false);
    if (!patientSession.ok) {
      expect(patientSession.code).toBe("unauthorized");
    }

    const unverifiedEmail = assertClinicianVerificationAuthority({
      authenticatedUserId: "clinician-1",
      emailVerified: false,
      serverRole: "clinician",
      isVerifiedClinician: true,
    });
    expect(unverifiedEmail.ok).toBe(false);
    if (!unverifiedEmail.ok) {
      expect(unverifiedEmail.code).toBe("authentication_failure");
    }

    const validClinician = assertClinicianVerificationAuthority({
      authenticatedUserId: "clinician-1",
      emailVerified: true,
      serverRole: "clinician",
      isVerifiedClinician: true,
    });
    expect(validClinician).toEqual({ ok: true, clinicianUserId: "clinician-1" });
  });

  it("enforces review notes for rejection/reconfirmation and valid status transitions", () => {
    const missingNote = validateClinicianVerificationTransition({
      currentStatus: "verified",
      nextStatus: "requires_reconfirmation",
      notes: "   ",
    });
    expect(missingNote.ok).toBe(false);

    const validRevocation = validateClinicianVerificationTransition({
      currentStatus: "verified",
      nextStatus: "requires_reconfirmation",
      notes: "Updated dosage reported by clinic discharge sheet.",
    });
    expect(validRevocation).toEqual({
      ok: true,
      nextStatus: "requires_reconfirmation",
      notes: "Updated dosage reported by clinic discharge sheet.",
    });

    const invalidRevertToUnverified = validateClinicianVerificationTransition({
      currentStatus: "verified",
      nextStatus: "unverified",
      notes: "Reverting",
    });
    expect(invalidRevertToUnverified.ok).toBe(false);
  });
});
