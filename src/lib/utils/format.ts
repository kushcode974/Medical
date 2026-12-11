import { normalizeRecordSource } from "@/lib/provenance/provenance";
import type {
  AllergenCategory,
  AllergyDeclarationStatus,
  AllergyReactionType,
  AllergySeverity,
  AllergyStatus,
  AuditActorRole,
  AuditEntityType,
  AuditEventType,
  BiologicalSex,
  BloodGroup,
  ConditionCategory,
  ConditionSeverity,
  ConditionStatus,
  DocumentCategory,
  EncounterConditionRelationshipType,
  EncounterMedicationChangeType,
  EncounterStatus,
  EncounterType,
  FamilyHistoryStatus,
  LabAbnormalFlag,
  LabQualitativeValue,
  LabResultType,
  LabTestCategory,
  MeasurementCategory,
  MeasurementType,
  MedicationCategory,
  MedicationRoute,
  MedicationStatus,
  MedicationType,
  NotificationChannel,
  OnboardingStatus,
  RecordSource,
  ReminderCategory,
  ReminderDeliveryStatus,
  VerificationStatus,
} from "@/types/database";

const biologicalSexLabels: Record<BiologicalSex, string> = {
  female: "Female",
  male: "Male",
  intersex: "Intersex",
  prefer_not_to_say: "Prefer not to say",
  unknown: "Unknown / Not specified",
};

const bloodGroupLabels: Record<BloodGroup, string> = {
  "A+": "A+",
  "A-": "A-",
  "B+": "B+",
  "B-": "B-",
  "AB+": "AB+",
  "AB-": "AB-",
  "O+": "O+",
  "O-": "O-",
  unknown: "Unknown / Not tested",
};

const onboardingStatusLabels: Record<OnboardingStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
};

const conditionStatusLabels: Record<ConditionStatus, string> = {
  active: "Active",
  monitoring: "Monitoring",
  remission: "In Remission",
  resolved: "Resolved",
  historical: "Historical",
  under_investigation: "Under Investigation",
  unknown: "Unknown",
};

const conditionCategoryLabels: Record<ConditionCategory, string> = {
  cardiovascular: "Cardiovascular",
  respiratory: "Respiratory",
  endocrine_metabolic: "Endocrine / Metabolic",
  neurological: "Neurological",
  gastrointestinal: "Gastrointestinal",
  musculoskeletal: "Musculoskeletal",
  dermatological: "Dermatological",
  hematologic: "Hematologic",
  immunologic: "Immunologic",
  renal_urologic: "Renal / Urologic",
  infectious: "Infectious",
  mental_health: "Mental Health",
  reproductive: "Reproductive",
  oncology: "Oncology",
  ophthalmologic_ent: "Ophthalmologic / ENT",
  genetic_congenital: "Genetic / Congenital",
  other: "Other",
};

const conditionSeverityLabels: Record<ConditionSeverity, string> = {
  mild: "Mild",
  moderate: "Moderate",
  severe: "Severe",
  critical: "Critical",
  unknown: "Unknown",
};

const allergyDeclarationLabels: Record<AllergyDeclarationStatus, string> = {
  not_recorded: "Not Yet Recorded",
  known_allergies: "Known Allergies",
  no_known_allergies: "No Known Allergies",
  unknown: "Unknown",
};

const allergenCategoryLabels: Record<AllergenCategory, string> = {
  medication: "Medication",
  food: "Food",
  environmental: "Environmental",
  insect_venom: "Insect / Venom",
  latex: "Latex",
  contrast_media: "Contrast Media",
  other: "Other",
  unknown: "Unknown",
};

const allergyReactionTypeLabels: Record<AllergyReactionType, string> = {
  suspected_allergy: "Suspected Allergy",
  confirmed_allergy: "Confirmed Allergy",
  intolerance: "Intolerance",
  adverse_drug_reaction: "Adverse Drug Reaction",
  other_adverse_reaction: "Other Adverse Reaction",
};

const allergySeverityLabels: Record<AllergySeverity, string> = {
  mild: "Mild",
  moderate: "Moderate",
  severe: "Severe",
  life_threatening: "Life-Threatening",
  unknown: "Unknown",
};

const allergyStatusLabels: Record<AllergyStatus, string> = {
  active: "Active",
  historical: "Historical",
  resolved: "Resolved",
  under_investigation: "Under Investigation",
};

