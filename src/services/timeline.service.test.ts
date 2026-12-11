import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import {
  deduplicateTimelineEvents,
  filterUnifiedTimelineEvents,
  getPatientTimelineData,
  normalizePatientTimelineEvents,
  sortUnifiedTimelineEvents,
  type TimelineAuditRecord,
} from "@/services/timeline.service";
import type {
  Database,
  MedicalConditionRow,
  MedicalEncounterMedicationRow,
  MedicalEncounterRow,
  PatientAllergyRow,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
  PatientMedicationRow,
  PatientProfileRow,
} from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "99999999-9999-4999-8999-999999999999";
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
  onboarding_completed_at: "2026-12-01T10:00:00Z",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

const sampleEncounters: MedicalEncounterRow[] = [
  {
    id: "enc-active-1",
    patient_id: PROFILE_ID,
    title: "Cardiology Follow-Up",
    encounter_type: "clinic_consultation",
    encounter_date: "2026-12-09",
    encounter_end_date: null,
    admission_date: null,
    discharge_date: null,
    status: "completed",
    facility_name: "Apollo Clinic",
    department: "Cardiology",
    clinician_name: "Dr. Mehta",
    clinician_specialty: "Cardiologist",
    reason_for_visit: "Blood pressure follow-up",
    chief_complaint: null,
    symptoms: null,
    clinical_summary: "Controlled hypertension",
    treatment_summary: "Continue current dosage",
    outcome_notes: "Stable",
    follow_up_date: "2027-03-09",
    follow_up_instructions: "Home BP log",
    patient_notes: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-09T11:00:00Z",
    updated_at: "2026-12-09T11:30:00Z",
  },
  {
    id: "enc-archived-2",
    patient_id: PROFILE_ID,
    title: "Archived Routine Checkup",
    encounter_type: "doctor_visit",
    encounter_date: "2025-05-15",
    encounter_end_date: null,
    admission_date: null,
    discharge_date: null,
    status: "archived",
    facility_name: "City Care",
    department: null,
    clinician_name: null,
    clinician_specialty: null,
    reason_for_visit: null,
    chief_complaint: null,
    symptoms: null,
    clinical_summary: null,
    treatment_summary: null,
    outcome_notes: null,
    follow_up_date: null,
    follow_up_instructions: null,
    patient_notes: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2025-05-15T08:00:00Z",
    updated_at: "2025-05-16T08:00:00Z",
  },
];

const sampleMedications: PatientMedicationRow[] = [
  {
    id: "med-1",
    patient_id: PROFILE_ID,
    medication_name: "Lisinopril",
    generic_name: "Lisinopril",
    brand_name: "Prinivil",
    medication_category: "cardiovascular",
    medication_type: "prescription",
    strength: "10",
    strength_unit: "mg",
    dosage_amount: "1 tablet",
    dosage_unit: null,
    route: "oral",
    frequency: "Once daily",
    instructions: "Take in morning",
    administration_notes: null,
    start_date: "2026-11-15",
    end_date: null,
    adherence_notes: null,
    related_condition_id: "cond-1",
    related_document_id: "doc-1",
    indication: "Hypertension",
    prescribing_clinician: "Dr. Mehta",
    prescribing_organization: "Apollo Clinic",
    status: "active",
    discontinuation_reason: null,
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-11-15T09:00:00Z",
    updated_at: "2026-11-15T09:00:00Z",
  },
];

const sampleEncounterMedEvents: MedicalEncounterMedicationRow[] = [
  {
    id: "em-1",
    patient_id: PROFILE_ID,
    encounter_id: "enc-active-1",
    medication_id: "med-1",
    change_type: "reviewed",
    dosage_snapshot: "10 mg",
    frequency_snapshot: "Once daily",
    route_snapshot: "oral",
    status_snapshot: "active",
    change_notes: "Initial review entry",
    event_at: "2026-12-09T11:15:00Z",
    event_sequence: 1,
    supersedes_event_id: null,
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-09T11:15:00Z",
    updated_at: "2026-12-09T11:15:00Z",
  },
  {
    id: "em-2",
    patient_id: PROFILE_ID,
    encounter_id: "enc-active-1",
    medication_id: "med-1",
    change_type: "dosage_changed",
    dosage_snapshot: "20 mg",
    frequency_snapshot: "Once daily",
    route_snapshot: "oral",
    status_snapshot: "active",
    change_notes: "Adjusted during cardiology review",
    event_at: "2026-12-09T11:15:00Z", // Identical timestamp to test sequence tie-breaking!
    event_sequence: 2,
    supersedes_event_id: "em-1",
    source: "patient_reported",
    source_details: null,
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-09T11:16:00Z",
    updated_at: "2026-12-09T11:16:00Z",
  },
];

