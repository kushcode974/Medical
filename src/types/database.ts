export type BiologicalSex =
  | "female"
  | "male"
  | "intersex"
  | "prefer_not_to_say"
  | "unknown";

export type BloodGroup =
  | "A+"
  | "A-"
  | "B+"
  | "B-"
  | "AB+"
  | "AB-"
  | "O+"
  | "O-"
  | "unknown";

export type OnboardingStatus = "not_started" | "in_progress" | "completed";

export type FamilyHistoryStatus = "reported" | "unknown" | "undisclosed";

export type ConditionStatus =
  | "active"
  | "resolved"
  | "remission"
  | "historical"
  | "under_investigation"
  | "monitoring"
  | "unknown";

export type ConditionCategory =
  | "cardiovascular"
  | "respiratory"
  | "endocrine_metabolic"
  | "neurological"
  | "gastrointestinal"
  | "musculoskeletal"
  | "dermatological"
  | "hematologic"
  | "immunologic"
  | "renal_urologic"
  | "infectious"
  | "mental_health"
  | "reproductive"
  | "oncology"
  | "ophthalmologic_ent"
  | "genetic_congenital"
  | "other";

export type ConditionSeverity =
  | "mild"
  | "moderate"
  | "severe"
  | "critical"
  | "unknown";

export type AllergyDeclarationStatus =
  | "not_recorded"
  | "known_allergies"
  | "no_known_allergies"
  | "unknown";

export type AllergenCategory =
  | "medication"
  | "food"
  | "environmental"
  | "insect_venom"
  | "latex"
  | "contrast_media"
  | "other"
  | "unknown";

export type AllergyReactionType =
  | "suspected_allergy"
  | "confirmed_allergy"
  | "intolerance"
  | "adverse_drug_reaction"
  | "other_adverse_reaction";

export type AllergySeverity =
  | "mild"
  | "moderate"
  | "severe"
  | "life_threatening"
  | "unknown";

export type AllergyStatus =
  | "active"
  | "historical"
  | "resolved"
  | "under_investigation";

export type MedicationCategory =
  | "cardiovascular"
  | "endocrine_metabolic"
  | "respiratory"
  | "gastrointestinal"
  | "neurological"
  | "mental_health"
  | "anti_infective"
  | "pain_anti_inflammatory"
  | "allergy_immunology"
  | "hematology"
  | "dermatological"
  | "vitamins_supplements"
  | "other";

export type MedicationType =
  | "prescription"
  | "over_the_counter"
  | "supplement"
  | "other";

export type MedicationRoute =
  | "oral"
  | "sublingual"
  | "topical"
  | "inhaled"
  | "intravenous"
  | "intramuscular"
  | "subcutaneous"
  | "ophthalmic"
  | "otic"
  | "nasal"
  | "rectal"
  | "transdermal"
  | "other";

export type MedicationStatus =
  | "active"
  | "prescribed"
  | "on_hold"
  | "completed"
  | "discontinued"
  | "modified";

export type RecordSource =
  | "patient_reported"
  | "clinician_reported"
  | "imported_document"
  | "laboratory_report"
  | "hospital_record"
  | "external_system"
  | "system_generated"
  | "unknown";

export type PatientSelectableRecordSource = "patient_reported" | "unknown";

export type VerificationStatus =
  | "unverified"
  | "pending_review"
  | "verified"
  | "rejected"
  | "requires_reconfirmation";

export type AuditEntityType =
  | "patient_profile_measurements"
  | "medical_condition"
  | "family_medical_history"
  | "medical_document"
  | "allergy"
  | "medication"
  | "medical_encounter"
  | "laboratory_result"
  | "measurement"
  | "medical_procedure"
  | "immunization";

export type EncounterType =
  | "hospital_admission"
  | "hospital_discharge"
  | "clinic_consultation"
  | "doctor_visit"
  | "emergency_visit"
  | "diagnostic_investigation"
  | "laboratory_visit"
  | "follow_up"
  | "surgical_procedure"
  | "telehealth_visit"
  | "patient_reported_event"
  | "other";

export type EncounterStatus =
  | "planned"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "archived"
  | "entered_in_error";

export type EncounterConditionRelationshipType =
  | "primary_diagnosis"
  | "secondary_diagnosis"
  | "addressed"
  | "ruled_out"
  | "complication"
  | "symptom_presentation"
  | "monitoring"
  | "follow_up";

export type EncounterMedicationChangeType =
  | "started"
  | "prescribed"
  | "reviewed"
  | "continued"
  | "dosage_changed"
  | "held"
  | "resumed"
  | "completed"
  | "discontinued"
  | "corrected"
  | "entered_in_error";

export type AuditEventType =
  | "created"
  | "updated"
  | "status_changed"
  | "source_changed"
  | "verification_changed"
  | "deleted"
  | "archived";

export type AuditActorRole = "patient" | "clinician" | "system" | "external";

