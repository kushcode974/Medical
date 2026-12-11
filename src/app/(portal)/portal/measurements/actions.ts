"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  measurementCreateSchema,
  measurementUpdateSchema,
} from "@/lib/validations/measurements";
import {
  createMeasurementEntry,
  deleteMeasurementEntry,
  getMeasurementAuditHistory,
  updateMeasurementEntry,
} from "@/services/measurements.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";

export interface MeasurementActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export interface MeasurementHistoryActionResult {
  status: "success" | "error";
  message?: string;
  items: PatientAuditHistoryItem[];
}

function revalidateMeasurementRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/measurements");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/documents");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/timeline");
}

function parseMeasurementPayload(formData: FormData) {
  const sourceValue = String(formData.get("source") ?? "").trim();
  const categoryValue = String(formData.get("measurementCategory") ?? "").trim();
  const isCalculatedRaw = String(formData.get("isCalculated") ?? "").trim();

  return {
    ...(categoryValue ? { measurementCategory: categoryValue } : {}),
    measurementType: String(formData.get("measurementType") ?? "").trim(),
    measurementLabel: String(formData.get("measurementLabel") ?? ""),
    numericValue: String(formData.get("numericValue") ?? ""),
    secondaryValue: String(formData.get("secondaryValue") ?? ""),
    unit: String(formData.get("unit") ?? ""),
    measuredAt: String(formData.get("measuredAt") ?? ""),
    referenceRangeText: String(formData.get("referenceRangeText") ?? ""),
    referenceRangeLow: String(formData.get("referenceRangeLow") ?? ""),
    referenceRangeHigh: String(formData.get("referenceRangeHigh") ?? ""),
    isCalculated: isCalculatedRaw === "true",
    notes: String(formData.get("notes") ?? ""),
    relatedEncounterId: String(formData.get("relatedEncounterId") ?? ""),
    relatedDocumentId: String(formData.get("relatedDocumentId") ?? ""),
    ...(sourceValue ? { source: sourceValue } : {}),
    sourceDetails: String(formData.get("sourceDetails") ?? ""),
  };
}

export async function createMeasurementAction(
  formData: FormData
): Promise<MeasurementActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = measurementCreateSchema.safeParse(
    parseMeasurementPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted measurement fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createMeasurementEntry(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMeasurementRoutes();
  return {
    status: "success",
    message: "Measurement recorded in your MedPass history.",
  };
}

export async function updateMeasurementAction(
  measurementId: string,
  formData: FormData
): Promise<MeasurementActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = measurementUpdateSchema.safeParse(
    parseMeasurementPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted measurement fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateMeasurementEntry(
    supabase,
    patient.id,
    measurementId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMeasurementRoutes();
  return {
    status: "success",
    message: "Measurement updated with previous values preserved in audit history.",
  };
}

export async function deleteMeasurementAction(
  measurementId: string
): Promise<MeasurementActionState> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  const result = await deleteMeasurementEntry(
    supabase,
    patient.id,
    measurementId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateMeasurementRoutes();
  return {
    status: "success",
    message: "Measurement entry removed from your active list.",
  };
}

export async function loadMeasurementAuditAction(
  measurementId?: string
): Promise<MeasurementHistoryActionResult> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();

  const result = await getMeasurementAuditHistory(
    supabase,
    patient.id,
    measurementId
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
