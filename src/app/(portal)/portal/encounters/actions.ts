"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  encounterConditionLinkSchema,
  encounterCreateSchema,
  encounterMedicationCorrectionSchema,
  encounterMedicationEventCreateSchema,
  encounterUpdateSchema,
  ENCOUNTER_CONDITION_RELATIONSHIP_TYPES,
} from "@/lib/validations/encounters";
import {
  correctEncounterMedicationEvent,
  createEncounterEntry,
  createEncounterMedicationEvent,
  deleteUnlinkedEncounterEntry,
  getEncounterAuditHistory,
  linkConditionToEncounter,
  transitionEncounterStatus,
  unlinkConditionFromEncounter,
  updateEncounterConditionLink,
  updateEncounterEntry,
} from "@/services/encounters.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type { EncounterConditionRelationshipType } from "@/types/database";

export interface EncounterActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  recordId?: string;
}

export interface EncounterHistoryActionResult {
  status: "success" | "error";
  message?: string;
  items: PatientAuditHistoryItem[];
}

function revalidateEncounterRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/medications");
  revalidatePath("/portal/measurements");
  revalidatePath("/portal/laboratory");
  revalidatePath("/portal/documents");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/timeline");
}

function parseEncounterFormPayload(formData: FormData) {
  const sourceValue = String(formData.get("source") ?? "").trim();
  return {
    encounterType:
      String(formData.get("encounterType") ?? "").trim() || "clinic_consultation",
    title: String(formData.get("title") ?? ""),
    encounterDate: String(formData.get("encounterDate") ?? ""),
    encounterEndDate: String(formData.get("encounterEndDate") ?? ""),
    admissionDate: String(formData.get("admissionDate") ?? ""),
    dischargeDate: String(formData.get("dischargeDate") ?? ""),
    status: String(formData.get("status") ?? "").trim() || "completed",
    facilityName: String(formData.get("facilityName") ?? ""),
    department: String(formData.get("department") ?? ""),
    clinicianName: String(formData.get("clinicianName") ?? ""),
    clinicianSpecialty: String(formData.get("clinicianSpecialty") ?? ""),
    reasonForVisit: String(formData.get("reasonForVisit") ?? ""),
    chiefComplaint: String(formData.get("chiefComplaint") ?? ""),
    symptoms: String(formData.get("symptoms") ?? ""),
    clinicalSummary: String(formData.get("clinicalSummary") ?? ""),
    treatmentSummary: String(formData.get("treatmentSummary") ?? ""),
    outcomeNotes: String(formData.get("outcomeNotes") ?? ""),
    followUpInstructions: String(formData.get("followUpInstructions") ?? ""),
    followUpDate: String(formData.get("followUpDate") ?? ""),
    patientNotes: String(formData.get("patientNotes") ?? ""),
    sourceDetails: String(formData.get("sourceDetails") ?? ""),
    ...(sourceValue.length > 0 ? { source: sourceValue } : {}),
  };
}

export async function createEncounterAction(
  formData: FormData
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = encounterCreateSchema.safeParse(
    parseEncounterFormPayload(formData)
  );

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted encounter fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createEncounterEntry(supabase, patient.id, parsed.data);

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Medical encounter recorded in your MedPass history.",
    recordId: result.data.id,
  };
}

export async function updateEncounterAction(
  encounterId: string,
  formData: FormData
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  if (!encounterId) {
    return { status: "error", message: "Encounter identifier is missing." };
  }

  const parsed = encounterUpdateSchema.safeParse(
    parseEncounterFormPayload(formData)
  );
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted encounter fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateEncounterEntry(
    supabase,
    patient.id,
    encounterId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Medical encounter updated (patient-entered, unverified).",
    recordId: result.data.id,
  };
}

