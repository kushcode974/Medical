"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  basicMedicalSchema,
  completeOnboardingSchema,
  emergencyContactSchema,
  familyHistorySchema,
  medicalConditionSchema,
  personalInfoSchema,
} from "@/lib/validations/onboarding";
import {
  addEmergencyContact,
  addFamilyHistoryEntry,
  addMedicalCondition,
  completePatientOnboarding,
  removeEmergencyContact,
  removeFamilyHistoryEntry,
  removeMedicalCondition,
  saveBasicMedicalInfo,
  savePersonalInfo,
  setPrimaryEmergencyContact,
  updateEmergencyContact,
} from "@/services/onboarding.service";

export interface OnboardingActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  savedAt?: number;
}

function revalidatePortalRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/onboarding");
  revalidatePath("/portal/profile");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/history");
  revalidatePath("/portal/emergency-contacts");
  revalidatePath("/portal/timeline");
}

export async function savePersonalInfoAction(
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = personalInfoSchema.safeParse({
    fullLegalName: String(formData.get("fullLegalName") ?? ""),
    preferredName: String(formData.get("preferredName") ?? ""),
    dateOfBirth: String(formData.get("dateOfBirth") ?? ""),
    biologicalSex: String(formData.get("biologicalSex") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted personal information fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await savePersonalInfo(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Personal information saved.",
    savedAt: Date.now(),
  };
}

export async function saveBasicMedicalAction(
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = basicMedicalSchema.safeParse({
    bloodGroup: String(formData.get("bloodGroup") ?? ""),
    heightCm: String(formData.get("heightCm") ?? ""),
    weightKg: String(formData.get("weightKg") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted basic medical fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await saveBasicMedicalInfo(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Basic medical information saved.",
    savedAt: Date.now(),
  };
}

export async function addEmergencyContactAction(
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = emergencyContactSchema.safeParse({
    contactName: String(formData.get("contactName") ?? ""),
    relationship: String(formData.get("relationship") ?? ""),
    phoneNumber: String(formData.get("phoneNumber") ?? ""),
    isPrimary: formData.get("isPrimary") === "on",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted emergency contact fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await addEmergencyContact(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Emergency contact added.",
    savedAt: Date.now(),
  };
}

export async function updateEmergencyContactAction(
  contactId: string,
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();
  if (!contactId) {
    return { status: "error", message: "Contact identifier is missing." };
  }

  const parsed = emergencyContactSchema.safeParse({
    contactName: String(formData.get("contactName") ?? ""),
    relationship: String(formData.get("relationship") ?? ""),
    phoneNumber: String(formData.get("phoneNumber") ?? ""),
    isPrimary: formData.get("isPrimary") === "on",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted emergency contact fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateEmergencyContact(
    supabase,
    patient.id,
    contactId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Emergency contact updated.",
    savedAt: Date.now(),
  };
}

export async function setPrimaryContactAction(
  contactId: string
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();
  if (!contactId) {
    return { status: "error", message: "Contact identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await setPrimaryEmergencyContact(
    supabase,
    patient.id,
    contactId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Primary emergency contact updated.",
    savedAt: Date.now(),
  };
}

export async function removeEmergencyContactAction(
  contactId: string
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();
  if (!contactId) {
    return { status: "error", message: "Contact identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await removeEmergencyContact(supabase, patient.id, contactId);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Emergency contact removed.",
    savedAt: Date.now(),
  };
}

export async function addFamilyHistoryAction(
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = familyHistorySchema.safeParse({
    familyRelationship: String(formData.get("familyRelationship") ?? ""),
    status: String(formData.get("status") ?? ""),
    medicalCondition: String(formData.get("medicalCondition") ?? ""),
    notes: String(formData.get("notes") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted family history fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await addFamilyHistoryEntry(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Family medical history entry added.",
    savedAt: Date.now(),
  };
}

export async function removeFamilyHistoryAction(
  entryId: string
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();
  if (!entryId) {
    return { status: "error", message: "Entry identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await removeFamilyHistoryEntry(supabase, patient.id, entryId);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Family history entry removed.",
    savedAt: Date.now(),
  };
}

export async function addMedicalConditionAction(
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = medicalConditionSchema.safeParse({
    conditionName: String(formData.get("conditionName") ?? ""),
    description: String(formData.get("description") ?? ""),
    diagnosisDate: String(formData.get("diagnosisDate") ?? ""),
    status: String(formData.get("status") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted condition fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await addMedicalCondition(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Condition recorded as patient-reported (unverified).",
    savedAt: Date.now(),
  };
}

export async function removeMedicalConditionAction(
  conditionId: string
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();
  if (!conditionId) {
    return { status: "error", message: "Condition identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await removeMedicalCondition(
    supabase,
    patient.id,
    conditionId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  return {
    status: "success",
    message: "Medical condition removed.",
    savedAt: Date.now(),
  };
}

export async function completeOnboardingAction(
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = completeOnboardingSchema.safeParse({
    confirmAccuracy: formData.get("confirmAccuracy") === "on",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please confirm the acknowledgement statement below.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await completePatientOnboarding(supabase, patient.id);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidatePortalRoutes();
  redirect("/portal?notice=onboarding_completed");
}
