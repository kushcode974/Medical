import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import { updateConditionEntry } from "@/services/medical-history.service";
import { updateMedicationEntry } from "@/services/medications.service";
import {
  buildRecordTrustInspection,
  getPatientVerificationTrustSummary,
  performClinicianVerificationMutation,
} from "@/services/verification-trust.service";
import type { Database, PatientProfileRow } from "@/types/database";

const PATIENT_USER_ID = "11111111-1111-4111-8111-111111111111";
const CLINICIAN_USER_ID = "22222222-2222-4222-8222-222222222222";
const PROFILE_ID = "33333333-3333-4333-8333-333333333333";
const RECORD_ID = "44444444-4444-4444-8444-444444444444";

const sampleProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: PATIENT_USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: null,
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 165,
  weight_kg: 62,
  measurements_recorded_at: "2026-12-01",
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "known_allergies",
  allergy_declaration_updated_at: "2026-12-02T09:00:00Z",
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-01T09:00:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T09:00:00Z",
};

describe("Stage 18 verification-trust.service", () => {
  it("builds normalized trust inspections with supporting doc and verification/correction audit split", () => {
    const inspection = buildRecordTrustInspection({
      source: "imported_document",
      verificationStatus: "verified",
      verifiedAt: "2026-12-10T10:00:00Z",
      verificationNotes: "Matched against discharge summary",
      supportingDocument: {
        id: "doc-1",
        title: "Cardiology Discharge Summary",
        category: "discharge_summaries",
        document_date: "2026-12-05",
        mime_type: "application/pdf",
        file_size: 45120,
        source: "hospital_record",
        verification_status: "verified",
        created_at: "2026-12-06T09:00:00Z",
      },
      auditItems: [
        {
          entityType: "medical_encounter",
          entityLabel: "Medical Encounter",
          eventType: "verification_changed",
          eventLabel: "Verification Changed",
          actorRole: "clinician",
          actorRoleLabel: "Clinician",
          previousSourceLabel: "Imported Document",
          newSourceLabel: "Imported Document",
          previousVerificationLabel: "Pending Review",
          newVerificationLabel: "Verified",
          previousValues: null,
          newValues: null,
          changeSummary: "Clinician verified discharge encounter",
          occurredAt: "2026-12-10T10:00:00Z",
        },
        {
          entityType: "medical_encounter",
          entityLabel: "Medical Encounter",
          eventType: "updated",
          eventLabel: "Updated",
          actorRole: "patient",
          actorRoleLabel: "Patient",
          previousSourceLabel: "Patient Reported",
          newSourceLabel: "Imported Document",
          previousVerificationLabel: "Unverified",
          newVerificationLabel: "Unverified",
          previousValues: { facility_name: "City Clinic" },
          newValues: { facility_name: "Apollo Heart Center" },
          changeSummary: "Updated facility name prior to verification",
          occurredAt: "2026-12-08T09:00:00Z",
        },
      ],
    });

    expect(inspection.sourceLabel).toBe("Imported Document");
    expect(inspection.originGroup).toBe("imported");
    expect(inspection.verifierDisplayContext).toBe(
      "Authorized Clinician (Verified Review)"
    );
    expect(inspection.supportingDocument?.href).toBe(
      "/portal/documents?documentId=doc-1"
    );
    expect(inspection.verificationEvents).toHaveLength(1);
    expect(inspection.correctionEvents).toHaveLength(1);
    expect(inspection.patientMutationPolicy.allowed).toBe(false);
  });

  it("blocks patients from self-verifying and rejects browser-supplied roles on clinician verification", async () => {
    const neverMutate = {
      from: vi.fn(() => {
        throw new Error("Should not query DB when unauthorized");
      }),
    } as unknown as SupabaseClient<Database>;

    const patientBlocked = await performClinicianVerificationMutation(
      neverMutate,
      {
        authenticatedUserId: PATIENT_USER_ID,
        emailVerified: true,
        serverRole: "patient",
        isVerifiedClinician: false,
      },
      {
        entityType: "medical_condition",
        entityId: RECORD_ID,
        patientProfileId: PROFILE_ID,
        nextStatus: "verified",
      }
    );
    expect(patientBlocked.ok).toBe(false);
    if (!patientBlocked.ok) {
      expect(patientBlocked.error.code).toBe("unauthorized");
    }

    const spoofBlocked = await performClinicianVerificationMutation(
      neverMutate,
      {
        authenticatedUserId: PATIENT_USER_ID,
        emailVerified: true,
        serverRole: "clinician",
        isVerifiedClinician: true,
      },
      {
        entityType: "medical_condition",
        entityId: RECORD_ID,
        patientProfileId: PROFILE_ID,
        nextStatus: "verified",
        actorRole: "clinician",
      }
    );
    expect(spoofBlocked.ok).toBe(false);
    if (!spoofBlocked.ok) {
      expect(spoofBlocked.error.code).toBe("unauthorized");
    }
  });

  it("blocks clinician self-verification of own record and permits authorized cross-patient verification", async () => {
    const updateEq = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const buildClient = (ownerUserId: string, currentStatus = "unverified") =>
      ({
        from: vi.fn((table: string) => {
          if (table === "medical_conditions") {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    maybeSingle: vi.fn().mockResolvedValue({
                      data: {
                        id: RECORD_ID,
                        patient_id: PROFILE_ID,
                        verification_status: currentStatus,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
              update: vi.fn().mockReturnValue({ eq: updateEq }),
            };
          }
          if (table === "patient_profiles") {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { user_id: ownerUserId },
                    error: null,
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        }),
      }) as unknown as SupabaseClient<Database>;

    const selfVerify = await performClinicianVerificationMutation(
      buildClient(CLINICIAN_USER_ID),
      {
        authenticatedUserId: CLINICIAN_USER_ID,
        emailVerified: true,
        serverRole: "clinician",
        isVerifiedClinician: true,
      },
      {
        entityType: "medical_condition",
        entityId: RECORD_ID,
        patientProfileId: PROFILE_ID,
        nextStatus: "verified",
      }
    );
    expect(selfVerify.ok).toBe(false);
    if (!selfVerify.ok) {
      expect(selfVerify.error.code).toBe("unauthorized");
    }

    const authorizedVerify = await performClinicianVerificationMutation(
      buildClient(PATIENT_USER_ID),
      {
        authenticatedUserId: CLINICIAN_USER_ID,
        emailVerified: true,
        serverRole: "clinician",
        isVerifiedClinician: true,
      },
      {
        entityType: "medical_condition",
        entityId: RECORD_ID,
        patientProfileId: PROFILE_ID,
        nextStatus: "verified",
        verificationNotes: "Confirmed via specialist clinic letter.",
      }
    );
    expect(authorizedVerify.ok).toBe(true);
    if (authorizedVerify.ok) {
      expect(authorizedVerify.data.verifiedBy).toBe(CLINICIAN_USER_ID);
      expect(authorizedVerify.data.newStatus).toBe("verified");
    }
  });

  it("blocks patient edits on verified conditions and preserves imported_document source across edits", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: RECORD_ID, source: "imported_document" },
              error: null,
            }),
          }),
        }),
      }),
    });

    const verifiedClient = {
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
                    id: RECORD_ID,
                    patient_id: PROFILE_ID,
                    source: "hospital_record",
                    verification_status: "verified",
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: updateSpy,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const blockedEdit = await updateConditionEntry(
      verifiedClient,
      PATIENT_USER_ID,
      RECORD_ID,
      {
        conditionName: "Asthma",
        status: "resolved",
        source: "patient_reported",
      }
    );
    expect(blockedEdit.ok).toBe(false);
    if (!blockedEdit.ok) {
      expect(blockedEdit.error.code).toBe("unauthorized");
    }
    expect(updateSpy).not.toHaveBeenCalled();

    const importedMedClient = {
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
                    id: RECORD_ID,
                    status: "active",
                    source: "imported_document",
                    verification_status: "unverified",
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: updateSpy,
        };
      }),
    } as unknown as SupabaseClient<Database>;

    await updateMedicationEntry(importedMedClient, PATIENT_USER_ID, RECORD_ID, {
      medicationName: "Atorvastatin",
      genericName: null,
      brandName: null,
      medicationCategory: "cardiovascular",
      medicationType: "prescription",
      strength: "20",
      strengthUnit: "mg",
      dosageAmount: "1",
      dosageUnit: "tablet",
      route: "oral",
      frequency: "Nightly",
      instructions: null,
      administrationNotes: null,
      startDate: null,
      endDate: null,
      adherenceNotes: "Corrected timing",
      relatedConditionId: null,
      relatedDocumentId: null,
      indication: null,
      prescribingClinician: null,
      prescribingOrganization: null,
      status: "active",
      discontinuationReason: null,
      source: "patient_reported",
    });

    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "imported_document",
      })
    );
  });

  it("aggregates cross-module trust metrics and enforces route protection for /portal/verification", async () => {
    const buildChain = (rows: unknown[]) => {
      const node: Record<string, unknown> = {
        then: (resolve: (val: unknown) => void) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      node.eq = vi.fn().mockReturnValue(node);
      node.order = vi.fn().mockReturnValue(node);
      node.limit = vi.fn().mockReturnValue(node);
      return node;
    };

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: PATIENT_USER_ID,
              email_confirmed_at: "2026-12-01T09:00:00Z",
            },
          },
          error: null,
        }),
      },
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
        if (table === "medical_conditions") {
          return {
            select: vi.fn().mockReturnValue(
              buildChain([
                {
                  id: "c1",
                  condition_name: "Hypertension",
                  source: "hospital_record",
                  verification_status: "verified",
                  diagnosis_date: "2025-05-01",
                  created_at: "2026-12-01T09:00:00Z",
                },
                {
                  id: "c2",
                  condition_name: "Seasonal Allergy",
                  source: "patient_reported",
                  verification_status: "unverified",
                  diagnosis_date: "2026-03-10",
                  created_at: "2026-12-02T09:00:00Z",
                },
              ])
            ),
          };
        }
        if (
          table === "patient_measurements" ||
          table === "patient_laboratory_results"
        ) {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({
                data: null,
                error: { code: "42P01", message: "relation does not exist" },
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue(buildChain([])),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const summary = await getPatientVerificationTrustSummary(
      supabase,
      PATIENT_USER_ID
    );
    expect(summary.ok).toBe(true);
    if (summary.ok) {
      expect(summary.data.clinicianVerificationAvailable).toBe(false);
      expect(summary.data.verifiedCount).toBe(1);
      expect(summary.data.sourceCounts.hospital_record).toBe(1);
      // 1 unverified condition + 1 unverified profile baseline measurements row
      expect(summary.data.needsVerificationCount).toBe(2);
    }

    expect(
      evaluateRouteAccess({
        pathname: "/portal/verification",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Fverification",
    });
  });
});