export type DocumentCategory =
  | "laboratory_reports"
  | "diagnostic_reports"
  | "imaging_reports"
  | "health_checkup_reports"
  | "prescriptions"
  | "consultation_reports"
  | "hospital_records"
  | "discharge_summaries"
  | "surgical_records"
  | "referral_letters"
  | "vaccination_records"
  | "allergy_documentation"
  | "medical_history_documents"
  | "other";

export type DocumentLinkTargetType =
  | "encounter"
  | "medication"
  | "lab_result"
  | "measurement"
  | "condition"
  | "allergy";

export type DocumentMimeType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export type MeasurementCategory = "vital_signs" | "body_measurement" | "other";

export type MeasurementType =
  | "blood_pressure"
  | "heart_rate"
  | "body_temperature"
  | "respiratory_rate"
  | "oxygen_saturation"
  | "height"
  | "weight"
  | "bmi"
  | "waist_circumference"
  | "blood_glucose"
  | "other";

export type LabTestCategory =
  | "hematology"
  | "biochemistry"
  | "lipid_panel"
  | "metabolic_endocrine"
  | "liver_function"
  | "renal_function"
  | "thyroid"
  | "urinalysis"
  | "microbiology"
  | "immunology"
  | "coagulation"
  | "other";

export type LabResultType = "numeric" | "text" | "qualitative";

export type LabQualitativeValue =
  | "positive"
  | "negative"
  | "reactive"
  | "non_reactive"
  | "detected"
  | "not_detected"
  | "indeterminate"
  | "normal"
  | "abnormal"
  | "other";

export type LabAbnormalFlag =
  | "not_specified"
  | "normal"
  | "low"
  | "high"
  | "critical_low"
  | "critical_high"
  | "abnormal";

