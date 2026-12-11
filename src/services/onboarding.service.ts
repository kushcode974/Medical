import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import type {
  BasicMedicalInput,
  EmergencyContactInput,
  FamilyHistoryInput,
  MedicalConditionInput,
  PersonalInfoInput,
} from "@/lib/validations/onboarding";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type {
  Database,
  EmergencyContactRow,
  FamilyMedicalHistoryRow,
  MedicalConditionRow,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

const uuidSchema = z.string().uuid("Invalid identifier format.");

type PatientOwnedDeletableTable =
  | "emergency_contacts"
  | "family_medical_history"
  | "medical_conditions";

async function deletePatientOwnedRecord(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  table: PatientOwnedDeletableTable,
  recordId: string,
  missingMessage: string
): Promise<DbResult<{ deletedId: string }>> {
  const parsedId = uuidSchema.safeParse(recordId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: "The requested record identifier is not valid.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: deletedRows, error } = await supabase
      .from(table)
      .delete()
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .select("id");

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    if (!deletedRows || deletedRows.length === 0) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: missingMessage,
        },
      };
    }

    return { ok: true, data: { deletedId: parsedId.data } };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export interface OnboardingBundle {
  profile: PatientProfileRow;
  emergencyContacts: EmergencyContactRow[];
  familyHistory: FamilyMedicalHistoryRow[];
  medicalConditions: MedicalConditionRow[];
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function determineResumeStep(bundle: OnboardingBundle): number {
  const { profile, emergencyContacts } = bundle;
  if (
    !profile.full_legal_name ||
    !profile.date_of_birth ||
    !profile.biological_sex
  ) {
    return 1;
  }
  if (
    !profile.blood_group ||
    profile.height_cm === null ||
    profile.weight_kg === null
  ) {
    return 2;
  }
  if (emergencyContacts.length === 0) {
    return 3;
  }
  if (profile.onboarding_completed) {
    return 6;
  }
  return 4;
}

/**
 * Loads the complete onboarding state for a verified user without exposing any other patient's data.
 */
export async function getOnboardingBundle(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<OnboardingBundle>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [contactsRes, familyRes, conditionsRes] = await Promise.all([
      supabase
        .from("emergency_contacts")
        .select("*")
        .eq("patient_id", profile.id)
        .order("is_secondary", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("family_medical_history")
        .select("*")
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("medical_conditions")
        .select("*")
        .eq("patient_id", profile.id)
        .order("created_at", { ascending: true }),
    ]);

    const firstError =
      contactsRes.error ?? familyRes.error ?? conditionsRes.error;
    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    return {
      ok: true,
      data: {
        profile,
        emergencyContacts: contactsRes.data ?? [],
        familyHistory: familyRes.data ?? [],
        medicalConditions: conditionsRes.data ?? [],
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function savePersonalInfo(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: PersonalInfoInput
): Promise<DbResult<PatientProfileRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const existing = profileResult.data;

  try {
    const { data, error } = await supabase
      .from("patient_profiles")
      .update({
        full_legal_name: input.fullLegalName,
        preferred_name: input.preferredName,
        date_of_birth: input.dateOfBirth,
        biological_sex: input.biologicalSex,
        onboarding_status: existing.onboarding_completed
          ? "completed"
          : "in_progress",
      })
      .eq("user_id", verifiedUserId)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function saveBasicMedicalInfo(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: BasicMedicalInput
): Promise<DbResult<PatientProfileRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const existing = profileResult.data;

  try {
    const { data, error } = await supabase
      .from("patient_profiles")
      .update({
        blood_group: input.bloodGroup,
        height_cm: input.heightCm,
        weight_kg: input.weightKg,
        measurements_recorded_at: getTodayIsoDate(),
        measurements_source: "patient_reported",
        measurements_verification_status: "unverified",
        measurements_verified_by: null,
        measurements_verified_at: null,
        measurements_verification_notes: null,
        onboarding_status: existing.onboarding_completed
          ? "completed"
          : "in_progress",
      })
      .eq("user_id", verifiedUserId)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function addEmergencyContact(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: EmergencyContactInput
): Promise<DbResult<EmergencyContactRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existingContacts, error: listErr } = await supabase
      .from("emergency_contacts")
      .select("id, contact_name, phone_number, is_secondary")
      .eq("patient_id", profile.id);

    if (listErr) {
      return { ok: false, error: mapDatabaseError(listErr) };
    }

    const normalizedName = input.contactName.toLowerCase();
    const normalizedPhone = input.phoneNumber.replace(/\D/g, "");
    const isDuplicate = (existingContacts ?? []).some(
      (c) =>
        c.contact_name.trim().toLowerCase() === normalizedName &&
        c.phone_number.replace(/\D/g, "") === normalizedPhone
    );

    if (isDuplicate) {
      return {
        ok: false,
        error: {
          code: "duplicate_record",
          message:
            "A contact with this name and phone number is already listed.",
        },
      };
    }

    const shouldBePrimary =
      input.isPrimary || (existingContacts?.length ?? 0) === 0;

    if (shouldBePrimary && (existingContacts?.length ?? 0) > 0) {
      const { error: demoteErr } = await supabase
        .from("emergency_contacts")
        .update({ is_secondary: true })
        .eq("patient_id", profile.id)
        .eq("is_secondary", false);

      if (demoteErr) {
        return { ok: false, error: mapDatabaseError(demoteErr) };
      }
    }

    const { data, error } = await supabase
      .from("emergency_contacts")
      .insert({
        patient_id: profile.id,
        contact_name: input.contactName,
        relationship: input.relationship,
        phone_number: input.phoneNumber,
        is_secondary: !shouldBePrimary,
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    if (profile.onboarding_status === "not_started") {
      await supabase
        .from("patient_profiles")
        .update({ onboarding_status: "in_progress" })
        .eq("user_id", verifiedUserId);
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function setPrimaryEmergencyContact(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  contactId: string
): Promise<DbResult<EmergencyContactRow>> {
  const parsedId = uuidSchema.safeParse(contactId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: "The requested emergency contact identifier is not valid.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: target, error: findErr } = await supabase
      .from("emergency_contacts")
      .select("id")
      .eq("id", contactId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (findErr) {
      return { ok: false, error: mapDatabaseError(findErr) };
    }

    if (!target) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Emergency contact not found.",
        },
      };
    }

    const { error: demoteErr } = await supabase
      .from("emergency_contacts")
      .update({ is_secondary: true })
      .eq("patient_id", profile.id)
      .neq("id", contactId);

    if (demoteErr) {
      return { ok: false, error: mapDatabaseError(demoteErr) };
    }

    const { data, error } = await supabase
      .from("emergency_contacts")
      .update({ is_secondary: false })
      .eq("id", contactId)
      .eq("patient_id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateEmergencyContact(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  contactId: string,
  input: EmergencyContactInput
): Promise<DbResult<EmergencyContactRow>> {
  const parsedId = uuidSchema.safeParse(contactId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message: "The requested emergency contact identifier is not valid.",
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existingContacts, error: listErr } = await supabase
      .from("emergency_contacts")
      .select("id, contact_name, phone_number, is_secondary")
      .eq("patient_id", profile.id);

    if (listErr) {
      return { ok: false, error: mapDatabaseError(listErr) };
    }

    const target = (existingContacts ?? []).find((c) => c.id === parsedId.data);
    if (!target) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Emergency contact not found.",
        },
      };
    }

    const normalizedName = input.contactName.toLowerCase();
    const normalizedPhone = input.phoneNumber.replace(/\D/g, "");
    const isDuplicate = (existingContacts ?? []).some(
      (c) =>
        c.id !== parsedId.data &&
        c.contact_name.trim().toLowerCase() === normalizedName &&
        c.phone_number.replace(/\D/g, "") === normalizedPhone
    );

    if (isDuplicate) {
      return {
        ok: false,
        error: {
          code: "duplicate_record",
          message:
            "Another contact with this name and phone number is already listed.",
        },
      };
    }

    if (input.isPrimary) {
      const { error: demoteErr } = await supabase
        .from("emergency_contacts")
        .update({ is_secondary: true })
        .eq("patient_id", profile.id)
        .neq("id", parsedId.data);

      if (demoteErr) {
        return { ok: false, error: mapDatabaseError(demoteErr) };
      }
    }

    const { data, error } = await supabase
      .from("emergency_contacts")
      .update({
        contact_name: input.contactName,
        relationship: input.relationship,
        phone_number: input.phoneNumber,
        is_secondary: !input.isPrimary,
      })
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function removeEmergencyContact(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  contactId: string
): Promise<DbResult<{ deletedId: string }>> {
  return deletePatientOwnedRecord(
    supabase,
    verifiedUserId,
    "emergency_contacts",
    contactId,
    "Emergency contact record not found."
  );
}

export async function addFamilyHistoryEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: FamilyHistoryInput
): Promise<DbResult<FamilyMedicalHistoryRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data, error } = await supabase
      .from("family_medical_history")
      .insert({
        patient_id: profile.id,
        family_relationship: input.familyRelationship,
        medical_condition: input.medicalCondition,
        status: input.status,
        notes: input.notes,
        source: "patient_reported",
        verification_status: "unverified",
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function removeFamilyHistoryEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  entryId: string
): Promise<DbResult<{ deletedId: string }>> {
  return deletePatientOwnedRecord(
    supabase,
    verifiedUserId,
    "family_medical_history",
    entryId,
    "Family medical history entry not found."
  );
}

export async function addMedicalCondition(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: MedicalConditionInput
): Promise<DbResult<MedicalConditionRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    // Server strictly enforces patient_reported + unverified regardless of client inputs.
    const { data, error } = await supabase
      .from("medical_conditions")
      .insert({
        patient_id: profile.id,
        condition_name: input.conditionName,
        description: input.description,
        diagnosis_date: input.diagnosisDate,
        status: input.status,
        source: "patient_reported",
        verification_status: "unverified",
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function removeMedicalCondition(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  conditionId: string
): Promise<DbResult<{ deletedId: string }>> {
  return deletePatientOwnedRecord(
    supabase,
    verifiedUserId,
    "medical_conditions",
    conditionId,
    "Medical condition record not found."
  );
}

/**
 * Verifies all required onboarding sections exist in PostgreSQL before marking onboarding complete.
 */
export async function completePatientOnboarding(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<PatientProfileRow>> {
  const bundleResult = await getOnboardingBundle(supabase, verifiedUserId);
  if (!bundleResult.ok) {
    return bundleResult;
  }

  const { profile, emergencyContacts } = bundleResult.data;

  if (
    !profile.full_legal_name ||
    !profile.date_of_birth ||
    !profile.biological_sex
  ) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          "Please complete Step 1 (Personal Information) before finishing onboarding.",
      },
    };
  }

  if (
    !profile.blood_group ||
    profile.height_cm === null ||
    profile.weight_kg === null
  ) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          "Please complete Step 2 (Basic Medical Information) before finishing onboarding.",
      },
    };
  }

  if (emergencyContacts.length === 0) {
    return {
      ok: false,
      error: {
        code: "constraint_violation",
        message:
          "Please add at least one emergency contact in Step 3 before finishing onboarding.",
      },
    };
  }

  try {
    const { data, error } = await supabase
      .from("patient_profiles")
      .update({
        onboarding_status: "completed",
        onboarding_completed: true,
        onboarding_completed_at:
          profile.onboarding_completed_at ?? new Date().toISOString(),
      })
      .eq("user_id", verifiedUserId)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
