import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  normalizeRecordSource,
  normalizeVerificationStatus,
} from "@/lib/provenance/provenance";
import {
  formatMedicationRegimenSummary,
  isCurrentMedicationStatus,
} from "@/lib/utils/format";
import {
  evaluateAllergyDeclarationConflict,
  type AllergyDeclarationConflict,
} from "@/services/allergies.service";
import { calculateAgeYears } from "@/services/health-passport.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type {
  AllergyDeclarationStatus,
  AllergyReactionType,
  AllergySeverity,
  AllergyStatus,
  BiologicalSex,
  BloodGroup,
  ConditionSeverity,
  ConditionStatus,
  Database,
  EmergencyContactRow,
  MedicationStatus,
  RecordSource,
  VerificationStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface EmergencyCardIdentity {
  fullLegalName: string | null;
  preferredName: string | null;
  displayName: string;
  dateOfBirth: string | null;
  ageYears: number | null;
  biologicalSex: BiologicalSex | null;
  bloodGroup: BloodGroup | null;
  onboardingCompleted: boolean;
  profileUpdatedAt: string;
}

export interface EmergencyCardAllergyItem {
  id: string;
  allergenName: string;
  severity: AllergySeverity;
  status: AllergyStatus;
  reactionType: AllergyReactionType;
  symptoms: string | null;
  knownTrigger: string | null;
  notes: string | null;
  source: RecordSource;
  verificationStatus: VerificationStatus;
}

export interface EmergencyCardConditionItem {
  id: string;
  conditionName: string;
  status: ConditionStatus;
  severity: ConditionSeverity;
  diagnosisDate: string | null;
  treatmentNotes: string | null;
  source: RecordSource;
  verificationStatus: VerificationStatus;
}

export interface EmergencyCardMedicationItem {
  id: string;
  medicationName: string;
  regimenSummary: string | null;
  status: MedicationStatus;
  instructions: string | null;
  administrationNotes: string | null;
  source: RecordSource;
  verificationStatus: VerificationStatus;
}

export interface EmergencyCardContactItem {
  id: string;
  contactName: string;
  relationship: string;
  phoneNumber: string;
  telHref: string | null;
  isSecondary: boolean;
}

export interface EmergencyCardInstructionItem {
  id: string;
  label: string;
  text: string;
  source: RecordSource;
  verificationStatus: VerificationStatus;
}

export interface EmergencyCardVerificationSummary {
  verifiedCount: number;
  unverifiedCount: number;
  patientReportedCount: number;
  clinicianReportedCount: number;
  totalClinicalRecords: number;
}

export interface EmergencyCardData {
  identity: EmergencyCardIdentity;
  allergyDeclarationStatus: AllergyDeclarationStatus;
  allergyDeclarationConflict: AllergyDeclarationConflict;
  allergies: EmergencyCardAllergyItem[];
  conditions: EmergencyCardConditionItem[];
  medications: EmergencyCardMedicationItem[];
  emergencyContacts: EmergencyCardContactItem[];
  instructions: EmergencyCardInstructionItem[];
  verificationSummary: EmergencyCardVerificationSummary;
  generatedAt: string;
}

const ALLERGY_SEVERITY_RANK: Record<AllergySeverity, number> = {
  life_threatening: 0,
  severe: 1,
  moderate: 2,
  mild: 3,
  unknown: 4,
};

const CONDITION_STATUS_RANK: Record<ConditionStatus, number> = {
  active: 0,
  under_investigation: 1,
  monitoring: 2,
  remission: 3,
  historical: 4,
  resolved: 5,
  unknown: 6,
};

const CONDITION_SEVERITY_RANK: Record<ConditionSeverity, number> = {
  critical: 0,
  severe: 1,
  moderate: 2,
  mild: 3,
  unknown: 4,
};

/**
 * Normalizes a stored phone string into a safe tel: URI without exposing non-dialable characters.
 */
export function buildSafeTelHref(phoneNumber: string | null | undefined): string | null {
  if (!phoneNumber) return null;
  const trimmed = phoneNumber.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15) {
    return null;
  }
  return `tel:${hasPlus ? "+" : ""}${digits}`;
}