const sampleConditions: MedicalConditionRow[] = [
  {
    id: "cond-1",
    patient_id: PROFILE_ID,
    condition_name: "Hypertension",
    description: "Primary hypertension",
    medical_code: "I10",
    category: "cardiovascular",
    diagnosis_date: "2026-10-01",
    status: "active",
    severity: "mild",
    symptoms: null,
    diagnosing_clinician: "Dr. Mehta",
    healthcare_organization: "Apollo Clinic",
    treatment_notes: null,
    related_medications_summary: null,
    related_encounters_summary: null,
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-10-02T10:00:00Z",
    updated_at: "2026-10-02T10:00:00Z",
  },
  {
    id: "cond-undated-audit",
    patient_id: PROFILE_ID,
    condition_name: "Migraine",
    description: "Occasional aura",
    medical_code: null,
    category: "neurological",
    diagnosis_date: null,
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
    created_at: "2026-12-05T14:00:00Z",
    updated_at: "2026-12-05T14:00:00Z",
  },
];

const sampleAllergies: PatientAllergyRow[] = [
  {
    id: "allergy-1",
    patient_id: PROFILE_ID,
    allergen_name: "Penicillin",
    allergen_category: "medication",
    reaction_type: "confirmed_allergy",
    symptoms: "Hives and rash",
    severity: "severe",
    first_reaction_date: "2022-07-18",
    last_reaction_date: null,
    status: "active",
    known_trigger: "Amoxicillin oral dose",
    notes: "Carry medical alert",
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-02T09:00:00Z",
    updated_at: "2026-12-02T09:00:00Z",
  },
];

const sampleDocuments: MedicalDocumentSummary[] = [
  {
    id: "doc-1",
    patient_id: PROFILE_ID,
    related_condition_id: "cond-1",
    related_allergy_id: null,
    related_medication_id: "med-1",
    related_encounter_id: "enc-active-1",
    title: "Lipid & Metabolic Lab Panel",
    category: "laboratory_reports",
    original_filename: "lipid-panel-dec2026.pdf",
    mime_type: "application/pdf",
    file_size: 124000,
    document_date: "2026-12-08",
    issuing_organization: "Apollo Diagnostics",
    issuing_authority: null,
    description: "Fasting lipid panel",
    source: "patient_reported",
    verification_status: "unverified",
    verified_by: null,
    verified_at: null,
    verification_notes: null,
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
  },
];

const sampleAudits: TimelineAuditRecord[] = [
  {
    entity_id: "cond-undated-audit",
    entity_type: "medical_condition",
    event_type: "created",
    actor_role: "patient",
    previous_source: null,
    new_source: "patient_reported",
    previous_verification_status: null,
    new_verification_status: "unverified",
    previous_values: null,
    new_values: { condition_name: "Migraine", status: "active" },
    change_summary: "Medical condition recorded: Migraine",
    occurred_at: "2026-12-05T14:00:00Z",
  },
  {
    entity_id: "cond-1",
    entity_type: "medical_condition",
    event_type: "status_changed",
    actor_role: "patient",
    previous_source: "patient_reported",
    new_source: "patient_reported",
    previous_verification_status: "unverified",
    new_verification_status: "unverified",
    previous_values: { status: "under_investigation" },
    new_values: { condition_name: "Hypertension", status: "active" },
    change_summary: "Condition status changed",
    occurred_at: "2026-12-06T09:00:00Z",
  },
];

