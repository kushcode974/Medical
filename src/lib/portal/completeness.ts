import type {
  AllergyDeclarationStatus,
  PatientProfileRow,
} from "@/types/database";

export type CompletenessDomainStatus =
  | "recorded"
  | "reviewed_not_applicable"
  | "partial"
  | "not_recorded";

export interface MedicalCompletenessItem {
  key:
    | "profile_identity"
    | "conditions_history"
    | "allergies"
    | "medications"
    | "encounters"
    | "measurements_labs"
    | "documents"
    | "emergency_contacts";
  label: string;
  status: CompletenessDomainStatus;
  statusLabel: string;
  detail: string;
  href: string;
  actionLabel: string;
}

export interface MedicalCompletenessSummary {
  items: MedicalCompletenessItem[];
  completedOrReviewedCount: number;
  partialCount: number;
  missingCount: number;
  totalDomains: number;
  disclaimer: string;
}

export interface MedicalCompletenessInput {
  profile: PatientProfileRow | null;
  conditionsCount: number;
  familyHistoryCount: number;
  allergiesCount: number;
  allergyDeclarationStatus?: AllergyDeclarationStatus;
  medicationsCount: number;
  currentMedicationsCount: number;
  historicalMedicationsCount: number;
  encountersCount: number;
  measurementsCount: number;
  laboratoryResultsCount: number;
  documentsCount: number;
  emergencyContactsCount: number;
}

/**
 * Evaluates factual documentation coverage across MedPass modules using only
 * real stored records. Never implies clinical healthiness or treats
 * unverified patient-reported entries as clinically verified.
 */