export async function archiveEncounterAction(
  encounterId: string
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  if (!encounterId) {
    return { status: "error", message: "Encounter identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await transitionEncounterStatus(
    supabase,
    patient.id,
    encounterId,
    "archived"
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message:
      "Encounter archived. Linked conditions, medication events, and documents remain preserved.",
    recordId: result.data.id,
  };
}

export async function restoreArchivedEncounterAction(
  encounterId: string
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  if (!encounterId) {
    return { status: "error", message: "Encounter identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await transitionEncounterStatus(
    supabase,
    patient.id,
    encounterId,
    "completed"
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Archived encounter restored to active history.",
    recordId: result.data.id,
  };
}

export async function markEncounterEnteredInErrorAction(
  encounterId: string
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  if (!encounterId) {
    return { status: "error", message: "Encounter identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await transitionEncounterStatus(
    supabase,
    patient.id,
    encounterId,
    "entered_in_error"
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message:
      "Encounter marked as Entered in Error. Its audit trail and historical relationships remain preserved.",
    recordId: result.data.id,
  };
}

export async function deleteUnlinkedEncounterAction(
  encounterId: string
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  if (!encounterId) {
    return { status: "error", message: "Encounter identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await deleteUnlinkedEncounterEntry(
    supabase,
    patient.id,
    encounterId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Unlinked encounter draft removed.",
  };
}

export async function linkConditionToEncounterAction(
  formData: FormData
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = encounterConditionLinkSchema.safeParse({
    encounterId: String(formData.get("encounterId") ?? ""),
    conditionId: String(formData.get("conditionId") ?? ""),
    relationshipType:
      String(formData.get("relationshipType") ?? "").trim() || "addressed",
    clinicalNotes: String(formData.get("clinicalNotes") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please choose a valid condition and relationship.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await linkConditionToEncounter(
    supabase,
    patient.id,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Medical condition linked to encounter.",
  };
}

export async function updateEncounterConditionLinkAction(
  linkId: string,
  formData: FormData
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  const relationshipRaw = String(formData.get("relationshipType") ?? "").trim();
  const isValidRel = (
    ENCOUNTER_CONDITION_RELATIONSHIP_TYPES as readonly string[]
  ).includes(relationshipRaw);
  if (!linkId || !isValidRel) {
    return {
      status: "error",
      message: "Select a valid encounter condition relationship.",
    };
  }

  const clinicalNotesRaw = String(formData.get("clinicalNotes") ?? "").trim();
  if (clinicalNotesRaw.length > 1000) {
    return {
      status: "error",
      message: "Clinical link notes must be 1000 characters or fewer.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateEncounterConditionLink(supabase, patient.id, linkId, {
    relationshipType: relationshipRaw as EncounterConditionRelationshipType,
    clinicalNotes: clinicalNotesRaw.length > 0 ? clinicalNotesRaw : null,
  });

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Condition relationship updated.",
  };
}

export async function unlinkConditionFromEncounterAction(
  linkId: string
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  if (!linkId) {
    return { status: "error", message: "Condition link identifier is missing." };
  }

  const supabase = await createSupabaseServerClient();
  const result = await unlinkConditionFromEncounter(
    supabase,
    patient.id,
    linkId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Condition unlinked from this encounter.",
  };
}

export async function createEncounterMedicationEventAction(
  formData: FormData
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  const sourceValue = String(formData.get("source") ?? "").trim();
  const parsed = encounterMedicationEventCreateSchema.safeParse({
    encounterId: String(formData.get("encounterId") ?? ""),
    medicationId: String(formData.get("medicationId") ?? ""),
    changeType: String(formData.get("changeType") ?? "").trim() || "reviewed",
    dosageSnapshot: String(formData.get("dosageSnapshot") ?? ""),
    frequencySnapshot: String(formData.get("frequencySnapshot") ?? ""),
    routeSnapshot: String(formData.get("routeSnapshot") ?? ""),
    statusSnapshot: String(formData.get("statusSnapshot") ?? ""),
    changeNotes: String(formData.get("changeNotes") ?? ""),
    eventAt: String(formData.get("eventAt") ?? ""),
    sourceDetails: String(formData.get("sourceDetails") ?? ""),
    ...(sourceValue.length > 0 ? { source: sourceValue } : {}),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the medication event fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createEncounterMedicationEvent(
    supabase,
    patient.id,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message: "Medication lifecycle event recorded for this encounter.",
    recordId: result.data.id,
  };
}

export async function correctEncounterMedicationEventAction(
  formData: FormData
): Promise<EncounterActionState> {
  const patient = await requireVerifiedPatient();
  const sourceValue = String(formData.get("source") ?? "").trim();
  const parsed = encounterMedicationCorrectionSchema.safeParse({
    encounterId: String(formData.get("encounterId") ?? ""),
    medicationId: String(formData.get("medicationId") ?? ""),
    supersedesEventId: String(formData.get("supersedesEventId") ?? ""),
    correctionKind:
      String(formData.get("correctionKind") ?? "").trim() || "corrected",
    dosageSnapshot: String(formData.get("dosageSnapshot") ?? ""),
    frequencySnapshot: String(formData.get("frequencySnapshot") ?? ""),
    routeSnapshot: String(formData.get("routeSnapshot") ?? ""),
    statusSnapshot: String(formData.get("statusSnapshot") ?? ""),
    changeNotes: String(formData.get("changeNotes") ?? ""),
    eventAt: String(formData.get("eventAt") ?? ""),
    ...(sourceValue.length > 0 ? { source: sourceValue } : {}),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the correction details.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await correctEncounterMedicationEvent(
    supabase,
    patient.id,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateEncounterRoutes();
  return {
    status: "success",
    message:
      parsed.data.correctionKind === "entered_in_error"
        ? "Medication event marked Entered in Error (original history preserved)."
        : "Medication event corrected via append-only superseding entry.",
    recordId: result.data.id,
  };
}

export async function loadEncounterAuditHistoryAction(
  encounterId?: string
): Promise<EncounterHistoryActionResult> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const result = await getEncounterAuditHistory(
    supabase,
    patient.id,
    encounterId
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