/**
 * Retrieves the authenticated patient's Emergency Card payload from existing MedPass tables.
 * Enforces ownership strictly through verifiedUserId and Supabase RLS without creating duplicate records.
 */
export async function getEmergencyCardData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  now: Date = new Date()
): Promise<DbResult<EmergencyCardData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [contactsRes, allergiesRes, conditionsRes, medicationsRes] =
      await Promise.all([
        supabase
          .from("emergency_contacts")
          .select("*")
          .eq("patient_id", profile.id)
          .order("is_secondary", { ascending: true })
          .order("created_at", { ascending: true }),
        supabase
          .from("patient_allergies")
          .select(
            "id, allergen_name, severity, status, reaction_type, symptoms, known_trigger, notes, source, verification_status, updated_at"
          )
          .eq("patient_id", profile.id)
          .order("updated_at", { ascending: false }),
        supabase
          .from("medical_conditions")
          .select(
            "id, condition_name, status, severity, diagnosis_date, treatment_notes, source, verification_status, updated_at"
          )
          .eq("patient_id", profile.id)
          .order("updated_at", { ascending: false }),
        supabase
          .from("patient_medications")
          .select(
            "id, medication_name, strength, strength_unit, dosage_amount, dosage_unit, route, frequency, instructions, administration_notes, status, source, verification_status, updated_at"
          )
          .eq("patient_id", profile.id)
          .order("updated_at", { ascending: false }),
      ]);

    const firstError =
      contactsRes.error ??
      allergiesRes.error ??
      conditionsRes.error ??
      medicationsRes.error;

    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    const rawContacts = (contactsRes.data ?? []) as EmergencyContactRow[];
    const rawAllergies = allergiesRes.data ?? [];
    const rawConditions = conditionsRes.data ?? [];
    const rawMedications = medicationsRes.data ?? [];

    const allergyDeclarationConflict = evaluateAllergyDeclarationConflict(
      profile.allergy_declaration_status,
      rawAllergies
    );

    const allergies: EmergencyCardAllergyItem[] = rawAllergies
      .filter((item) => item.status !== "resolved")
      .sort((a, b) => {
        const aActive = a.status === "active" ? 0 : 1;
        const bActive = b.status === "active" ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        const sevDiff =
          (ALLERGY_SEVERITY_RANK[a.severity] ?? 9) -
          (ALLERGY_SEVERITY_RANK[b.severity] ?? 9);
        if (sevDiff !== 0) return sevDiff;
        return a.allergen_name.localeCompare(b.allergen_name);
      })
      .map((item) => ({
        id: item.id,
        allergenName: item.allergen_name,
        severity: item.severity,
        status: item.status,
        reactionType: item.reaction_type,
        symptoms: item.symptoms,
        knownTrigger: item.known_trigger,
        notes: item.notes,
        source: normalizeRecordSource(item.source),
        verificationStatus: normalizeVerificationStatus(
          item.verification_status
        ),
      }));

    const importantConditionsRaw = rawConditions.filter(
      (c) => c.status !== "resolved"
    );

    const conditions: EmergencyCardConditionItem[] = [...importantConditionsRaw]
      .sort((a, b) => {
        const statusDiff =
          (CONDITION_STATUS_RANK[a.status] ?? 9) -
          (CONDITION_STATUS_RANK[b.status] ?? 9);
        if (statusDiff !== 0) return statusDiff;
        const sevDiff =
          (CONDITION_SEVERITY_RANK[a.severity] ?? 9) -
          (CONDITION_SEVERITY_RANK[b.severity] ?? 9);
        if (sevDiff !== 0) return sevDiff;
        return a.condition_name.localeCompare(b.condition_name);
      })
      .map((item) => ({
        id: item.id,
        conditionName: item.condition_name,
        status: item.status,
        severity: item.severity,
        diagnosisDate: item.diagnosis_date,
        treatmentNotes: item.treatment_notes,
        source: normalizeRecordSource(item.source),
        verificationStatus: normalizeVerificationStatus(
          item.verification_status
        ),
      }));

    const medications: EmergencyCardMedicationItem[] = rawMedications
      .filter((m) => isCurrentMedicationStatus(m.status))
      .sort((a, b) => a.medication_name.localeCompare(b.medication_name))
      .map((item) => ({
        id: item.id,
        medicationName: item.medication_name,
        regimenSummary: formatMedicationRegimenSummary({
          strength: item.strength,
          strengthUnit: item.strength_unit,
          dosageAmount: item.dosage_amount,
          dosageUnit: item.dosage_unit,
          frequency: item.frequency,
          route: item.route,
        }),
        status: item.status,
        instructions: item.instructions,
        administrationNotes: item.administration_notes,
        source: normalizeRecordSource(item.source),
        verificationStatus: normalizeVerificationStatus(
          item.verification_status
        ),
      }));

    const emergencyContacts: EmergencyCardContactItem[] = rawContacts.map(
      (contact) => ({
        id: contact.id,
        contactName: contact.contact_name,
        relationship: contact.relationship,
        phoneNumber: contact.phone_number,
        telHref: buildSafeTelHref(contact.phone_number),
        isSecondary: contact.is_secondary,
      })
    );

    const instructions: EmergencyCardInstructionItem[] = [];
    for (const allergy of allergies) {
      if (allergy.notes && allergy.notes.trim().length > 0) {
        instructions.push({
          id: `allergy-${allergy.id}`,
          label: `Allergy note (${allergy.allergenName})`,
          text: allergy.notes.trim(),
          source: allergy.source,
          verificationStatus: allergy.verificationStatus,
        });
      }
    }
    for (const condition of conditions) {
      if (condition.treatmentNotes && condition.treatmentNotes.trim().length > 0) {
        instructions.push({
          id: `condition-${condition.id}`,
          label: `Condition note (${condition.conditionName})`,
          text: condition.treatmentNotes.trim(),
          source: condition.source,
          verificationStatus: condition.verificationStatus,
        });
      }
    }
    for (const med of medications) {
      const noteText =
        med.administrationNotes?.trim() || med.instructions?.trim() || "";
      if (noteText.length > 0) {
        instructions.push({
          id: `med-${med.id}`,
          label: `Medication note (${med.medicationName})`,
          text: noteText,
          source: med.source,
          verificationStatus: med.verificationStatus,
        });
      }
    }

    const provenanceItems: Array<{
      source: RecordSource;
      verificationStatus: VerificationStatus;
    }> = [
      ...allergies.map((a) => ({
        source: a.source,
        verificationStatus: a.verificationStatus,
      })),
      ...conditions.map((c) => ({
        source: c.source,
        verificationStatus: c.verificationStatus,
      })),
      ...medications.map((m) => ({
        source: m.source,
        verificationStatus: m.verificationStatus,
      })),
    ];

    const verificationSummary: EmergencyCardVerificationSummary = {
      verifiedCount: provenanceItems.filter(
        (p) => p.verificationStatus === "verified"
      ).length,
      unverifiedCount: provenanceItems.filter(
        (p) => p.verificationStatus !== "verified"
      ).length,
      patientReportedCount: provenanceItems.filter(
        (p) => p.source === "patient_reported"
      ).length,
      clinicianReportedCount: provenanceItems.filter(
        (p) => p.source === "clinician_reported" || p.source === "hospital_record"
      ).length,
      totalClinicalRecords: provenanceItems.length,
    };

    const displayName =
      profile.full_legal_name?.trim() ||
      profile.preferred_name?.trim() ||
      "Not provided";

    return {
      ok: true,
      data: {
        identity: {
          fullLegalName: profile.full_legal_name,
          preferredName: profile.preferred_name,
          displayName,
          dateOfBirth: profile.date_of_birth,
          ageYears: calculateAgeYears(profile.date_of_birth, now),
          biologicalSex: profile.biological_sex,
          bloodGroup: profile.blood_group,
          onboardingCompleted: profile.onboarding_completed,
          profileUpdatedAt: profile.updated_at,
        },
        allergyDeclarationStatus: profile.allergy_declaration_status,
        allergyDeclarationConflict,
        allergies,
        conditions,
        medications,
        emergencyContacts,
        instructions: instructions.slice(0, 6),
        verificationSummary,
        generatedAt: now.toISOString(),
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