export function computeMedicalDataCompleteness(
  input: MedicalCompletenessInput
): MedicalCompletenessSummary {
  const { profile } = input;
  const hasCoreIdentity = Boolean(
    profile &&
      profile.full_legal_name &&
      profile.date_of_birth &&
      profile.biological_sex
  );
  const hasAnyProfileField = Boolean(
    profile &&
      (profile.full_legal_name ||
        profile.preferred_name ||
        profile.date_of_birth ||
        profile.biological_sex ||
        profile.blood_group ||
        profile.height_cm !== null ||
        profile.weight_kg !== null)
  );

  const profileStatus: CompletenessDomainStatus =
    profile?.onboarding_completed && hasCoreIdentity
      ? "recorded"
      : hasAnyProfileField
        ? "partial"
        : "not_recorded";

  const declaration =
    input.allergyDeclarationStatus ??
    profile?.allergy_declaration_status ??
    "not_recorded";

  let allergyStatus: CompletenessDomainStatus;
  let allergyStatusLabel: string;
  let allergyDetail: string;

  if (declaration === "no_known_allergies" && input.allergiesCount === 0) {
    allergyStatus = "reviewed_not_applicable";
    allergyStatusLabel = "Reviewed — No Known Allergies";
    allergyDetail =
      "Patient declared no known allergies or adverse drug reactions.";
  } else if (input.allergiesCount > 0) {
    allergyStatus = "recorded";
    allergyStatusLabel = "Recorded";
    allergyDetail = `${input.allergiesCount} allergy or adverse reaction ${
      input.allergiesCount === 1 ? "entry" : "entries"
    } documented.`;
  } else {
    allergyStatus = "not_recorded";
    allergyStatusLabel = "Not Yet Reviewed";
    allergyDetail =
      "Record any allergies or confirm that you have no known allergies.";
  }

  const hasBaselineMeasurements = Boolean(
    profile && (profile.height_cm !== null || profile.weight_kg !== null)
  );
  const hasMeasOrLabs =
    input.measurementsCount > 0 ||
    input.laboratoryResultsCount > 0 ||
    hasBaselineMeasurements;

  const items: MedicalCompletenessItem[] = [
    {
      key: "profile_identity",
      label: "Personal Health Profile",
      status: profileStatus,
      statusLabel:
        profileStatus === "recorded"
          ? "Completed"
          : profileStatus === "partial"
            ? "Partially Provided"
            : "Missing",
      detail:
        profileStatus === "recorded"
          ? "Core demographics and medical identity baseline saved."
          : profileStatus === "partial"
            ? "Some identity fields exist; finish remaining baseline profile details."
            : "Add legal name, birth date, biological sex, and blood group.",
      href: profile?.onboarding_completed ? "/portal/profile" : "/portal/onboarding",
      actionLabel: profile?.onboarding_completed
        ? "Review Profile"
        : "Finish Onboarding",
    },
    {
      key: "conditions_history",
      label: "Conditions & Family History",
      status:
        input.conditionsCount > 0 || input.familyHistoryCount > 0
          ? "recorded"
          : "not_recorded",
      statusLabel:
        input.conditionsCount > 0 || input.familyHistoryCount > 0
          ? "Recorded"
          : "Not Yet Recorded",
      detail:
        input.conditionsCount > 0 || input.familyHistoryCount > 0
          ? `${input.conditionsCount} conditions and ${input.familyHistoryCount} family history records.`
          : "No diagnosed conditions or hereditary history recorded yet.",
      href: "/portal/medical-history",
      actionLabel: "Open Health History",
    },
    {
      key: "allergies",
      label: "Allergies & Reactions",
      status: allergyStatus,
      statusLabel: allergyStatusLabel,
      detail: allergyDetail,
      href: "/portal/allergies",
      actionLabel: "Review Allergies",
    },
    {
      key: "medications",
      label: "Medication History",
      status: input.medicationsCount > 0 ? "recorded" : "not_recorded",
      statusLabel:
        input.medicationsCount > 0 ? "Recorded" : "Not Yet Recorded",
      detail:
        input.medicationsCount > 0
          ? `${input.currentMedicationsCount} current and ${input.historicalMedicationsCount} historical medications.`
          : "No current or past medications added yet.",
      href: "/portal/medications",
      actionLabel: "Manage Medications",
    },
    {
      key: "encounters",
      label: "Visit Records",
      status: input.encountersCount > 0 ? "recorded" : "not_recorded",
      statusLabel:
        input.encountersCount > 0 ? "Recorded" : "Not Yet Recorded",
      detail:
        input.encountersCount > 0
          ? `${input.encountersCount} active or past clinical encounters logged.`
          : "No clinic visits or hospital encounters recorded yet.",
      href: "/portal/encounters",
      actionLabel: "Open Visit Records",
    },
    {
      key: "measurements_labs",
      label: "Health Measurements & Lab Results",
      status: hasMeasOrLabs ? "recorded" : "not_recorded",
      statusLabel: hasMeasOrLabs ? "Recorded" : "Not Yet Recorded",
      detail: hasMeasOrLabs
        ? `${input.measurementsCount} longitudinal measurements and ${input.laboratoryResultsCount} lab results.`
        : "No vitals, body measurements, or lab reports logged yet.",
      href:
        input.laboratoryResultsCount >= input.measurementsCount &&
        input.laboratoryResultsCount > 0
          ? "/portal/laboratory"
          : "/portal/measurements",
      actionLabel: "Open Vitals & Labs",
    },
    {
      key: "documents",
      label: "Medical Documents",
      status: input.documentsCount > 0 ? "recorded" : "not_recorded",
      statusLabel: input.documentsCount > 0 ? "Recorded" : "Not Yet Recorded",
      detail:
        input.documentsCount > 0
          ? `${input.documentsCount} encrypted documents stored privately.`
          : "No supporting reports, prescriptions, or discharge papers uploaded.",
      href: "/portal/documents",
      actionLabel: "Open Medical Documents",
    },
    {
      key: "emergency_contacts",
      label: "Emergency Contacts",
      status:
        input.emergencyContactsCount > 0 ? "recorded" : "not_recorded",
      statusLabel:
        input.emergencyContactsCount > 0 ? "Recorded" : "Missing",
      detail:
        input.emergencyContactsCount > 0
          ? `${input.emergencyContactsCount} urgent care ${
              input.emergencyContactsCount === 1 ? "contact" : "contacts"
            } on file.`
          : "Add a trusted emergency contact for urgent situations.",
      href: "/portal/emergency-contacts",
      actionLabel: "Manage Contacts",
    },
  ];

  const completedOrReviewedCount = items.filter(
    (item) =>
      item.status === "recorded" || item.status === "reviewed_not_applicable"
  ).length;
  const partialCount = items.filter((item) => item.status === "partial").length;
  const missingCount = items.filter(
    (item) => item.status === "not_recorded"
  ).length;

  return {
    items,
    completedOrReviewedCount,
    partialCount,
    missingCount,
    totalDomains: items.length,
    disclaimer:
      "Record coverage reflects what has been documented or reviewed in MedPass—not a clinical assessment of health. Unverified records remain patient-reported until clinically reviewed.",
  };
}

export interface MedicalHistorySummarySection {
  key:
    | "conditions_allergies"
    | "medication_history"
    | "encounters_treatments"
    | "measurements_laboratory"
    | "medical_documents"
    | "follow_up_history";
  title: string;
  summary: string;
  hasRecords: boolean;
  href: string;
  linkLabel: string;
}