const medicationCategoryLabels: Record<MedicationCategory, string> = {
  cardiovascular: "Cardiovascular",
  endocrine_metabolic: "Endocrine / Metabolic",
  respiratory: "Respiratory",
  gastrointestinal: "Gastrointestinal",
  neurological: "Neurological",
  mental_health: "Mental Health",
  anti_infective: "Anti-Infective",
  pain_anti_inflammatory: "Pain & Anti-Inflammatory",
  allergy_immunology: "Allergy & Immunology",
  hematology: "Hematology",
  dermatological: "Dermatological",
  vitamins_supplements: "Vitamins & Supplements",
  other: "Other",
};

const medicationTypeLabels: Record<MedicationType, string> = {
  prescription: "Prescription",
  over_the_counter: "Over-the-Counter",
  supplement: "Supplement",
  other: "Other",
};

const medicationRouteLabels: Record<MedicationRoute, string> = {
  oral: "Oral",
  sublingual: "Sublingual",
  topical: "Topical",
  inhaled: "Inhaled",
  intravenous: "Intravenous (IV)",
  intramuscular: "Intramuscular (IM)",
  subcutaneous: "Subcutaneous",
  ophthalmic: "Ophthalmic",
  otic: "Otic",
  nasal: "Nasal",
  rectal: "Rectal",
  transdermal: "Transdermal",
  other: "Other",
};

const medicationStatusLabels: Record<MedicationStatus, string> = {
  active: "Active",
  prescribed: "Prescribed",
  on_hold: "On Hold",
  modified: "Modified",
  completed: "Completed",
  discontinued: "Discontinued",
};

const recordSourceLabels: Record<RecordSource, string> = {
  patient_reported: "Patient Reported",
  clinician_reported: "Clinician Reported",
  imported_document: "Imported Document",
  laboratory_report: "Laboratory Report",
  hospital_record: "Hospital Record",
  external_system: "External System",
  system_generated: "System Generated",
  unknown: "Unknown",
};

const verificationStatusLabels: Record<VerificationStatus, string> = {
  unverified: "Unverified",
  pending_review: "Pending Review",
  verified: "Verified",
  rejected: "Rejected",
  requires_reconfirmation: "Requires Reconfirmation",
};

const auditEntityTypeLabels: Record<AuditEntityType, string> = {
  patient_profile_measurements: "Body Measurements",
  medical_condition: "Medical Condition",
  family_medical_history: "Family Medical History",
  medical_document: "Medical Document",
  allergy: "Allergy",
  medication: "Medication",
  medical_encounter: "Medical Encounter",
  laboratory_result: "Laboratory Result",
  measurement: "Clinical Measurement",
  medical_procedure: "Medical Procedure",
  immunization: "Immunization",
};

const auditEventTypeLabels: Record<AuditEventType, string> = {
  created: "Created",
  updated: "Updated",
  status_changed: "Status Changed",
  source_changed: "Source Changed",
  verification_changed: "Verification Updated",
  deleted: "Removed",
  archived: "Archived",
};

const auditActorRoleLabels: Record<AuditActorRole, string> = {
  patient: "Patient",
  clinician: "Clinician",
  system: "MedPass System",
  external: "External System",
};

const documentCategoryLabels: Record<DocumentCategory, string> = {
  laboratory_reports: "Laboratory Reports",
  diagnostic_reports: "Diagnostic Reports",
  imaging_reports: "Imaging Reports",
  health_checkup_reports: "Health Check-Up Reports",
  prescriptions: "Prescriptions",
  consultation_reports: "Consultation Reports",
  hospital_records: "Hospital Records",
  discharge_summaries: "Discharge Summaries",
  surgical_records: "Surgical Records",
  referral_letters: "Referral Letters",
  vaccination_records: "Vaccination Records",
  allergy_documentation: "Allergy Documentation",
  medical_history_documents: "Medical History Documents",
  other: "Other",
};

const familyHistoryStatusLabels: Record<FamilyHistoryStatus, string> = {
  reported: "Reported",
  unknown: "Unknown",
  undisclosed: "Undisclosed",
};

export function formatBiologicalSex(value: BiologicalSex | null): string | null {
  return value ? biologicalSexLabels[value] : null;
}

export function formatBloodGroup(value: BloodGroup | null): string | null {
  return value ? bloodGroupLabels[value] : null;
}

