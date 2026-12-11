import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import {
  buildHealthPassportTimeline,
  calculateAgeYears,
  computeProfileCompleteness,
  getHealthPassportData,
  getHealthPassportDocumentTimelinePage,
  sortHealthPassportTimelineEntries,
} from "@/services/health-passport.service";
import { loadMoreHealthPassportTimelineCore } from "@/app/(portal)/portal/health-passport/timeline-actions";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import type {
  Database,
  EmergencyContactRow,
  FamilyMedicalHistoryRow,
  MedicalConditionRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";

const baseProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: null,
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 168,
  weight_kg: 64,
  measurements_recorded_at: "2026-10-05",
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
  onboarding_completed_at: "2026-12-01T10:00:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

const sampleConditions: MedicalConditionRow[] = [
  {
    id: "44444444-4444-4444-8444-444444444401",
    patient_id: PROFILE_ID,
    condition_name: "Seasonal Asthma",
    description: "Mild spring trigger",
    medical_code: null,
    category: "respiratory",
    diagnosis_date: "2018-04-10",
    status: "active",
    severity: "moderate",
    symptoms: null,
    diagnosing_clinician: null,
    healthcare_organization: null,
    treatment_notes: null,
    related_medications_summary: null,
    related_encounters_summary: null,
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-02T10:00:00Z",
    updated_at: "2026-12-05T14:00:00Z",
  },
  {
    id: "c-2",
    patient_id: PROFILE_ID,
    condition_name: "Hypertension",
    description: null,
    medical_code: null,
    category: "cardiovascular",
    diagnosis_date: null,
    status: "monitoring",
    severity: "unknown",
    symptoms: null,
    diagnosing_clinician: null,
    healthcare_organization: null,
    treatment_notes: null,
    related_medications_summary: null,
    related_encounters_summary: null,
    source: "clinician_reported",
    verification_status: "verified",
    verified_by: "clinician-uuid-1",
    verified_at: "2026-12-08T11:30:00Z",
    verification_notes: "Confirmed in clinic",
    created_at: "2026-12-08T11:30:00Z",
    updated_at: "2026-12-08T11:30:00Z",
  },
];

const sampleFamily: FamilyMedicalHistoryRow[] = [
  {
    id: "f-1",
    patient_id: PROFILE_ID,
    family_relationship: "Mother",
    medical_condition: "Type 2 Diabetes",
    status: "reported",
    notes: "Managed with diet",
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
  {
    id: "f-2",
    patient_id: PROFILE_ID,
    family_relationship: "Paternal Grandfather",
    medical_condition: "Unknown family history",
    status: "unknown",
    notes: null,
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-01T10:05:00Z",
    updated_at: "2026-12-01T10:05:00Z",
  },
];

const sampleContacts: EmergencyContactRow[] = [
  {
    id: "e-1",
    patient_id: PROFILE_ID,
    contact_name: "Aarav Patel",
    relationship: "Spouse",
    phone_number: "+1 555 014 8820",
    is_secondary: false,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
  {
    id: "e-2",
    patient_id: PROFILE_ID,
    contact_name: "Rohan Patel",
    relationship: "Brother",
    phone_number: "+1 555 019 4411",
    is_secondary: true,
    created_at: "2026-12-01T10:05:00Z",
    updated_at: "2026-12-01T10:05:00Z",
  },
];

const sampleDocuments: MedicalDocumentSummary[] = [
  {
    id: "33333333-3333-4333-8333-333333333301",
    patient_id: PROFILE_ID,
    related_condition_id: "44444444-4444-4444-8444-444444444401",
    related_allergy_id: null,
    related_medication_id: null,
    related_encounter_id: null,
    title: "Pulmonary Function Report",
    category: "laboratory_reports",
    original_filename: "pft-2026.pdf",
    mime_type: "application/pdf",
    file_size: 45000,
    document_date: "2026-11-20",
    issuing_organization: "Sterling Hospital",
    issuing_authority: "Pulmonology",
    description: null,
    source: "laboratory_report",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-09T09:00:00Z",
    updated_at: "2026-12-09T09:00:00Z",
  },
  {
    id: "d-2",
    patient_id: PROFILE_ID,
    related_condition_id: null,
    related_allergy_id: null,
    related_medication_id: null,
    related_encounter_id: null,
    title: "Booster Card",
    category: "vaccination_records",
    original_filename: "vaccine.png",
    mime_type: "image/png",
    file_size: 22000,
    document_date: null,
    issuing_organization: null,
    issuing_authority: null,
    description: null,
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-07T08:00:00Z",
    updated_at: "2026-12-07T08:00:00Z",
  },
];

describe("Health Passport pure helpers", () => {
  it("calculates dynamic age accurately across birthday boundaries and rejects invalid/future dates", () => {
    expect(
      calculateAgeYears("1995-04-12", new Date("2026-04-11T12:00:00Z"))
    ).toBe(30);
    expect(
      calculateAgeYears("1995-04-12", new Date("2026-04-12T12:00:00Z"))
    ).toBe(31);
    expect(
      calculateAgeYears("2000-02-29", new Date("2026-02-28T12:00:00Z"))
    ).toBe(25);
    expect(
      calculateAgeYears("2000-02-29", new Date("2026-03-01T12:00:00Z"))
    ).toBe(26);
    expect(
      calculateAgeYears("2099-01-01", new Date("2026-12-10T12:00:00Z"))
    ).toBeNull();
    expect(calculateAgeYears("invalid-date")).toBeNull();
    expect(calculateAgeYears(null)).toBeNull();
  });

  it("computes profile completeness solely from required onboarding fields", () => {
    const complete = computeProfileCompleteness(baseProfile, 1);
    expect(complete.completedRequiredCount).toBe(7);
    expect(complete.totalRequiredCount).toBe(7);
    expect(complete.percentage).toBe(100);
    expect(complete.missingItems).toEqual([]);

    const incomplete = computeProfileCompleteness(
      {
        ...baseProfile,
        blood_group: null,
        weight_kg: null,
        onboarding_completed: false,
        onboarding_status: "in_progress",
      },
      0
    );
    expect(incomplete.completedRequiredCount).toBe(4);
    expect(incomplete.missingItems.map((m) => m.key)).toEqual([
      "blood_group",
      "weight_kg",
      "emergency_contact",
    ]);
  });

  it("builds chronological timeline distinguishing event dates, exact record sources, and measurement wording without fabricating history", () => {
    const importedCondition: MedicalConditionRow = {
      id: "c-3",
      patient_id: PROFILE_ID,
      condition_name: "Hypothyroidism",
      description: "Extracted from lab summary",
      medical_code: null,
      category: "endocrine_metabolic",
      diagnosis_date: "2020-02-15",
      status: "monitoring",
      severity: "unknown",
      symptoms: null,
      diagnosing_clinician: null,
      healthcare_organization: null,
      treatment_notes: null,
      related_medications_summary: null,
      related_encounters_summary: null,
      source: "imported_document",
      verification_status: "unverified",
      verified_by: null,
      verified_at: null,
      verification_notes: null,
      created_at: "2026-12-06T10:00:00Z",
      updated_at: "2026-12-06T10:00:00Z",
    };

    const timeline = buildHealthPassportTimeline({
      profile: baseProfile,
      conditions: [...sampleConditions, importedCondition],
      documents: sampleDocuments,
    });

    // Chronological descending order:
    // 0: doc-upload d-1 (2026-12-09)
    // 1: condition-rec c-2 (2026-12-08, missing diagnosis date -> record_created_date)
    // 2: doc-upload d-2 (2026-12-07)
    // 3: doc-date d-1 (2026-11-20, document_issue_date)
    // 4: measurements (2026-10-05, measurement_date)
    // 5: condition-diag c-3 (2020-02-15, imported_document + unverified)
    // 6: condition-diag c-1 (2018-04-10, patient_reported + unverified)
    expect(timeline.map((e) => e.sortDate)).toEqual([
      "2026-12-09",
      "2026-12-08",
      "2026-12-07",
      "2026-11-20",
      "2026-10-05",
      "2020-02-15",
      "2018-04-10",
    ]);

    expect(timeline[0]?.dateKind).toBe("upload_date");
    expect(timeline[0]?.sourceLabel).toBe("Laboratory Report");
    expect(timeline[0]?.verificationStatus).toBe("unverified");
    expect(timeline[1]?.dateKind).toBe("record_created_date");
    expect(timeline[1]?.sourceLabel).toBe("Clinician Reported");
    expect(timeline[1]?.verificationStatus).toBe("verified");
    expect(timeline[3]?.dateKind).toBe("document_issue_date");

    // Correction 5: Measurement description matches profile update semantics
    expect(timeline[4]?.dateKind).toBe("measurement_date");
    expect(timeline[4]?.title).toBe("Height and weight profile update");
    expect(timeline[4]?.detail).toBe(
      "Height and weight information last updated on Oct 5, 2026."
    );

    // Correction 4: imported_document preserves exact source label independently of unverified status
    expect(timeline[5]?.sourceLabel).toBe("Imported Document");
    expect(timeline[5]?.recordSource).toBe("imported_document");
    expect(timeline[5]?.verificationStatus).toBe("unverified");

    expect(timeline[6]?.dateKind).toBe("clinical_event_date");
    expect(timeline[6]?.sourceLabel).toBe("Patient Reported");
    expect(timeline[6]?.verificationStatus).toBe("unverified");

    // Correction 2: No internal DB UUIDs or storage_path leaked on timeline entries
    const serialized = JSON.stringify(timeline);
    expect(serialized).not.toContain("33333333-3333-4333-8333-333333333301");
    expect(serialized).not.toContain("44444444-4444-4444-8444-444444444401");
    expect(serialized).not.toContain("storage_path");
    expect(serialized).not.toContain(PROFILE_ID);
  });
});

function buildPassportSupabaseMock(overrides?: {
  user?: { id: string; email: string; email_confirmed_at: string | null } | null;
  profile?: PatientProfileRow | null;
  conditions?: MedicalConditionRow[];
  family?: FamilyMedicalHistoryRow[];
  contacts?: EmergencyContactRow[];
  docs?: MedicalDocumentSummary[];
  docCategoryError?: { code: string; message: string } | null;
}) {
  const user =
    overrides && "user" in overrides
      ? overrides.user
      : {
          id: USER_ID,
          email: "maya@example.com",
          email_confirmed_at: "2026-12-01T08:00:00Z",
        };
  const profile =
    overrides && "profile" in overrides ? overrides.profile : baseProfile;
  const conditions = overrides?.conditions ?? sampleConditions;
  const family = overrides?.family ?? sampleFamily;
  const contacts = overrides?.contacts ?? sampleContacts;
  const docs = overrides?.docs ?? sampleDocuments;

  const from = vi.fn((table: string) => {
    if (table === "patient_profiles") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: profile,
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === "medical_conditions") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: conditions, error: null }),
          }),
        }),
      };
    }

    if (table === "patient_allergies") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      };
    }

    if (table === "patient_medications") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      };
    }

    if (table === "family_medical_history") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: family, error: null }),
          }),
        }),
      };
    }

    if (table === "emergency_contacts") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: contacts, error: null }),
            }),
          }),
        }),
      };
    }

    if (table === "medical_record_audit_logs") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        }),
      };
    }

    // medical_documents supports both listMedicalDocuments (.select(..., {count}).eq().order().range())
    // and category/updated_at aggregate (.select("category, updated_at").eq())
    return {
      select: vi.fn((cols: string) => {
        if (cols === "category, updated_at") {
          return {
            eq: vi.fn().mockResolvedValue({
              data: overrides?.docCategoryError
                ? null
                : docs.map((d) => ({
                    category: d.category,
                    updated_at: d.updated_at,
                  })),
              error: overrides?.docCategoryError ?? null,
            }),
          };
        }
        return {
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              range: vi.fn().mockResolvedValue({
                data: docs,
                count: docs.length,
                error: null,
              }),
            }),
          }),
        };
      }),
    };
  });

  return {
    supabase: {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user },
          error: null,
        }),
      },
      from,
    } as unknown as SupabaseClient<Database>,
    from,
  };
}