export interface MedicalHistorySummaryInput {
  conditionsCount: number;
  activeConditionsCount: number;
  allergiesCount: number;
  allergyDeclarationStatus: AllergyDeclarationStatus;
  currentMedicationsCount: number;
  historicalMedicationsCount: number;
  encountersCount: number;
  measurementsCount: number;
  laboratoryResultsCount: number;
  abnormalLabResultsCount: number;
  documentsCount: number;
  upcomingRemindersCount: number;
  overdueRemindersCount: number;
  completedRemindersCount?: number;
}

/**
 * Generates factual, non-diagnostic longitudinal history summaries across the
 * six core patient history domains using strictly stored counts.
 */
export function buildMedicalHistoryOverviewSections(
  input: MedicalHistorySummaryInput
): MedicalHistorySummarySection[] {
  const allergyText =
    input.allergiesCount > 0
      ? `${input.allergiesCount} recorded ${
          input.allergiesCount === 1 ? "allergy/reaction" : "allergies/reactions"
        }`
      : input.allergyDeclarationStatus === "no_known_allergies"
        ? "patient declared no known allergies"
        : "allergy status not yet reviewed";

  const hasConditionsOrAllergies =
    input.conditionsCount > 0 ||
    input.allergiesCount > 0 ||
    input.allergyDeclarationStatus === "no_known_allergies";

  const hasMedications =
    input.currentMedicationsCount > 0 || input.historicalMedicationsCount > 0;

  const hasMeasurementsOrLabs =
    input.measurementsCount > 0 || input.laboratoryResultsCount > 0;

  const completedReminders = input.completedRemindersCount ?? 0;
  const hasFollowUps =
    input.upcomingRemindersCount > 0 ||
    input.overdueRemindersCount > 0 ||
    completedReminders > 0;

  return [
    {
      key: "conditions_allergies",
      title: "Conditions & Allergies",
      hasRecords: hasConditionsOrAllergies,
      summary: hasConditionsOrAllergies
        ? `${input.conditionsCount} recorded conditions (${input.activeConditionsCount} active) and ${allergyText}.`
        : "No recorded conditions or reviewed allergy declarations on file yet.",
      href: "/portal/medical-history",
      linkLabel: "Inspect Conditions & History",
    },
    {
      key: "medication_history",
      title: "Medication History",
      hasRecords: hasMedications,
      summary: hasMedications
        ? `${input.currentMedicationsCount} current (active/paused) and ${input.historicalMedicationsCount} historical/discontinued medications recorded.`
        : "No active or historical medications recorded yet.",
      href: "/portal/medications",
      linkLabel: "Open Medications",
    },
    {
      key: "encounters_treatments",
      title: "Visit Records",
      hasRecords: input.encountersCount > 0,
      summary:
        input.encountersCount > 0
          ? `${input.encountersCount} documented clinic visits, hospitalizations, or care encounters.`
          : "No medical encounters documented yet.",
      href: "/portal/encounters",
      linkLabel: "Open Visit Records",
    },
    {
      key: "measurements_laboratory",
      title: "Health Measurements & Lab Results",
      hasRecords: hasMeasurementsOrLabs,
      summary: hasMeasurementsOrLabs
        ? `${input.measurementsCount} longitudinal vital/body measurements and ${input.laboratoryResultsCount} lab results${
            input.abnormalLabResultsCount > 0
              ? ` (${input.abnormalLabResultsCount} flagged outside reference range)`
              : ""
          }.`
        : "No longitudinal measurements or structured laboratory results recorded yet.",
      href: "/portal/laboratory",
      linkLabel: "View Measurements & Labs",
    },
    {
      key: "medical_documents",
      title: "Medical Documents",
      hasRecords: input.documentsCount > 0,
      summary:
        input.documentsCount > 0
          ? `${input.documentsCount} private medical reports, prescriptions, and clinical files stored.`
          : "No medical documents uploaded to your private vault yet.",
      href: "/portal/documents",
      linkLabel: "Open Medical Documents",
    },
    {
      key: "follow_up_history",
      title: "Follow-Ups & Reminders",
      hasRecords: hasFollowUps,
      summary: hasFollowUps
        ? `${input.upcomingRemindersCount} upcoming and ${input.overdueRemindersCount} past-due follow-up, refill, or lab reminders${
            completedReminders > 0 ? ` (${completedReminders} completed)` : ""
          }.`
        : "No scheduled follow-up or refill reminders on file.",
      href: "/portal/reminders",
      linkLabel: "Manage Follow-Ups",
    },
  ];
}
