"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  medicalConditionSchema,
  updateConditionStatusSchema,
} from "@/lib/validations/onboarding";
import {
  createConditionEntry,
  deleteConditionEntry,
  updateConditionEntry,
  updateConditionStatusEntry,
} from "@/services/medical-history.service";

export interface MedicalHistoryActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

function revalidateMedicalHistoryRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/history");
  revalidatePath("/portal/medications");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/documents");
  revalidatePath("/portal/onboarding");
  revalidatePath("/portal/timeline");
}

function parseConditionFormData(formData: FormData) {
  const sourceValue = String(formData.get("source") ?? "").trim();
  return medicalConditionSchema.safeParse({
    conditionName: String(formData.get("conditionName") ?? ""),
    description: String(formData.get("description") ?? ""),
    medicalCode: String(formData.get("medicalCode") ?? ""),
    category: String(formData.get("category") ?? "").trim() || "other",
    diagnosisDate: String(formData.get("diagnosisDate") ?? ""),
    status: String(formData.get("status") ?? ""),
    severity: String(formData.get("severity") ?? "").trim() || "unknown",
    symptoms: String(formData.get("symptoms") ?? ""),
    diagnosingClinician: String(formData.get("diagnosingClinician") ?? ""),
    healthcareOrganization: String(formData.get("healthcareOrganization") ?? ""),
    treatmentNotes: String(formData.get("treatmentNotes") ?? ""),
    relatedMedicationsSummary: String(
      formData.get("relatedMedicationsSummary") ?? ""
    ),
    relatedEncountersSummary: String(
      formData.get("relatedEncountersSummary") ?? ""
    ),
    ...(sourceValue.length > 0 ? { source: sourceValue } : {}),
  });
}

export async function createMedicalConditionAction(
  formData: FormData
): Promise<MedicalHistoryActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = parseConditionFormData(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted medical condition fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createConditionEntry(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicalHistoryRoutes();
  return {
    status: "success",
    message:
      "Medical condition added to your registry (unverified).",
  };
}

export async function updateMedicalConditionAction(
  conditionId: string,
  formData: FormData
): Promise<MedicalHistoryActionState> {
  const patient = await requireVerifiedPatient();
  if (!conditionId) {
    return { status: "error", message: "Condition identifier is missing." };
  }

  const parsed = parseConditionFormData(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted medical condition fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateConditionEntry(
    supabase,
    patient.id,
    conditionId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicalHistoryRoutes();
  return {
    status: "success",
    message: "Medical condition updated.",
  };
}

export async function updateMedicalConditionStatusAction(
  conditionId: string,
  nextStatus: string
): Promise<MedicalHistoryActionState> {
  const patient = await requireVerifiedPatient();
  if (!conditionId) {
    return { status: "error", message: "Condition identifier is missing." };
  }

  const parsed = updateConditionStatusSchema.safeParse({ status: nextStatus });
  if (!parsed.success) {
    return {
      status: "error",
      message: "Select a valid condition status.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateConditionStatusEntry(
    supabase,
    patient.id,
    conditionId,
    parsed.data.status
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicalHistoryRoutes();
  return {
    status: "success",
    message: "Condition status updated.",
  };
}

export async function deleteMedicalConditionAction(
  conditionId: string
): Promise<MedicalHistoryActionState> {
  const patient = await requireVerifiedPatient();
  if (!conditionId) {
    return { status: "error", message: "Condition identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await deleteConditionEntry(supabase, patient.id, conditionId);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicalHistoryRoutes();
  return {
    status: "success",
    message: "Medical condition removed from your history.",
  };
}