export function formatOnboardingStatus(status: OnboardingStatus): string {
  return onboardingStatusLabels[status];
}

export function formatConditionStatus(status: ConditionStatus): string {
  return conditionStatusLabels[status];
}

export function conditionStatusBadgeVariant(
  status: ConditionStatus
): "caution" | "verified" | "info" | "neutral" {
  switch (status) {
    case "active":
    case "under_investigation":
      return "caution";
    case "resolved":
      return "verified";
    case "monitoring":
    case "remission":
      return "info";
    default:
      return "neutral";
  }
}

export function formatConditionCategory(category: ConditionCategory): string {
  return conditionCategoryLabels[category] ?? "Other";
}

export function formatConditionSeverity(severity: ConditionSeverity): string {
  return conditionSeverityLabels[severity] ?? "Unknown";
}

export function conditionSeverityBadgeVariant(
  severity: ConditionSeverity
): "error" | "caution" | "info" | "neutral" {
  switch (severity) {
    case "critical":
      return "error";
    case "severe":
      return "caution";
    case "moderate":
      return "info";
    default:
      return "neutral";
  }
}

export function formatAllergyDeclarationStatus(
  status: AllergyDeclarationStatus
): string {
  return allergyDeclarationLabels[status] ?? "Not Yet Recorded";
}

export function allergyDeclarationBadgeVariant(
  status: AllergyDeclarationStatus
): "verified" | "caution" | "neutral" {
  switch (status) {
    case "no_known_allergies":
      return "verified";
    case "known_allergies":
      return "caution";
    default:
      return "neutral";
  }
}

export function formatAllergenCategory(category: AllergenCategory): string {
  return allergenCategoryLabels[category] ?? "Unknown";
}

export function formatAllergyReactionType(
  reactionType: AllergyReactionType
): string {
  return allergyReactionTypeLabels[reactionType] ?? reactionType;
}

export function formatAllergySeverity(severity: AllergySeverity): string {
  return allergySeverityLabels[severity] ?? "Unknown";
}

export function allergySeverityBadgeVariant(
  severity: AllergySeverity
): "error" | "caution" | "info" | "neutral" {
  switch (severity) {
    case "life_threatening":
      return "error";
    case "severe":
      return "caution";
    case "moderate":
      return "info";
    default:
      return "neutral";
  }
}

export function formatAllergyStatus(status: AllergyStatus): string {
  return allergyStatusLabels[status] ?? status;
}

export function allergyStatusBadgeVariant(
  status: AllergyStatus
): "caution" | "verified" | "neutral" {
  switch (status) {
    case "active":
    case "under_investigation":
      return "caution";
    case "resolved":
      return "verified";
    default:
      return "neutral";
  }
}

export function formatRecordSource(
  source: RecordSource | string | null | undefined
): string {
  return recordSourceLabels[normalizeRecordSource(source)];
}

export function formatVerificationStatus(status: VerificationStatus): string {
  return verificationStatusLabels[status];
}

export function recordSourceBadgeVariant(
  source: RecordSource | string | null | undefined
): "info" | "neutral" {
  switch (normalizeRecordSource(source)) {
    case "clinician_reported":
    case "laboratory_report":
    case "hospital_record":
    case "imported_document":
    case "external_system":
      return "info";
    default:
      return "neutral";
  }
}

export function verificationStatusBadgeVariant(
  status: VerificationStatus
): "verified" | "caution" | "error" | "neutral" {
  switch (status) {
    case "verified":
      return "verified";
    case "rejected":
      return "error";
    case "pending_review":
    case "requires_reconfirmation":
    case "unverified":
      return "caution";
    default:
      return "neutral";
  }
}

export function formatAuditEntityType(entityType: AuditEntityType): string {
  return auditEntityTypeLabels[entityType] ?? entityType;
}

export function formatAuditEventType(eventType: AuditEventType): string {
  return auditEventTypeLabels[eventType] ?? eventType;
}

export function formatAuditActorRole(role: AuditActorRole): string {
  return auditActorRoleLabels[role] ?? role;
}

export function formatDocumentCategory(category: DocumentCategory): string {
  return documentCategoryLabels[category];
}