describe("getHealthPassportData service integration", () => {
  it("loads complete Health Passport data scoped to authenticated user without exposing storage paths", async () => {
    const { supabase } = buildPassportSupabaseMock();
    const res = await getHealthPassportData(supabase, {
      expectedUserId: USER_ID,
      referenceDate: new Date("2026-12-10T12:00:00Z"),
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.profile.full_legal_name).toBe("Maya Patel");
    expect(res.data.profile.preferred_name).toBeNull();
    expect(res.data.ageYears).toBe(31);
    expect(res.data.conditions).toHaveLength(2);
    expect(res.data.familyHistory).toHaveLength(2);
    expect(res.data.emergencyContacts).toHaveLength(2);
    expect(res.data.documentsSummary.totalCount).toBe(2);
    expect(res.data.documentsSummary.categoryCounts).toEqual([
      { category: "laboratory_reports", label: "Laboratory Reports", count: 1 },
      { category: "vaccination_records", label: "Vaccination Records", count: 1 },
    ]);
    expect(
      res.data.documentsSummary.recentDocuments.every(
        (d) => !("storage_path" in d)
      )
    ).toBe(true);
    expect(res.data.overview.lastUpdatedAt).toBe("2026-12-09T09:00:00Z");
  });

  it("handles empty document state cleanly", async () => {
    const { supabase } = buildPassportSupabaseMock({
      docs: [],
      conditions: [],
      family: [],
      contacts: [],
    });

    const res = await getHealthPassportData(supabase, {
      expectedUserId: USER_ID,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.documentsSummary.totalCount).toBe(0);
    expect(res.data.documentsSummary.categoryCounts).toEqual([]);
    expect(res.data.documentsSummary.recentDocuments).toEqual([]);
    expect(res.data.timeline).toHaveLength(1); // measurements_recorded_at only
  });

  it("rejects unauthenticated, unverified, and mismatched-user sessions", async () => {
    const { supabase: unauth } = buildPassportSupabaseMock({ user: null });
    const unauthRes = await getHealthPassportData(unauth);
    expect(unauthRes.ok).toBe(false);
    if (!unauthRes.ok) {
      expect(unauthRes.error.code).toBe("authentication_failure");
    }

    const { supabase: unverified } = buildPassportSupabaseMock({
      user: {
        id: USER_ID,
        email: "maya@example.com",
        email_confirmed_at: null,
      },
    });
    const unverifiedRes = await getHealthPassportData(unverified);
    expect(unverifiedRes.ok).toBe(false);
    if (!unverifiedRes.ok) {
      expect(unverifiedRes.error.code).toBe("authentication_failure");
    }

    const { supabase: otherSession } = buildPassportSupabaseMock();
    const mismatchRes = await getHealthPassportData(otherSession, {
      expectedUserId: "99999999-9999-4999-8999-999999999999",
    });
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.error.code).toBe("authentication_failure");
    }
  });

  it("handles missing patient profiles and database errors without leaking internals", async () => {
    const { supabase: noProfile } = buildPassportSupabaseMock({ profile: null });
    const missingRes = await getHealthPassportData(noProfile, {
      expectedUserId: USER_ID,
    });
    expect(missingRes.ok).toBe(false);
    if (!missingRes.ok) {
      expect(missingRes.error.code).toBe("patient_profile_not_found");
    }

    const { supabase: dbErr } = buildPassportSupabaseMock({
      docCategoryError: {
        code: "XX000",
        message: "raw postgres connection string leak",
      },
    });
    const errRes = await getHealthPassportData(dbErr, {
      expectedUserId: USER_ID,
    });
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.error.code).toBe("database_error");
      expect(errRes.error.message).not.toContain("connection string");
    }
  });

  it("protects /portal/health-passport and preserves existing portal route access rules", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal/health-passport",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Fhealth-passport",
    });

    expect(
      evaluateRouteAccess({
        pathname: "/portal/health-passport",
        isAuthenticated: true,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/verify-email",
    });

    for (const portalPath of [
      "/portal",
      "/portal/health-passport",
      "/portal/profile",
      "/portal/medical-history",
      "/portal/documents",
      "/portal/onboarding",
    ]) {
      expect(
        evaluateRouteAccess({
          pathname: portalPath,
          isAuthenticated: true,
          isEmailVerified: true,
        })
      ).toEqual({ action: "allow" });
    }
  });

  it("paginates older medical documents for the timeline using minimal safe fields and preserves descending sort order", async () => {
    const olderDocs = [
      {
        title: "Older Lab Work",
        category: "laboratory_reports" as const,
        original_filename: "old-lab.pdf",
        document_date: "2024-03-10",
        issuing_organization: "City Lab",
        created_at: "2026-01-15T10:00:00Z",
      },
    ];

    const rangeFn = vi.fn().mockResolvedValue({
      data: olderDocs,
      count: 65,
      error: null,
    });
    const orderFn = vi.fn().mockReturnValue({ range: rangeFn });
    const eqPatientFn = vi.fn().mockReturnValue({ order: orderFn });
    const docSelectFn = vi.fn().mockReturnValue({ eq: eqPatientFn });

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "maya@example.com",
              email_confirmed_at: "2026-12-01T08:00:00Z",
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
                maybeSingle: vi
                  .fn()
                  .mockResolvedValue({ data: baseProfile, error: null }),
              }),
            }),
          };
        }
        return { select: docSelectFn };
      }),
    } as unknown as SupabaseClient<Database>;

    const page2 = await loadMoreHealthPassportTimelineCore(supabase, 2, USER_ID);
    expect(page2.ok).toBe(true);
    expect(docSelectFn).toHaveBeenCalledWith(
      "title, category, original_filename, document_date, issuing_organization, source, verification_status, created_at",
      { count: "exact" }
    );
    expect(eqPatientFn).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    expect(rangeFn).toHaveBeenCalledWith(50, 99);

    if (page2.ok) {
      expect(page2.data.page).toBe(2);
      expect(page2.data.loadedThroughCount).toBe(51);
      expect(page2.data.totalDocumentCount).toBe(65);
      expect(page2.data.hasMore).toBe(true);
      expect(page2.data.nextPage).toBe(3);
      expect(page2.data.entries).toHaveLength(2);
      expect(
        page2.data.entries.every(
          (e) => !("storage_path" in e) && !JSON.stringify(e).includes(PROFILE_ID)
        )
      ).toBe(true);

      const page1Timeline = buildHealthPassportTimeline({
        profile: baseProfile,
        conditions: sampleConditions,
        documents: sampleDocuments,
        documentPage: 1,
      });
      const merged = sortHealthPassportTimelineEntries([
        ...page1Timeline,
        ...page2.data.entries,
      ]);
      // Dates remain strictly sorted descending after merge
      for (let i = 1; i < merged.length; i += 1) {
        const prev = merged[i - 1]!;
        const curr = merged[i]!;
        expect(prev.sortDate.localeCompare(curr.sortDate)).toBeGreaterThanOrEqual(
          0
        );
      }
    }

    const badPage = await getHealthPassportDocumentTimelinePage(supabase, {
      page: 0,
      expectedUserId: USER_ID,
    });
    expect(badPage.ok).toBe(false);
    if (!badPage.ok) {
      expect(badPage.error.code).toBe("invalid_request");
    }
  });

  it("integrates allergy declaration, allergy records, and audit-deduplicated timeline entries without inferring NKA from an empty table", () => {
    const timeline = buildHealthPassportTimeline({
      profile: {
        ...baseProfile,
        allergy_declaration_status: "not_recorded",
      },
      conditions: [sampleConditions[1]!], // undated condition
      allergies: [
        {
          id: "a-1",
          patient_id: PROFILE_ID,
          allergen_name: "Penicillin",
          allergen_category: "medication",
          reaction_type: "confirmed_allergy",
          symptoms: "Anaphylaxis",
          severity: "life_threatening",
          first_reaction_date: null,
          last_reaction_date: null,
          status: "active",
          known_trigger: "Amoxicillin",
          notes: null,
          source: "patient_reported",
          verification_status: "unverified",
          verified_by: null,
          verified_at: null,
          verification_notes: null,
          created_at: "2026-12-09T09:00:00Z",
          updated_at: "2026-12-09T09:00:00Z",
        },
      ],
      documents: [],
      auditHistory: [
        {
          entityType: "allergy",
          entityLabel: "Allergy",
          eventType: "created",
          eventLabel: "Created",
          actorRole: "patient",
          actorRoleLabel: "Patient",
          previousSourceLabel: null,
          newSourceLabel: "Patient Reported",
          previousVerificationLabel: null,
          newVerificationLabel: "Unverified",
          previousValues: null,
          newValues: {
            allergen_name: "Penicillin",
            severity: "life_threatening",
            status: "active",
          },
          changeSummary: "Allergy / reaction recorded: Penicillin",
          occurredAt: "2026-12-09T09:00:00Z",
        },
        {
          entityType: "allergy",
          entityLabel: "Allergy",
          eventType: "status_changed",
          eventLabel: "Status Changed",
          actorRole: "patient",
          actorRoleLabel: "Patient",
          previousSourceLabel: null,
          newSourceLabel: null,
          previousVerificationLabel: null,
          newVerificationLabel: null,
          previousValues: { allergy_declaration_status: "not_recorded" },
          newValues: { allergy_declaration_status: "known_allergies" },
          changeSummary:
            "Allergy declaration status changed from not_recorded to known_allergies",
          occurredAt: "2026-12-09T09:05:00Z",
        },
      ],
    });

    // Penicillin 'created' audit entry should NOT duplicate undated allergy row entry
    const allergyCreatedEntries = timeline.filter(
      (item) => item.kind === "allergy_recorded"
    );
    expect(allergyCreatedEntries).toHaveLength(1);
    expect(allergyCreatedEntries[0]?.allergySeverity).toBe("life_threatening");

    const declEntry = timeline.find(
      (item) => item.kind === "allergy_declaration_changed"
    );
    expect(declEntry).toBeDefined();
    expect(declEntry?.allergyDeclarationStatus).toBe("known_allergies");
  });

  it("includes started and status-changed medications in the Health Passport timeline without duplication", () => {
    const timeline = buildHealthPassportTimeline({
      profile: baseProfile,
      conditions: [],
      allergies: [],
      medications: [
        {
          id: "med-1",
          patient_id: PROFILE_ID,
          medication_name: "Metformin",
          generic_name: "Metformin HCl",
          brand_name: null,
          medication_category: "endocrine_metabolic",
          medication_type: "prescription",
          strength: "500",
          strength_unit: "mg",
          dosage_amount: "1",
          dosage_unit: "tablet",
          route: "oral",
          frequency: "Twice daily",
          instructions: null,
          administration_notes: null,
          start_date: "2026-11-10",
          end_date: null,
          adherence_notes: null,
          related_condition_id: null,
          related_document_id: null,
          indication: "Glycemic support",
          prescribing_clinician: null,
          prescribing_organization: null,
          status: "modified",
          discontinuation_reason: null,
          source: "patient_reported",
          verification_status: "unverified",
          verified_by: null,
          verified_at: null,
          verification_notes: null,
          created_at: "2026-12-09T09:00:00Z",
          updated_at: "2026-12-10T09:00:00Z",
        },
        {
          id: "med-2",
          patient_id: PROFILE_ID,
          medication_name: "Vitamin D3",
          generic_name: null,
          brand_name: null,
          medication_category: "vitamins_supplements",
          medication_type: "supplement",
          strength: "1000",
          strength_unit: "IU",
          dosage_amount: "1",
          dosage_unit: "capsule",
          route: "oral",
          frequency: "Once daily",
          instructions: null,
          administration_notes: null,
          start_date: null,
          end_date: null,
          adherence_notes: null,
          related_condition_id: null,
          related_document_id: null,
          indication: null,
          prescribing_clinician: null,
          prescribing_organization: null,
          status: "active",
          discontinuation_reason: null,
          source: "patient_reported",
          verification_status: "unverified",
          verified_by: null,
          verified_at: null,
          verification_notes: null,
          created_at: "2026-12-09T09:00:00Z",
          updated_at: "2026-12-09T09:00:00Z",
        },
      ],
      documents: [],
      auditHistory: [
        {
          entityType: "medication",
          entityLabel: "Medication",
          eventType: "created",
          eventLabel: "Created",
          actorRole: "patient",
          actorRoleLabel: "Patient",
          previousSourceLabel: null,
          newSourceLabel: "Patient Reported",
          previousVerificationLabel: null,
          newVerificationLabel: "Unverified",
          previousValues: null,
          newValues: { medication_name: "Vitamin D3", status: "active" },
          changeSummary: "Medication recorded: Vitamin D3",
          occurredAt: "2026-12-09T09:00:00Z",
        },
        {
          entityType: "medication",
          entityLabel: "Medication",
          eventType: "status_changed",
          eventLabel: "Status Changed",
          actorRole: "patient",
          actorRoleLabel: "Patient",
          previousSourceLabel: "Patient Reported",
          newSourceLabel: "Patient Reported",
          previousVerificationLabel: "Unverified",
          newVerificationLabel: "Unverified",
          previousValues: { medication_name: "Metformin", status: "active" },
          newValues: { medication_name: "Metformin", status: "modified" },
          changeSummary: "Metformin medication status changed from active to modified",
          occurredAt: "2026-12-10T09:00:00Z",
        },
      ],
    });

    const medStarted = timeline.find((item) => item.kind === "medication_started");
    expect(medStarted?.title).toBe("Medication Started: Metformin");
    expect(medStarted?.sortDate).toBe("2026-11-10");

    // Undated Vitamin D3 creation audit event should NOT duplicate undated row creation entry
    const medRecorded = timeline.filter((item) => item.kind === "medication_recorded");
    expect(medRecorded).toHaveLength(1);

    const medStatusChanged = timeline.find(
      (item) => item.kind === "medication_status_changed"
    );
    expect(medStatusChanged?.medicationStatus).toBe("modified");
  });
});
