"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  laboratoryResultCreateSchema,
  laboratoryResultUpdateSchema,
} from "@/lib/validations/laboratory";
import {
  createLaboratoryResultEntry,
  deleteLaboratoryResultEntry,
  getLaboratoryAuditHistory,
  updateLaboratoryResultEntry,
} from "@/services/laboratory.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";

export interface LaboratoryActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export interface LaboratoryHistoryActionResult {
  status: "success" | "error";
  message?: string;
  items: PatientAuditHistoryItem[];
}

function revalidateLaboratoryRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/laboratory");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/documents");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/timeline");
}

function parseLabPayload(formData: FormData) {
  const sourceValue = String(formData.get("source") ?? "").trim();

  return {
    testName: String(formData.get("testName") ?? ""),
    testCategory: String(formData.get("testCategory") ?? "").trim() || "other",
    resultType: String(formData.get("resultType") ?? "").trim() || "numeric",
    numericValue: String(formData.get("numericValue") ?? ""),
    resultText: String(formData.get("resultText") ?? ""),
    qualitativeValue: String(formData.get("qualitativeValue") ?? ""),
    unit: String(formData.get("unit") ?? ""),
    referenceRangeText: String(formData.get("referenceRangeText") ?? ""),
    referenceRangeLow: String(formData.get("referenceRangeLow") ?? ""),
    referenceRangeHigh: String(formData.get("referenceRangeHigh") ?? ""),
    abnormalFlag:
      String(formData.get("abnormalFlag") ?? "").trim() || "not_specified",
    specimenType: String(formData.get("specimenType") ?? ""),
    performingLaboratory: String(formData.get("performingLaboratory") ?? ""),
    orderingClinician: String(formData.get("orderingClinician") ?? ""),
    testDate: String(formData.get("testDate") ?? ""),
    resultDate: String(formData.get("resultDate") ?? ""),
    clinicalNotes: String(formData.get("clinicalNotes") ?? ""),
    relatedEncounterId: String(formData.get("relatedEncounterId") ?? ""),
    relatedDocumentId: String(formData.get("relatedDocumentId") ?? ""),
    ...(sourceValue ? { source: sourceValue } : {}),
    sourceDetails: String(formData.get("sourceDetails") ?? ""),
  };
}

export async function createLaboratoryResultAction(
  formData: FormData
): Promise<LaboratoryActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = laboratoryResultCreateSchema.safeParse(
    parseLabPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted laboratory result fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createLaboratoryResultEntry(
    supabase,
    patient.id,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateLaboratoryRoutes();
  return {
    status: "success",
    message: "Laboratory result recorded in your MedPass history.",
  };
}

export async function updateLaboratoryResultAction(
  resultId: string,
  formData: FormData
): Promise<LaboratoryActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = laboratoryResultUpdateSchema.safeParse(
    parseLabPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted laboratory result fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateLaboratoryResultEntry(
    supabase,
    patient.id,
    resultId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateLaboratoryRoutes();
  return {
    status: "success",
    message:
      "Laboratory result updated with previous values preserved in audit history.",
  };
}

export async function deleteLaboratoryResultAction(
  resultId: string
): Promise<LaboratoryActionState> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  const result = await deleteLaboratoryResultEntry(
    supabase,
    patient.id,
    resultId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateLaboratoryRoutes();
  return {
    status: "success",
    message: "Laboratory result removed from your active list.",
  };
}

export async function loadLaboratoryAuditAction(
  resultId?: string
): Promise<LaboratoryHistoryActionResult> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  const result = await getLaboratoryAuditHistory(
    supabase,
    patient.id,
    resultId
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