export type PatientProfileRow = {
  id: string;
  user_id: string;
  full_legal_name: string | null;
  preferred_name: string | null;
  date_of_birth: string | null;
  biological_sex: BiologicalSex | null;
  blood_group: BloodGroup | null;
  height_cm: number | null;
  weight_kg: number | null;
  measurements_recorded_at: string | null;
  measurements_source: RecordSource;
  measurements_verification_status: VerificationStatus;
  measurements_verified_by: string | null;
  measurements_verified_at: string | null;
  measurements_verification_notes: string | null;
  allergy_declaration_status: AllergyDeclarationStatus;
  allergy_declaration_updated_at: string | null;
  profile_photo_path: string | null;
  onboarding_status: OnboardingStatus;
  onboarding_completed: boolean;
  onboarding_completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientProfileInsert = {
  id?: string;
  user_id: string;
  full_legal_name?: string | null;
  preferred_name?: string | null;
  date_of_birth?: string | null;
  biological_sex?: BiologicalSex | null;
  blood_group?: BloodGroup | null;
  height_cm?: number | null;
  weight_kg?: number | null;
  measurements_recorded_at?: string | null;
  measurements_source?: RecordSource;
  measurements_verification_status?: VerificationStatus;
  measurements_verified_by?: string | null;
  measurements_verified_at?: string | null;
  measurements_verification_notes?: string | null;
  allergy_declaration_status?: AllergyDeclarationStatus;
  allergy_declaration_updated_at?: string | null;
  profile_photo_path?: string | null;
  onboarding_status?: OnboardingStatus;
  onboarding_completed?: boolean;
  onboarding_completed_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PatientProfileUpdate = Partial<
  Omit<PatientProfileInsert, "id" | "user_id" | "created_at">
>;

export type EmergencyContactRow = {
  id: string;
  patient_id: string;
  contact_name: string;
  relationship: string;
  phone_number: string;
  is_secondary: boolean;
  created_at: string;
  updated_at: string;
};

export type EmergencyContactInsert = {
  id?: string;
  patient_id: string;
  contact_name: string;
  relationship: string;
  phone_number: string;
  is_secondary?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type EmergencyContactUpdate = Partial<
  Omit<EmergencyContactInsert, "id" | "patient_id" | "created_at">
>;

export type FamilyMedicalHistoryRow = {
  id: string;
  patient_id: string;
  family_relationship: string;
  medical_condition: string;
  status: FamilyHistoryStatus;
  notes: string | null;
  source: RecordSource;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type FamilyMedicalHistoryInsert = {
  id?: string;
  patient_id: string;
  family_relationship: string;
  medical_condition: string;
  status?: FamilyHistoryStatus;
  notes?: string | null;
  source?: RecordSource;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type FamilyMedicalHistoryUpdate = Partial<
  Omit<FamilyMedicalHistoryInsert, "id" | "patient_id" | "created_at">
>;

export type MedicalConditionRow = {
  id: string;
  patient_id: string;
  condition_name: string;
  description: string | null;
  medical_code: string | null;
  category: ConditionCategory;
  diagnosis_date: string | null;
  status: ConditionStatus;
  severity: ConditionSeverity;
  symptoms: string | null;
  diagnosing_clinician: string | null;
  healthcare_organization: string | null;
  treatment_notes: string | null;
  related_medications_summary: string | null;
  related_encounters_summary: string | null;
  source: RecordSource;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type MedicalConditionInsert = {
  id?: string;
  patient_id: string;
  condition_name: string;
  description?: string | null;
  medical_code?: string | null;
  category?: ConditionCategory;
  diagnosis_date?: string | null;
  status?: ConditionStatus;
  severity?: ConditionSeverity;
  symptoms?: string | null;
  diagnosing_clinician?: string | null;
  healthcare_organization?: string | null;
  treatment_notes?: string | null;
  related_medications_summary?: string | null;
  related_encounters_summary?: string | null;
  source?: RecordSource;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type MedicalConditionUpdate = Partial<
  Omit<MedicalConditionInsert, "id" | "patient_id" | "created_at">
>;

export type PatientAllergyRow = {
  id: string;
  patient_id: string;
  allergen_name: string;
  allergen_category: AllergenCategory;
  reaction_type: AllergyReactionType;
  symptoms: string | null;
  severity: AllergySeverity;
  first_reaction_date: string | null;
  last_reaction_date: string | null;
  status: AllergyStatus;
  known_trigger: string | null;
  notes: string | null;
  source: RecordSource;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientAllergyInsert = {
  id?: string;
  patient_id: string;
  allergen_name: string;
  allergen_category: AllergenCategory;
  reaction_type: AllergyReactionType;
  symptoms?: string | null;
  severity?: AllergySeverity;
  first_reaction_date?: string | null;
  last_reaction_date?: string | null;
  status?: AllergyStatus;
  known_trigger?: string | null;
  notes?: string | null;
  source?: RecordSource;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PatientAllergyUpdate = Partial<
  Pick<
    PatientAllergyInsert,
    | "allergen_name"
    | "allergen_category"
    | "reaction_type"
    | "symptoms"
    | "severity"
    | "first_reaction_date"
    | "last_reaction_date"
    | "status"
    | "known_trigger"
    | "notes"
    | "source"
  >
>;

export type PatientMedicationRow = {
  id: string;
  patient_id: string;
  medication_name: string;
  generic_name: string | null;
  brand_name: string | null;
  medication_category: MedicationCategory;
  medication_type: MedicationType;
  strength: string | null;
  strength_unit: string | null;
  dosage_amount: string | null;
  dosage_unit: string | null;
  route: MedicationRoute | null;
  frequency: string | null;
  instructions: string | null;
  administration_notes: string | null;
  start_date: string | null;
  end_date: string | null;
  adherence_notes: string | null;
  related_condition_id: string | null;
  related_document_id: string | null;
  indication: string | null;
  prescribing_clinician: string | null;
  prescribing_organization: string | null;
  status: MedicationStatus;
  discontinuation_reason: string | null;
  source: RecordSource;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientMedicationInsert = {
  id?: string;
  patient_id: string;
  medication_name: string;
  generic_name?: string | null;
  brand_name?: string | null;
  medication_category?: MedicationCategory;
  medication_type?: MedicationType;
  strength?: string | null;
  strength_unit?: string | null;
  dosage_amount?: string | null;
  dosage_unit?: string | null;
  route?: MedicationRoute | null;
  frequency?: string | null;
  instructions?: string | null;
  administration_notes?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  adherence_notes?: string | null;
  related_condition_id?: string | null;
  related_document_id?: string | null;
  indication?: string | null;
  prescribing_clinician?: string | null;
  prescribing_organization?: string | null;
  status?: MedicationStatus;
  discontinuation_reason?: string | null;
  source?: RecordSource;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

// Strictly matches Migration 0007 column-level UPDATE grants for authenticated users.
export type PatientMedicationUpdate = Partial<
  Pick<
    PatientMedicationInsert,
    | "medication_name"
    | "generic_name"
    | "brand_name"
    | "medication_category"
    | "medication_type"
    | "strength"
    | "strength_unit"
    | "dosage_amount"
    | "dosage_unit"
    | "route"
    | "frequency"
    | "instructions"
    | "administration_notes"
    | "start_date"
    | "end_date"
    | "adherence_notes"
    | "related_condition_id"
    | "related_document_id"
    | "indication"
    | "prescribing_clinician"
    | "prescribing_organization"
    | "status"
    | "discontinuation_reason"
    | "source"
  >
>;

export type MedicalDocumentRow = {
  id: string;
  patient_id: string;
  related_condition_id: string | null;
  related_allergy_id: string | null;
  related_medication_id: string | null;
  related_encounter_id: string | null;
  related_lab_result_id?: string | null;
  related_measurement_id?: string | null;
  title: string;
  category: DocumentCategory;
  original_filename: string;
  storage_path: string;
  mime_type: DocumentMimeType;
  file_size: number;
  document_date: string | null;
  issuing_organization: string | null;
  issuing_authority: string | null;
  description: string | null;
  source: RecordSource;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type MedicalDocumentInsert = {
  id?: string;
  patient_id: string;
  related_condition_id?: string | null;
  related_allergy_id?: string | null;
  related_medication_id?: string | null;
  related_encounter_id?: string | null;
  related_lab_result_id?: string | null;
  related_measurement_id?: string | null;
  title: string;
  category: DocumentCategory;
  original_filename: string;
  storage_path: string;
  mime_type: DocumentMimeType;
  file_size: number;
  document_date?: string | null;
  issuing_organization?: string | null;
  issuing_authority?: string | null;
  description?: string | null;
  source?: RecordSource;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

// Strictly matches Migration 0004-0008 column-level UPDATE grants for authenticated users.
export type MedicalDocumentUpdate = Partial<
  Pick<
    MedicalDocumentInsert,
    | "title"
    | "category"
    | "document_date"
    | "issuing_organization"
    | "issuing_authority"
    | "description"
    | "related_condition_id"
    | "related_allergy_id"
    | "related_medication_id"
    | "related_encounter_id"
    | "related_lab_result_id"
    | "related_measurement_id"
    | "source"
  >
>;

export type MedicalDocumentLinkRow = {
  id: string;
  patient_id: string;
  document_id: string;
  target_type: DocumentLinkTargetType;
  target_id: string;
  relationship_note: string | null;
  created_at: string;
};

export type MedicalDocumentLinkInsert = {
  id?: string;
  patient_id: string;
  document_id: string;
  target_type: DocumentLinkTargetType;
  target_id: string;
  relationship_note?: string | null;
  created_at?: string;
};

export type MedicalDocumentVersionRow = {
  id: string;
  patient_id: string;
  document_id: string;
  version_number: number;
  storage_path: string;
  original_filename: string;
  mime_type: DocumentMimeType;
  file_size: number;
  uploaded_by_user_id: string | null;
  version_notes: string | null;
  is_latest: boolean;
  created_at: string;
};

export type MedicalDocumentVersionInsert = {
  id?: string;
  patient_id: string;
  document_id: string;
  version_number?: number;
  storage_path: string;
  original_filename: string;
  mime_type: DocumentMimeType;
  file_size: number;
  uploaded_by_user_id?: string | null;
  version_notes?: string | null;
  is_latest?: boolean;
  created_at?: string;
};

export type MedicalEncounterRow = {
  id: string;
  patient_id: string;
  encounter_type: EncounterType;
  title: string;
  encounter_date: string;
  encounter_end_date: string | null;
  admission_date: string | null;
  discharge_date: string | null;
  status: EncounterStatus;
  facility_name: string | null;
  department: string | null;
  clinician_name: string | null;
  clinician_specialty: string | null;
  reason_for_visit: string | null;
  chief_complaint: string | null;
  symptoms: string | null;
  clinical_summary: string | null;
  treatment_summary: string | null;
  outcome_notes: string | null;
  follow_up_instructions: string | null;
  follow_up_date: string | null;
  patient_notes: string | null;
  source: RecordSource;
  source_details: string | null;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type MedicalEncounterInsert = {
  id?: string;
  patient_id: string;
  encounter_type: EncounterType;
  title: string;
  encounter_date: string;
  encounter_end_date?: string | null;
  admission_date?: string | null;
  discharge_date?: string | null;
  status?: EncounterStatus;
  facility_name?: string | null;
  department?: string | null;
  clinician_name?: string | null;
  clinician_specialty?: string | null;
  reason_for_visit?: string | null;
  chief_complaint?: string | null;
  symptoms?: string | null;
  clinical_summary?: string | null;
  treatment_summary?: string | null;
  outcome_notes?: string | null;
  follow_up_instructions?: string | null;
  follow_up_date?: string | null;
  patient_notes?: string | null;
  source?: RecordSource;
  source_details?: string | null;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type MedicalEncounterUpdate = Partial<
  Omit<
    MedicalEncounterInsert,
    "id" | "patient_id" | "verified_by" | "verified_at" | "verification_notes" | "created_at" | "updated_at"
  >
>;

export type MedicalEncounterConditionRow = {
  id: string;
  patient_id: string;
  encounter_id: string;
  condition_id: string;
  relationship_type: EncounterConditionRelationshipType;
  clinical_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type MedicalEncounterConditionInsert = {
  id?: string;
  patient_id: string;
  encounter_id: string;
  condition_id: string;
  relationship_type?: EncounterConditionRelationshipType;
  clinical_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type MedicalEncounterConditionUpdate = Partial<
  Pick<MedicalEncounterConditionInsert, "relationship_type" | "clinical_notes">
>;

export type MedicalEncounterMedicationRow = {
  id: string;
  patient_id: string;
  encounter_id: string;
  medication_id: string;
  change_type: EncounterMedicationChangeType;
  dosage_snapshot: string | null;
  frequency_snapshot: string | null;
  route_snapshot: string | null;
  status_snapshot: MedicationStatus | null;
  change_notes: string | null;
  event_at: string;
  event_sequence: number;
  supersedes_event_id: string | null;
  source: RecordSource;
  source_details: string | null;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type MedicalEncounterMedicationInsert = {
  id?: string;
  patient_id: string;
  encounter_id: string;
  medication_id: string;
  change_type: EncounterMedicationChangeType;
  dosage_snapshot?: string | null;
  frequency_snapshot?: string | null;
  route_snapshot?: string | null;
  status_snapshot?: MedicationStatus | null;
  change_notes?: string | null;
  event_at: string;
  event_sequence?: number;
  supersedes_event_id?: string | null;
  source?: RecordSource;
  source_details?: string | null;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type MedicalEncounterMedicationUpdate = never;

export type PatientMeasurementRow = {
  id: string;
  patient_id: string;
  measurement_category: MeasurementCategory;
  measurement_type: MeasurementType;
  measurement_label: string | null;
  numeric_value: number;
  secondary_value: number | null;
  unit: string;
  measured_at: string;
  reference_range_text: string | null;
  reference_range_low: number | null;
  reference_range_high: number | null;
  is_calculated: boolean;
  notes: string | null;
  related_encounter_id: string | null;
  related_document_id: string | null;
  source: RecordSource;
  source_details: string | null;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientMeasurementInsert = {
  id?: string;
  patient_id: string;
  measurement_category: MeasurementCategory;
  measurement_type: MeasurementType;
  measurement_label?: string | null;
  numeric_value: number;
  secondary_value?: number | null;
  unit: string;
  measured_at: string;
  reference_range_text?: string | null;
  reference_range_low?: number | null;
  reference_range_high?: number | null;
  is_calculated?: boolean;
  notes?: string | null;
  related_encounter_id?: string | null;
  related_document_id?: string | null;
  source?: RecordSource;
  source_details?: string | null;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PatientMeasurementUpdate = Partial<
  Pick<
    PatientMeasurementInsert,
    | "measurement_category"
    | "measurement_type"
    | "measurement_label"
    | "numeric_value"
    | "secondary_value"
    | "unit"
    | "measured_at"
    | "reference_range_text"
    | "reference_range_low"
    | "reference_range_high"
    | "is_calculated"
    | "notes"
    | "related_encounter_id"
    | "related_document_id"
    | "source"
    | "source_details"
  >
>;

export type PatientLaboratoryResultRow = {
  id: string;
  patient_id: string;
  test_name: string;
  test_category: LabTestCategory;
  result_type: LabResultType;
  numeric_value: number | null;
  result_text: string | null;
  qualitative_value: LabQualitativeValue | null;
  unit: string | null;
  reference_range_text: string | null;
  reference_range_low: number | null;
  reference_range_high: number | null;
  abnormal_flag: LabAbnormalFlag;
  specimen_type: string | null;
  performing_laboratory: string | null;
  ordering_clinician: string | null;
  test_date: string;
  result_date: string | null;
  clinical_notes: string | null;
  related_encounter_id: string | null;
  related_document_id: string | null;
  source: RecordSource;
  source_details: string | null;
  verification_status: VerificationStatus;
  verified_by: string | null;
  verified_at: string | null;
  verification_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientLaboratoryResultInsert = {
  id?: string;
  patient_id: string;
  test_name: string;
  test_category?: LabTestCategory;
  result_type?: LabResultType;
  numeric_value?: number | null;
  result_text?: string | null;
  qualitative_value?: LabQualitativeValue | null;
  unit?: string | null;
  reference_range_text?: string | null;
  reference_range_low?: number | null;
  reference_range_high?: number | null;
  abnormal_flag?: LabAbnormalFlag;
  specimen_type?: string | null;
  performing_laboratory?: string | null;
  ordering_clinician?: string | null;
  test_date: string;
  result_date?: string | null;
  clinical_notes?: string | null;
  related_encounter_id?: string | null;
  related_document_id?: string | null;
  source?: RecordSource;
  source_details?: string | null;
  verification_status?: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PatientLaboratoryResultUpdate = Partial<
  Pick<
    PatientLaboratoryResultInsert,
    | "test_name"
    | "test_category"
    | "result_type"
    | "numeric_value"
    | "result_text"
    | "qualitative_value"
    | "unit"
    | "reference_range_text"
    | "reference_range_low"
    | "reference_range_high"
    | "abnormal_flag"
    | "specimen_type"
    | "performing_laboratory"
    | "ordering_clinician"
    | "test_date"
    | "result_date"
    | "clinical_notes"
    | "related_encounter_id"
    | "related_document_id"
    | "source"
    | "source_details"
  >
>;

export type MedicalRecordAuditLogRow = {
  id: string;
  patient_id: string;
  entity_type: AuditEntityType;
  entity_id: string;
  event_type: AuditEventType;
  actor_user_id: string | null;
  actor_role: AuditActorRole;
  previous_source: string | null;
  new_source: string | null;
  previous_verification_status: string | null;
  new_verification_status: string | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  change_summary: string;
  occurred_at: string;
};

export type ReminderCategory =
  | "medical_followup"
  | "medication_refill"
  | "laboratory_test"
  | "routine_checkup"
  | "measurement_followup"
  | "other";

export type ReminderStoredStatus =
  | "scheduled"
  | "snoozed"
  | "completed"
  | "cancelled";

export type NotificationChannel = "in_app" | "email" | "push";

export type ReminderDeliveryStatus =
  | "scheduled"
  | "delivered"
  | "acknowledged"
  | "failed"
  | "skipped_quiet_hours"
  | "channel_unconfigured";

export type PatientMedicalReminderRow = {
  id: string;
  patient_id: string;
  category: ReminderCategory;
  title: string;
  description: string | null;
  scheduled_date: string;
  scheduled_time: string | null;
  original_scheduled_date: string;
  timezone: string;
  status: ReminderStoredStatus;
  snoozed_until: string | null;
  notify_days_before: number;
  notify_at_time: string | null;
  related_encounter_id: string | null;
  related_medication_id: string | null;
  related_lab_result_id: string | null;
  related_measurement_id: string | null;
  clinician_or_facility: string | null;
  reschedule_count: number;
  status_notes: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PatientMedicalReminderInsert = {
  id?: string;
  patient_id: string;
  category: ReminderCategory;
  title: string;
  description?: string | null;
  scheduled_date: string;
  scheduled_time?: string | null;
  original_scheduled_date?: string;
  timezone?: string;
  status?: ReminderStoredStatus;
  snoozed_until?: string | null;
  notify_days_before?: number;
  notify_at_time?: string | null;
  related_encounter_id?: string | null;
  related_medication_id?: string | null;
  related_lab_result_id?: string | null;
  related_measurement_id?: string | null;
  clinician_or_facility?: string | null;
  reschedule_count?: number;
  status_notes?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PatientMedicalReminderUpdate = Partial<
  Omit<
    PatientMedicalReminderInsert,
    "id" | "patient_id" | "original_scheduled_date" | "created_at" | "updated_at"
  >
>;

export type PatientNotificationPreferencesRow = {
  patient_id: string;
  in_app_enabled: boolean;
  email_enabled: boolean;
  push_enabled: boolean;
  default_notify_days_before: number;
  default_notify_time: string;
  timezone: string;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  category_preferences: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type PatientNotificationPreferencesInsert = {
  patient_id: string;
  in_app_enabled?: boolean;
  email_enabled?: boolean;
  push_enabled?: boolean;
  default_notify_days_before?: number;
  default_notify_time?: string;
  timezone?: string;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string | null;
  quiet_hours_end?: string | null;
  category_preferences?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
};

export type PatientNotificationPreferencesUpdate = Partial<
  Omit<PatientNotificationPreferencesInsert, "patient_id" | "created_at" | "updated_at">
>;

export type PatientReminderDeliveryRow = {
  id: string;
  patient_id: string;
  reminder_id: string;
  occurrence_key: string;
  channel: NotificationChannel;
  delivery_status: ReminderDeliveryStatus;
  scheduled_for: string;
  delivered_at: string | null;
  acknowledged_at: string | null;
  preview_title: string;
  preview_body: string;
  failure_reason: string | null;
  attempt_count: number;
  created_at: string;
  updated_at: string;
};

export type PatientReminderDeliveryInsert = {
  id?: string;
  patient_id: string;
  reminder_id: string;
  occurrence_key: string;
  channel: NotificationChannel;
  delivery_status?: ReminderDeliveryStatus;
  scheduled_for: string;
  delivered_at?: string | null;
  acknowledged_at?: string | null;
  preview_title: string;
  preview_body: string;
  failure_reason?: string | null;
  attempt_count?: number;
  created_at?: string;
  updated_at?: string;
};

export type PatientReminderDeliveryUpdate = Partial<
  Pick<
    PatientReminderDeliveryInsert,
    "delivery_status" | "delivered_at" | "acknowledged_at" | "failure_reason" | "attempt_count"
  >
>;

export type DocumentProcessingProvider =
  | "google_document_ai"
  | "paddleocr"
  | "pdf_text";

export type DocumentProcessingStatus =
  | "queued"
  | "processing"
  | "succeeded"
  | "failed"
  | "needs_manual_entry";

export type ExtractionCandidateType =
  | "lab_result"
  | "measurement"
  | "medication"
  | "encounter"
  | "condition"
  | "allergy"
  | "document_metadata";

export type ExtractionReviewStatus =
  | "pending_review"
  | "confirmed"
  | "edited_and_confirmed"
  | "rejected"
  | "duplicate_skipped";

export type SuggestedProvenanceSource =
  | "imported_document"
  | "laboratory_report"
  | "hospital_record";

export type ExtractionTargetTable =
  | "patient_laboratory_results"
  | "patient_measurements"
  | "patient_medications"
  | "medical_encounters"
  | "medical_conditions"
  | "patient_allergies"
  | "medical_documents";

export type NormalizedBoundingBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DocumentProcessingJobRow = {
  id: string;
  patient_id: string;
  document_id: string;
  document_version_id: string | null;
  file_sha256: string;
  provider: DocumentProcessingProvider;
  pipeline_version: string;
  status: DocumentProcessingStatus;
  classified_category: DocumentCategory | null;
  classification_confidence: number | null;
  attempt_count: number;
  max_attempts: number;
  last_error_code: string | null;
  last_error_message: string | null;
  idempotency_key: string;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DocumentProcessingJobInsert = {
  id?: string;
  patient_id: string;
  document_id: string;
  document_version_id?: string | null;
  file_sha256: string;
  provider?: DocumentProcessingProvider;
  pipeline_version?: string;
  status?: DocumentProcessingStatus;
  classified_category?: DocumentCategory | null;
  classification_confidence?: number | null;
  attempt_count?: number;
  max_attempts?: number;
  last_error_code?: string | null;
  last_error_message?: string | null;
  idempotency_key: string;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type DocumentProcessingJobUpdate = Partial<
  Pick<
    DocumentProcessingJobInsert,
    | "provider"
    | "status"
    | "classified_category"
    | "classification_confidence"
    | "attempt_count"
    | "last_error_code"
    | "last_error_message"
    | "started_at"
    | "completed_at"
  >
>;

export type DocumentExtractionCandidateRow = {
  id: string;
  patient_id: string;
  job_id: string;
  document_id: string;
  candidate_type: ExtractionCandidateType;
  extracted_payload: Record<string, unknown>;
  source_page_number: number | null;
  source_bounding_box: NormalizedBoundingBox | null;
  source_excerpt: string | null;
  extraction_confidence: number | null;
  uncertainty_reason: string | null;
  suggested_provenance_source: SuggestedProvenanceSource;
  review_status: ExtractionReviewStatus;
  reviewed_at: string | null;
  target_table: ExtractionTargetTable | null;
  target_record_id: string | null;
  target_record_deleted_at: string | null;
  target_record_archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DocumentExtractionCandidateInsert = {
  id?: string;
  patient_id: string;
  job_id: string;
  document_id: string;
  candidate_type: ExtractionCandidateType;
  extracted_payload: Record<string, unknown>;
  source_page_number?: number | null;
  source_bounding_box?: NormalizedBoundingBox | null;
  source_excerpt?: string | null;
  extraction_confidence?: number | null;
  uncertainty_reason?: string | null;
  suggested_provenance_source?: SuggestedProvenanceSource;
  review_status?: ExtractionReviewStatus;
  reviewed_at?: string | null;
  target_table?: ExtractionTargetTable | null;
  target_record_id?: string | null;
  target_record_deleted_at?: string | null;
  target_record_archived_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type DocumentExtractionCandidateUpdate = Partial<
  Pick<
    DocumentExtractionCandidateInsert,
    | "extracted_payload"
    | "review_status"
    | "reviewed_at"
    | "target_table"
    | "target_record_id"
    | "target_record_deleted_at"
    | "target_record_archived_at"
  >
>;

export type Database = {
  public: {
    Tables: {
      patient_profiles: {
        Row: PatientProfileRow;
        Insert: PatientProfileInsert;
        Update: PatientProfileUpdate;
        Relationships: [];
      };
      emergency_contacts: {
        Row: EmergencyContactRow;
        Insert: EmergencyContactInsert;
        Update: EmergencyContactUpdate;
        Relationships: [
          {
            foreignKeyName: "emergency_contacts_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      family_medical_history: {
        Row: FamilyMedicalHistoryRow;
        Insert: FamilyMedicalHistoryInsert;
        Update: FamilyMedicalHistoryUpdate;
        Relationships: [
          {
            foreignKeyName: "family_medical_history_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_conditions: {
        Row: MedicalConditionRow;
        Insert: MedicalConditionInsert;
        Update: MedicalConditionUpdate;
        Relationships: [
          {
            foreignKeyName: "medical_conditions_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_allergies: {
        Row: PatientAllergyRow;
        Insert: PatientAllergyInsert;
        Update: PatientAllergyUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_allergies_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_medications: {
        Row: PatientMedicationRow;
        Insert: PatientMedicationInsert;
        Update: PatientMedicationUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_medications_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_medications_related_condition_id_fkey";
            columns: ["related_condition_id"];
            isOneToOne: false;
            referencedRelation: "medical_conditions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_medications_related_document_id_fkey";
            columns: ["related_document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_documents: {
        Row: MedicalDocumentRow;
        Insert: MedicalDocumentInsert;
        Update: MedicalDocumentUpdate;
        Relationships: [
          {
            foreignKeyName: "medical_documents_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_documents_related_condition_id_fkey";
            columns: ["related_condition_id"];
            isOneToOne: false;
            referencedRelation: "medical_conditions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_documents_related_allergy_id_fkey";
            columns: ["related_allergy_id"];
            isOneToOne: false;
            referencedRelation: "patient_allergies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_documents_related_medication_id_fkey";
            columns: ["related_medication_id"];
            isOneToOne: false;
            referencedRelation: "patient_medications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_documents_related_encounter_id_fkey";
            columns: ["related_encounter_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounters";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_encounters: {
        Row: MedicalEncounterRow;
        Insert: MedicalEncounterInsert;
        Update: MedicalEncounterUpdate;
        Relationships: [
          {
            foreignKeyName: "medical_encounters_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_encounter_conditions: {
        Row: MedicalEncounterConditionRow;
        Insert: MedicalEncounterConditionInsert;
        Update: MedicalEncounterConditionUpdate;
        Relationships: [
          {
            foreignKeyName: "medical_encounter_conditions_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_encounter_conditions_encounter_id_fkey";
            columns: ["encounter_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_encounter_conditions_condition_id_fkey";
            columns: ["condition_id"];
            isOneToOne: false;
            referencedRelation: "medical_conditions";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_encounter_medications: {
        Row: MedicalEncounterMedicationRow;
        Insert: MedicalEncounterMedicationInsert;
        Update: MedicalEncounterMedicationUpdate;
        Relationships: [
          {
            foreignKeyName: "medical_encounter_medications_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_encounter_medications_encounter_id_fkey";
            columns: ["encounter_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_encounter_medications_medication_id_fkey";
            columns: ["medication_id"];
            isOneToOne: false;
            referencedRelation: "patient_medications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_encounter_medications_supersedes_event_id_fkey";
            columns: ["supersedes_event_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounter_medications";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_record_audit_logs: {
        Row: MedicalRecordAuditLogRow;
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "medical_record_audit_logs_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_measurements: {
        Row: PatientMeasurementRow;
        Insert: PatientMeasurementInsert;
        Update: PatientMeasurementUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_measurements_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_measurements_related_encounter_id_fkey";
            columns: ["related_encounter_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_measurements_related_document_id_fkey";
            columns: ["related_document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_laboratory_results: {
        Row: PatientLaboratoryResultRow;
        Insert: PatientLaboratoryResultInsert;
        Update: PatientLaboratoryResultUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_laboratory_results_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_laboratory_results_related_encounter_id_fkey";
            columns: ["related_encounter_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_laboratory_results_related_document_id_fkey";
            columns: ["related_document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_medical_reminders: {
        Row: PatientMedicalReminderRow;
        Insert: PatientMedicalReminderInsert;
        Update: PatientMedicalReminderUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_medical_reminders_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_medical_reminders_related_encounter_id_fkey";
            columns: ["related_encounter_id"];
            isOneToOne: false;
            referencedRelation: "medical_encounters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_medical_reminders_related_medication_id_fkey";
            columns: ["related_medication_id"];
            isOneToOne: false;
            referencedRelation: "patient_medications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_medical_reminders_related_lab_result_id_fkey";
            columns: ["related_lab_result_id"];
            isOneToOne: false;
            referencedRelation: "patient_laboratory_results";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_medical_reminders_related_measurement_id_fkey";
            columns: ["related_measurement_id"];
            isOneToOne: false;
            referencedRelation: "patient_measurements";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_notification_preferences: {
        Row: PatientNotificationPreferencesRow;
        Insert: PatientNotificationPreferencesInsert;
        Update: PatientNotificationPreferencesUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_notification_preferences_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: true;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      patient_reminder_deliveries: {
        Row: PatientReminderDeliveryRow;
        Insert: PatientReminderDeliveryInsert;
        Update: PatientReminderDeliveryUpdate;
        Relationships: [
          {
            foreignKeyName: "patient_reminder_deliveries_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "patient_reminder_deliveries_reminder_id_fkey";
            columns: ["reminder_id"];
            isOneToOne: false;
            referencedRelation: "patient_medical_reminders";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_document_links: {
        Row: MedicalDocumentLinkRow;
        Insert: MedicalDocumentLinkInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "medical_document_links_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_document_links_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      medical_document_versions: {
        Row: MedicalDocumentVersionRow;
        Insert: MedicalDocumentVersionInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "medical_document_versions_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "medical_document_versions_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      document_processing_jobs: {
        Row: DocumentProcessingJobRow;
        Insert: DocumentProcessingJobInsert;
        Update: DocumentProcessingJobUpdate;
        Relationships: [
          {
            foreignKeyName: "document_processing_jobs_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_processing_jobs_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_processing_jobs_document_version_id_fkey";
            columns: ["document_version_id"];
            isOneToOne: false;
            referencedRelation: "medical_document_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      document_extraction_candidates: {
        Row: DocumentExtractionCandidateRow;
        Insert: DocumentExtractionCandidateInsert;
        Update: DocumentExtractionCandidateUpdate;
        Relationships: [
          {
            foreignKeyName: "document_extraction_candidates_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patient_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_extraction_candidates_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "document_processing_jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_extraction_candidates_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "medical_documents";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      confirm_document_extraction_candidate: {
        Args: {
          p_candidate_id: string;
          p_edited_payload?: Record<string, unknown> | null;
        };
        Returns: {
          candidate_id: string;
          review_status: ExtractionReviewStatus;
          target_table: ExtractionTargetTable;
          target_record_id: string;
        }[];
      };
      dismiss_document_extraction_candidate: {
        Args: {
          p_candidate_id: string;
          p_review_status?: "rejected" | "duplicate_skipped";
        };
        Returns: {
          candidate_id: string;
          review_status: "rejected" | "duplicate_skipped";
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
