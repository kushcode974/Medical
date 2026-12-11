"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  medicationCreateSchema,
  medicationStatusChangeSchema,
  medicationUpdateSchema,
} from "@/lib/validations/medications";
import {
  changeMedicationStatus,
  createMedicationEntry,
  deleteMedicationEntry,
  getMedicationAuditHistory,
  updateMedicationEntry,
} from "@/services/medications.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";

export interface MedicationActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export interface MedicationHistoryActionResult {
  status: "success" | "error";
  message?: string;
  items: PatientAuditHistoryItem[];
}

function revalidateMedicationRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/medications");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/documents");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/timeline");
}

function parseMedicationFormPayload(formData: FormData) {
  const sourceValue = String(formData.get("source") ?? "").trim();
  return {
    medicationName: String(formData.get("medicationName") ?? ""),
    genericName: String(formData.get("genericName") ?? ""),
    brandName: String(formData.get("brandName") ?? ""),
    medicationCategory:
      String(formData.get("medicationCategory") ?? "").trim() || "other",
    medicationType:
      String(formData.get("medicationType") ?? "").trim() || "prescription",
    strength: String(formData.get("strength") ?? ""),
    strengthUnit: String(formData.get("strengthUnit") ?? ""),
    dosageAmount: String(formData.get("dosageAmount") ?? ""),
    dosageUnit: String(formData.get("dosageUnit") ?? ""),
    route: String(formData.get("route") ?? ""),
    frequency: String(formData.get("frequency") ?? ""),
    instructions: String(formData.get("instructions") ?? ""),
    administrationNotes: String(formData.get("administrationNotes") ?? ""),
    startDate: String(formData.get("startDate") ?? ""),
    endDate: String(formData.get("endDate") ?? ""),
    adherenceNotes: String(formData.get("adherenceNotes") ?? ""),
    relatedConditionId: String(formData.get("relatedConditionId") ?? ""),
    relatedDocumentId: String(formData.get("relatedDocumentId") ?? ""),
    indication: String(formData.get("indication") ?? ""),
    prescribingClinician: String(formData.get("prescribingClinician") ?? ""),
    prescribingOrganization: String(
      formData.get("prescribingOrganization") ?? ""
    ),
    status: String(formData.get("status") ?? "").trim() || "active",
    discontinuationReason: String(formData.get("discontinuationReason") ?? ""),
    ...(sourceValue.length > 0 ? { source: sourceValue } : {}),
  };
}

export async function createMedicationAction(
  formData: FormData
): Promise<MedicationActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = medicationCreateSchema.safeParse(
    parseMedicationFormPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted medication fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createMedicationEntry(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicationRoutes();
  return {
    status: "success",
    message: "Medication record added to your MedPass registry.",
  };
}

export async function updateMedicationAction(
  medicationId: string,
  formData: FormData
): Promise<MedicationActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = medicationUpdateSchema.safeParse(
    parseMedicationFormPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted medication fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateMedicationEntry(
    supabase,
    patient.id,
    medicationId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicationRoutes();
  return {
    status: "success",
    message: "Medication record updated.",
  };
}

export async function changeMedicationStatusAction(
  medicationId: string,
  formData: FormData
): Promise<MedicationActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = medicationStatusChangeSchema.safeParse({
    status: String(formData.get("status") ?? "").trim(),
    effectiveDate: String(formData.get("effectiveDate") ?? ""),
    endDate: String(formData.get("endDate") ?? ""),
    actionNote: String(formData.get("actionNote") ?? ""),
    discontinuationReason: String(formData.get("discontinuationReason") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the medication lifecycle update fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await changeMedicationStatus(
    supabase,
    patient.id,
    medicationId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicationRoutes();
  return {
    status: "success",
    message: "Medication treatment status updated.",
  };
}

export async function deleteMedicationAction(
  medicationId: string
): Promise<MedicationActionState> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  const result = await deleteMedicationEntry(
    supabase,
    patient.id,
    medicationId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMedicationRoutes();
  return {
    status: "success",
    message: "Medication record removed from your MedPass registry.",
  };
}

export async function loadMedicationHistoryAction(
  medicationId: string
): Promise<MedicationHistoryActionResult> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  const result = await getMedicationAuditHistory(
    supabase,
    patient.id,
    medicationId
  );

  if (!result.ok) {
    return {
      status: "error",
      message: result.error.message,
      items: [],
    };
  }

  return {
    status: "success",
    items: result.data,
  };
}