export function formatFamilyHistoryStatus(status: FamilyHistoryStatus): string {
  return familyHistoryStatusLabels[status];
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatDateValue(
  isoOrDate: string | null,
  includeTime = false
): string | null {
  if (!isoOrDate) {
    return null;
  }

  const trimmed = isoOrDate.trim();
  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      return null;
    }
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(utcDate);
  }

  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" } : {}),
  }).format(date);
}

export function formatMedicationCategory(category: MedicationCategory): string {
  return medicationCategoryLabels[category] ?? "Other";
}

export function formatMedicationType(type: MedicationType): string {
  return medicationTypeLabels[type] ?? "Other";
}

export function formatMedicationRoute(route: MedicationRoute | null): string | null {
  if (!route) {
    return null;
  }
  return medicationRouteLabels[route] ?? "Other";
}

export function formatMedicationStatus(status: MedicationStatus): string {
  return medicationStatusLabels[status] ?? status;
}

export function medicationStatusBadgeVariant(
  status: MedicationStatus
): "verified" | "info" | "caution" | "neutral" {
  switch (status) {
    case "active":
    case "completed":
      return "verified";
    case "prescribed":
    case "modified":
      return "info";
    case "on_hold":
      return "caution";
    case "discontinued":
    default:
      return "neutral";
  }
}

export function isCurrentMedicationStatus(status: MedicationStatus): boolean {
  return (
    status === "active" ||
    status === "prescribed" ||
    status === "modified" ||
    status === "on_hold"
  );
}

export function formatMedicationRegimenSummary(input: {
  strength?: string | null;
  strengthUnit?: string | null;
  dosageAmount?: string | null;
  dosageUnit?: string | null;
  frequency?: string | null;
  route?: MedicationRoute | null;
}): string | null {
  const parts: string[] = [];
  if (input.strength) {
    parts.push(
      input.strengthUnit
        ? `${input.strength} ${input.strengthUnit}`
        : input.strength
    );
  }
  if (input.dosageAmount) {
    parts.push(
      input.dosageUnit
        ? `${input.dosageAmount} ${input.dosageUnit}`
        : input.dosageAmount
    );
  }
  if (input.frequency) {
    parts.push(input.frequency);
  }
  const routeLabel = formatMedicationRoute(input.route ?? null);
  if (routeLabel) {
    parts.push(routeLabel);
  }
  return parts.length > 0 ? parts.join(" • ") : null;
}

const encounterTypeLabels: Record<EncounterType, string> = {
  hospital_admission: "Hospital Admission",
  hospital_discharge: "Hospital Discharge",
  clinic_consultation: "Clinic Consultation",
  doctor_visit: "Doctor Visit",
  emergency_visit: "Emergency Visit",
  diagnostic_investigation: "Diagnostic Investigation",
  laboratory_visit: "Laboratory Visit",
  follow_up: "Follow-up Visit",
  surgical_procedure: "Surgical Procedure",
  telehealth_visit: "Telehealth Visit",
  patient_reported_event: "Patient-Reported Event",
  other: "Other Encounter",
};

const encounterStatusLabels: Record<EncounterStatus, string> = {
  planned: "Planned",
  in_progress: "In Progress",
  completed: "Completed",
  cancelled: "Cancelled",
  archived: "Archived",
  entered_in_error: "Entered in Error",
};

const encounterConditionRelationshipLabels: Record<
  EncounterConditionRelationshipType,
  string
> = {
  primary_diagnosis: "Primary Diagnosis",
  secondary_diagnosis: "Secondary Diagnosis",
  addressed: "Addressed During Visit",
  ruled_out: "Ruled Out",
  complication: "Complication",
  symptom_presentation: "Symptom Presentation",
  monitoring: "Monitoring",
  follow_up: "Follow-up",
};

const encounterMedicationChangeLabels: Record<
  EncounterMedicationChangeType,
  string
> = {
  started: "Started",
  prescribed: "Prescribed",
  reviewed: "Reviewed",
  continued: "Continued",
  dosage_changed: "Dosage Changed",
  held: "Placed on Hold",
  resumed: "Resumed",
  completed: "Completed",
  discontinued: "Discontinued",
  corrected: "Corrected",
  entered_in_error: "Entered in Error",
};

export function formatEncounterType(type: EncounterType): string {
  return encounterTypeLabels[type] ?? "Encounter";
}

export function formatEncounterStatus(status: EncounterStatus): string {
  return encounterStatusLabels[status] ?? status;
}

