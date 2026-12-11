"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  allergyDeclarationSchema,
  patientAllergySchema,
  updateAllergyStatusSchema,
} from "@/lib/validations/allergies";
import {
  createAllergyEntry,
  deleteAllergyEntry,
  updateAllergyDeclarationStatus,
  updateAllergyEntry,
  updateAllergyStatusEntry,
} from "@/services/allergies.service";

export interface AllergyActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

function revalidateAllergyRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/allergies");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/documents");
  revalidatePath("/portal/timeline");
}

function parseAllergyFormData(formData: FormData) {
  const sourceValue = String(formData.get("source") ?? "").trim();
  return patientAllergySchema.safeParse({
    allergenName: String(formData.get("allergenName") ?? ""),
    allergenCategory: String(formData.get("allergenCategory") ?? ""),
    reactionType: String(formData.get("reactionType") ?? ""),
    symptoms: String(formData.get("symptoms") ?? ""),
    severity: String(formData.get("severity") ?? "").trim() || "unknown",
    firstReactionDate: String(formData.get("firstReactionDate") ?? ""),
    lastReactionDate: String(formData.get("lastReactionDate") ?? ""),
    status: String(formData.get("status") ?? "").trim() || "active",
    knownTrigger: String(formData.get("knownTrigger") ?? ""),
    notes: String(formData.get("notes") ?? ""),
    ...(sourceValue.length > 0 ? { source: sourceValue } : {}),
  });
}

export async function updateAllergyDeclarationAction(
  statusValue: string
): Promise<AllergyActionState> {
  const patient = await requireVerifiedPatient();

  const parsed = allergyDeclarationSchema.safeParse({ status: statusValue });
  if (!parsed.success) {
    return {
      status: "error",
      message: "Select a valid allergy declaration status.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateAllergyDeclarationStatus(
    supabase,
    patient.id,
    parsed.data.status
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateAllergyRoutes();
  return {
    status: "success",
    message: "Your allergy declaration status has been saved.",
  };
}

export async function createAllergyAction(
  formData: FormData
): Promise<AllergyActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = parseAllergyFormData(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted allergy or reaction fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createAllergyEntry(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateAllergyRoutes();
  return {
    status: "success",
    message: "Allergy or adverse reaction recorded (unverified).",
  };
}

export async function updateAllergyAction(
  allergyId: string,
  formData: FormData
): Promise<AllergyActionState> {
  const patient = await requireVerifiedPatient();
  if (!allergyId) {
    return { status: "error", message: "Allergy record identifier is missing." };
  }

  const parsed = parseAllergyFormData(formData);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted allergy or reaction fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateAllergyEntry(
    supabase,
    patient.id,
    allergyId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateAllergyRoutes();
  return {
    status: "success",
    message: "Allergy or adverse reaction updated.",
  };
}

export async function updateAllergyStatusAction(
  allergyId: string,
  nextStatus: string
): Promise<AllergyActionState> {
  const patient = await requireVerifiedPatient();
  if (!allergyId) {
    return { status: "error", message: "Allergy record identifier is missing." };
  }

  const parsed = updateAllergyStatusSchema.safeParse({ status: nextStatus });
  if (!parsed.success) {
    return {
      status: "error",
      message: "Select a valid allergy status.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateAllergyStatusEntry(
    supabase,
    patient.id,
    allergyId,
    parsed.data.status
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateAllergyRoutes();
  return {
    status: "success",
    message: "Allergy status updated.",
  };
}

export async function deleteAllergyAction(
  allergyId: string
): Promise<AllergyActionState> {
  const patient = await requireVerifiedPatient();
  if (!allergyId) {
    return { status: "error", message: "Allergy record identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await deleteAllergyEntry(supabase, patient.id, allergyId);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateAllergyRoutes();
  return {
    status: "success",
    message: "Allergy or adverse reaction removed from your registry.",
  };
}