describe("Unified Medical Timeline Service", () => {
  it("normalizes events across implemented modules, prevents duplicates, and preserves original record links", () => {
    const events = normalizePatientTimelineEvents({
      profile: baseProfile,
      encounters: sampleEncounters,
      encounterMedicationEvents: sampleEncounterMedEvents,
      conditions: sampleConditions,
      allergies: sampleAllergies,
      medications: sampleMedications,
      documents: sampleDocuments,
      auditLogs: sampleAudits,
    });

    // Migraine has an audit creation event so fallback condition_recorded must NOT duplicate it.
    const migraineEvents = events.filter((e) => e.title.includes("Migraine"));
    expect(migraineEvents).toHaveLength(1);
    expect(migraineEvents[0]?.navigationHref).toBe(
      "/portal/medical-history?conditionId=cond-undated-audit"
    );

    // Document separates upload date and document issue date cleanly
    const docUpload = events.find((e) => e.id === "doc-upload-doc-1");
    const docDate = events.find((e) => e.id === "doc-date-doc-1-2026-12-08");
    expect(docUpload?.dateKind).toBe("upload_date");
    expect(docUpload?.navigationHref).toBe("/portal/documents?documentId=doc-1");
    expect(docDate?.dateKind).toBe("document_issue_date");

    // Allergy includes severity + reaction without inventing data
    const allergyEvt = events.find(
      (e) => e.sourceRecordId === "allergy-1" && e.category === "allergies"
    );
    expect(allergyEvt?.secondaryBadge?.label).toBe("Severe");
    expect(allergyEvt?.summary).toContain("Hives and rash");
    expect(allergyEvt?.navigationHref).toBe(
      "/portal/allergies?allergyId=allergy-1"
    );

    // Measurements integrate profile body measurements
    const measEvt = events.find((e) => e.category === "measurements");
    expect(measEvt?.summary).toContain("Height: 168 cm");
    expect(measEvt?.summary).toContain("Weight: 64 kg");
    expect(measEvt?.navigationHref).toBe("/portal/profile");

    // Visit medication events preserve sequence order and explicit schedule isolation note
    const seq2Idx = events.findIndex((e) => e.id === "enc-med-evt-em-2");
    const seq1Idx = events.findIndex((e) => e.id === "enc-med-evt-em-1");
    expect(seq2Idx).toBeGreaterThanOrEqual(0);
    expect(seq1Idx).toBeGreaterThan(seq2Idx); // Seq #2 sorts before Seq #1 on identical timestamp!
    expect(events[seq2Idx]?.summary).toContain("Does not alter active schedule");
    expect(events[seq1Idx]?.secondaryBadge?.label).toBe("Superseded");

    // Chronological descending order places 2026-12-10 upload before 2022-07-18 allergy reaction
    const firstDated = events.find((e) => e.id === "doc-upload-doc-1");
    const oldestDated = events.find(
      (e) => e.id === "allergy-first-reaction-allergy-1-2022-07-18"
    );
    expect(events.indexOf(firstDated!)).toBeLessThan(events.indexOf(oldestDated!));
  });

  it("places undated events consistently at the end without inventing dates and removes duplicate IDs", () => {
    const dated = normalizePatientTimelineEvents({
      profile: { ...baseProfile, measurements_recorded_at: null },
      encounters: [sampleEncounters[0]!],
    });
    const undated = {
      ...dated[0]!,
      id: "undated-1",
      title: "Undated Record",
      occurredDate: null,
      occurredAt: null,
    };
    const duplicate = { ...dated[0]! };

    const sorted = sortUnifiedTimelineEvents(
      deduplicateTimelineEvents([undated, dated[0]!, duplicate])
    );

    expect(sorted).toHaveLength(2);
    expect(sorted[0]?.id).toBe(dated[0]!.id);
    expect(sorted[1]?.id).toBe("undated-1");
  });

  it("filters accurately by category, date presets, search query, and archived visibility", () => {
    const events = normalizePatientTimelineEvents({
      profile: baseProfile,
      encounters: sampleEncounters,
      encounterMedicationEvents: sampleEncounterMedEvents,
      conditions: sampleConditions,
      allergies: sampleAllergies,
      medications: sampleMedications,
      documents: sampleDocuments,
      auditLogs: sampleAudits,
    });
    const refDate = new Date("2026-12-11T12:00:00Z");

    // By default archived encounters are excluded
    const defaultFiltered = filterUnifiedTimelineEvents(
      events,
      { includeArchived: false },
      refDate
    );
    expect(defaultFiltered.archivedOrErrorCount).toBe(1);
    expect(
      defaultFiltered.matchingEvents.some((e) => e.id === "encounter-visit-enc-archived-2")
    ).toBe(false);

    // Enabling includeArchived reveals archived encounter
    const withArchived = filterUnifiedTimelineEvents(
      events,
      { includeArchived: true, category: "encounters" },
      refDate
    );
    expect(
      withArchived.matchingEvents.some((e) => e.id === "encounter-visit-enc-archived-2")
    ).toBe(true);

    // Search across medical codes / orgs / generic names
    const searchCode = filterUnifiedTimelineEvents(
      events,
      { query: "I10" },
      refDate
    );
    expect(searchCode.matchingEvents.length).toBeGreaterThanOrEqual(1);
    expect(searchCode.matchingEvents[0]?.sourceRecordId).toBe("cond-1");

    // Date filter excludes 2022 allergy reaction under last_30_days
    const last30 = filterUnifiedTimelineEvents(
      events,
      { datePreset: "last_30_days" },
      refDate
    );
    expect(
      last30.matchingEvents.some((e) => e.sourceRecordId === "allergy-1")
    ).toBe(false);
    expect(
      last30.matchingEvents.some((e) => e.id === "doc-upload-doc-1")
    ).toBe(true);

    // Custom date range bounds check
    const custom = filterUnifiedTimelineEvents(
      events,
      {
        datePreset: "custom",
        startDate: "2026-12-08",
        endDate: "2026-12-09",
      },
      refDate
    );
    expect(
      custom.matchingEvents.every(
        (e) =>
          e.occurredDate !== null &&
          e.occurredDate >= "2026-12-08" &&
          e.occurredDate <= "2026-12-09"
      )
    ).toBe(true);
  });

  it("rejects unauthenticated or mismatched sessions and scopes database queries strictly to verified patient_id", async () => {
    const unauthSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    } as unknown as SupabaseClient<Database>;

    const unauthRes = await getPatientTimelineData(unauthSupabase);
    expect(unauthRes.ok).toBe(false);
    if (!unauthRes.ok) {
      expect(unauthRes.error.code).toBe("authentication_failure");
    }

    const eqSpy = vi.fn();
    const buildChain = (rows: unknown[]) => {
      const resolved = Promise.resolve({ data: rows, error: null });
      const node: Record<string, unknown> = {
        then: resolved.then.bind(resolved),
      };
      node.eq = vi.fn((col: string, val: string) => {
        eqSpy(col, val);
        return node;
      });
      node.order = vi.fn().mockReturnValue(node);
      node.limit = vi.fn().mockReturnValue(node);
      return node;
    };

    const selectedColsByTable: Record<string, string> = {};
    const authedSupabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "maya@example.com",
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
                  data: { ...baseProfile, measurements_recorded_at: null, height_cm: null, weight_kg: null },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn((cols: string) => {
            selectedColsByTable[table] = cols;
            return buildChain([]);
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    // Mismatched expectedUserId must be rejected
    const mismatchRes = await getPatientTimelineData(
      authedSupabase,
      {},
      { expectedUserId: OTHER_USER_ID }
    );
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.error.code).toBe("authentication_failure");
    }

    // Valid verified patient returns clean empty timeline & never selects storage_path
    const emptyRes = await getPatientTimelineData(
      authedSupabase,
      { page: 1, pageSize: 25 },
      { expectedUserId: USER_ID }
    );
    expect(emptyRes.ok).toBe(true);
    if (emptyRes.ok) {
      expect(emptyRes.data.events).toEqual([]);
      expect(emptyRes.data.totalRecordedCount).toBe(0);
      expect(emptyRes.data.moduleCoverage.longitudinalMeasurements).toBe(true);
      expect(emptyRes.data.moduleCoverage.structuredLaboratory).toBe(true);
      expect(selectedColsByTable["medical_documents"]).not.toContain("storage_path");
      expect(eqSpy).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    }
  });

  it("normalizes longitudinal Stage 17 measurements & laboratory results with provenance and deep-links", () => {
    const sampleMeas: PatientMeasurementRow = {
      id: "meas-timeline-1",
      patient_id: PROFILE_ID,
      measurement_category: "vital_signs",
      measurement_type: "blood_pressure",
      measurement_label: null,
      numeric_value: 120,
      secondary_value: 80,
      unit: "mmHg",
      measured_at: "2026-12-10T08:30:00Z",
      reference_range_text: "< 120/80 mmHg",
      reference_range_low: 90,
      reference_range_high: 120,
      is_calculated: false,
      notes: "Resting seated",
      related_encounter_id: "enc-active-1",
      related_document_id: null,
      source: "patient_reported",
      source_details: null,
      verification_status: "unverified",
      verified_by: null,
      verified_at: null,
      verification_notes: null,
      created_at: "2026-12-10T08:35:00Z",
      updated_at: "2026-12-10T08:35:00Z",
    };

    const sampleLab: PatientLaboratoryResultRow = {
      id: "lab-timeline-1",
      patient_id: PROFILE_ID,
      test_name: "Fasting Blood Glucose",
      test_category: "metabolic_endocrine",
      result_type: "numeric",
      numeric_value: 94,
      result_text: null,
      qualitative_value: null,
      unit: "mg/dL",
      reference_range_text: "70 - 99 mg/dL",
      reference_range_low: 70,
      reference_range_high: 99,
      abnormal_flag: "normal",
      specimen_type: "Plasma",
      performing_laboratory: "Metro Lab",
      ordering_clinician: "Dr. Mehta",
      test_date: "2026-12-09",
      result_date: "2026-12-09",
      clinical_notes: null,
      related_encounter_id: "enc-active-1",
      related_document_id: null,
      source: "patient_reported",
      source_details: null,
      verification_status: "unverified",
      verified_by: null,
      verified_at: null,
      verification_notes: null,
      created_at: "2026-12-09T14:00:00Z",
      updated_at: "2026-12-09T14:00:00Z",
    };

    const events = normalizePatientTimelineEvents({
      profile: {
        ...baseProfile,
        measurements_recorded_at: null,
        height_cm: null,
        weight_kg: null,
      },
      encounters: [sampleEncounters[0]!],
      measurements: [sampleMeas],
      laboratoryResults: [sampleLab],
    });

    const measEvt = events.find((e) => e.sourceModule === "patient_measurements");
    const labEvt = events.find(
      (e) => e.sourceModule === "patient_laboratory_results"
    );

    expect(measEvt?.category).toBe("measurements");
    expect(measEvt?.navigationHref).toBe(
      "/portal/measurements?measurementId=meas-timeline-1"
    );
    expect(measEvt?.relatedEncounterId).toBe("enc-active-1");

    expect(labEvt?.category).toBe("laboratory");
    expect(labEvt?.navigationHref).toBe(
      "/portal/laboratory?labResultId=lab-timeline-1"
    );
    expect(labEvt?.statusBadge?.label).toBe("Normal");
  });

  it("enforces route-guard protection for /portal/timeline", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal/timeline",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Ftimeline",
    });

    expect(
      evaluateRouteAccess({
        pathname: "/portal/timeline",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "allow" });
  });

  it("normalizes Stage 20 document version upload audit events without duplicating metadata edits", () => {
    const events = normalizePatientTimelineEvents({
      profile: {
        ...baseProfile,
        measurements_recorded_at: null,
        height_cm: null,
        weight_kg: null,
      },
      documents: sampleDocuments,
      auditLogs: [
        {
          entity_id: "doc-1",
          entity_type: "medical_document",
          event_type: "updated",
          actor_role: "patient",
          previous_source: "patient_reported",
          new_source: "patient_reported",
          previous_verification_status: "unverified",
          new_verification_status: "unverified",
          previous_values: null,
          new_values: {
            version_number: 2,
            original_filename: "cbc-signed-v2.pdf",
          },
          change_summary: "Uploaded version 2 for document: CBC Report",
          occurred_at: "2026-12-11T10:15:00Z",
        },
        {
          // Regular metadata update without version_number must not emit version milestone
          entity_id: "doc-1",
          entity_type: "medical_document",
          event_type: "updated",
          actor_role: "patient",
          previous_source: "patient_reported",
          new_source: "patient_reported",
          previous_verification_status: "unverified",
          new_verification_status: "unverified",
          previous_values: { title: "Old Title" },
          new_values: { title: "CBC Report" },
          change_summary: "Updated title",
          occurred_at: "2026-12-11T10:10:00Z",
        },
      ],
    });

    const versionEvents = events.filter(
      (e) => e.eventType === "document_version_uploaded"
    );
    expect(versionEvents).toHaveLength(1);
    expect(versionEvents[0]?.title).toContain("Version v2");
    expect(versionEvents[0]?.navigationHref).toBe("/portal/documents?documentId=doc-1");
    expect(versionEvents[0]?.statusBadge?.label).toBe("v2");
  });
});