export function encounterStatusBadgeVariant(
  status: EncounterStatus
): "verified" | "info" | "caution" | "neutral" | "error" {
  switch (status) {
    case "completed":
      return "verified";
    case "in_progress":
    case "planned":
      return "info";
    case "cancelled":
    case "archived":
      return "caution";
    case "entered_in_error":
      return "error";
    default:
      return "neutral";
  }
}

export function isActiveEncounterStatus(status: EncounterStatus): boolean {
  return status !== "archived" && status !== "entered_in_error";
}

export function formatEncounterConditionRelationship(
  relationship: EncounterConditionRelationshipType
): string {
  return encounterConditionRelationshipLabels[relationship] ?? relationship;
}

export function formatEncounterMedicationChangeType(
  changeType: EncounterMedicationChangeType
): string {
  return encounterMedicationChangeLabels[changeType] ?? changeType;
}

export function encounterMedicationChangeBadgeVariant(
  changeType: EncounterMedicationChangeType
): "verified" | "info" | "caution" | "neutral" | "error" {
  switch (changeType) {
    case "started":
    case "resumed":
    case "completed":
      return "verified";
    case "prescribed":
    case "reviewed":
    case "continued":
    case "dosage_changed":
    case "corrected":
      return "info";
    case "held":
    case "discontinued":
      return "caution";
    case "entered_in_error":
      return "error";
    default:
      return "neutral";
  }
}

const measurementCategoryLabels: Record<MeasurementCategory, string> = {
  vital_signs: "Vital Signs",
  body_measurement: "Body Measurements",
  other: "Other Measurements",
};

const measurementTypeLabels: Record<MeasurementType, string> = {
  blood_pressure: "Blood Pressure",
  heart_rate: "Heart Rate",
  body_temperature: "Body Temperature",
  respiratory_rate: "Respiratory Rate",
  oxygen_saturation: "Oxygen Saturation (SpO2)",
  height: "Height",
  weight: "Weight",
  bmi: "Body Mass Index (BMI)",
  waist_circumference: "Waist Circumference",
  blood_glucose: "Blood Glucose",
  other: "Other Measurement",
};

export function formatMeasurementCategory(category: MeasurementCategory): string {
  return measurementCategoryLabels[category] ?? category;
}

export function formatMeasurementType(
  type: MeasurementType,
  customLabel?: string | null
): string {
  if (type === "other" && customLabel && customLabel.trim().length > 0) {
    return customLabel.trim();
  }
  return measurementTypeLabels[type] ?? type;
}

export function formatMeasurementValueDisplay(params: {
  measurement_type: MeasurementType;
  numeric_value: number;
  secondary_value: number | null;
  unit: string;
}): string {
  if (
    params.measurement_type === "blood_pressure" &&
    params.secondary_value !== null
  ) {
    return `${params.numeric_value}/${params.secondary_value} ${params.unit}`;
  }
  return `${params.numeric_value} ${params.unit}`;
}

const labCategoryLabels: Record<LabTestCategory, string> = {
  hematology: "Hematology (CBC)",
  biochemistry: "Biochemistry",
  lipid_panel: "Lipid Panel",
  metabolic_endocrine: "Metabolic / Endocrine",
  liver_function: "Liver Function",
  renal_function: "Renal / Kidney Function",
  thyroid: "Thyroid Panel",
  urinalysis: "Urinalysis",
  microbiology: "Microbiology",
  immunology: "Immunology",
  coagulation: "Coagulation",
  other: "Other Laboratory Test",
};

const labResultTypeLabels: Record<LabResultType, string> = {
  numeric: "Numeric",
  text: "Text / Narrative",
  qualitative: "Qualitative",
};

const labQualitativeLabels: Record<LabQualitativeValue, string> = {
  positive: "Positive",
  negative: "Negative",
  reactive: "Reactive",
  non_reactive: "Non-Reactive",
  detected: "Detected",
  not_detected: "Not Detected",
  indeterminate: "Indeterminate",
  normal: "Normal",
  abnormal: "Abnormal",
  other: "Other",
};

const labAbnormalFlagLabels: Record<LabAbnormalFlag, string> = {
  not_specified: "Flag Not Specified",
  normal: "Normal",
  low: "Low",
  high: "High",
  critical_low: "Critical Low",
  critical_high: "Critical High",
  abnormal: "Abnormal",
};

export function formatLabTestCategory(category: LabTestCategory): string {
  return labCategoryLabels[category] ?? category;
}

export function formatLabResultType(resultType: LabResultType): string {
  return labResultTypeLabels[resultType] ?? resultType;
}

export function formatLabQualitativeValue(
  value: LabQualitativeValue | null | undefined
): string {
  if (!value) return "";
  return labQualitativeLabels[value] ?? value;
}

export function formatLabAbnormalFlag(flag: LabAbnormalFlag): string {
  return labAbnormalFlagLabels[flag] ?? flag;
}

export function labAbnormalFlagBadgeVariant(
  flag: LabAbnormalFlag
): "verified" | "info" | "caution" | "error" | "neutral" {
  switch (flag) {
    case "normal":
      return "verified";
    case "low":
    case "high":
    case "abnormal":
      return "caution";
    case "critical_low":
    case "critical_high":
      return "error";
    case "not_specified":
    default:
      return "neutral";
  }
}

export function formatLabValueDisplay(params: {
  result_type: LabResultType;
  numeric_value: number | null;
  qualitative_value: LabQualitativeValue | null;
  result_text: string | null;
  unit: string | null;
}): string {
  if (params.result_type === "numeric" && params.numeric_value !== null) {
    return params.unit
      ? `${params.numeric_value} ${params.unit}`
      : String(params.numeric_value);
  }
  if (params.result_type === "qualitative" && params.qualitative_value) {
    return formatLabQualitativeValue(params.qualitative_value);
  }
  if (params.result_text && params.result_text.trim().length > 0) {
    return params.result_text.trim();
  }
  return "Recorded";
}

export type EffectiveReminderStatusLabel =
  | "scheduled"
  | "upcoming"
  | "overdue"
  | "snoozed"
  | "completed"
  | "cancelled";

const reminderCategoryLabels: Record<ReminderCategory, string> = {
  medical_followup: "Medical Follow-Up",
  medication_refill: "Medication Refill",
  laboratory_test: "Laboratory Test",
  routine_checkup: "Routine Check-Up",
  measurement_followup: "Measurement Follow-Up",
  other: "Other Reminder",
};

const reminderStatusLabels: Record<EffectiveReminderStatusLabel, string> = {
  scheduled: "Scheduled",
  upcoming: "Upcoming",
  overdue: "Past Due",
  snoozed: "Snoozed",
  completed: "Completed",
  cancelled: "Cancelled",
};

const notificationChannelLabels: Record<NotificationChannel, string> = {
  in_app: "In-App Notification",
  email: "Email Notification",
  push: "Push Notification",
};

const deliveryStatusLabels: Record<ReminderDeliveryStatus, string> = {
  scheduled: "Scheduled",
  delivered: "Delivered",
  acknowledged: "Dismissed",
  failed: "Delivery Failed",
  skipped_quiet_hours: "Held for Quiet Hours",
  channel_unconfigured: "Channel Not Configured",
};

export function formatReminderCategory(category: ReminderCategory): string {
  return reminderCategoryLabels[category] ?? category;
}

export function formatReminderStatus(
  status: EffectiveReminderStatusLabel
): string {
  return reminderStatusLabels[status] ?? status;
}

export function reminderStatusBadgeVariant(
  status: EffectiveReminderStatusLabel
): "verified" | "info" | "caution" | "error" | "neutral" {
  switch (status) {
    case "completed":
      return "verified";
    case "upcoming":
    case "scheduled":
      return "info";
    case "snoozed":
    case "overdue":
      return "caution";
    case "cancelled":
    default:
      return "neutral";
  }
}

export function formatNotificationChannel(channel: NotificationChannel): string {
  return notificationChannelLabels[channel] ?? channel;
}

export function formatDeliveryStatus(status: ReminderDeliveryStatus): string {
  return deliveryStatusLabels[status] ?? status;
}

export function deliveryStatusBadgeVariant(
  status: ReminderDeliveryStatus
): "verified" | "info" | "caution" | "error" | "neutral" {
  switch (status) {
    case "delivered":
    case "acknowledged":
      return "verified";
    case "scheduled":
      return "info";
    case "skipped_quiet_hours":
    case "channel_unconfigured":
      return "caution";
    case "failed":
      return "error";
    default:
      return "neutral";
  }
}
