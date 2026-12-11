"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  notificationPreferencesSchema,
  REMINDER_CATEGORIES,
  reminderCreateSchema,
  reminderRescheduleSchema,
  reminderSnoozeSchema,
  reminderUpdateSchema,
} from "@/lib/validations/reminders";
import {
  acknowledgeReminderDelivery,
  createMedicalReminderEntry,
  rescheduleMedicalReminderEntry,
  savePatientNotificationPreferences,
  snoozeMedicalReminderEntry,
  transitionMedicalReminderStatus,
  updateMedicalReminderEntry,
} from "@/services/reminders.service";
import type { ReminderCategory } from "@/types/database";

export interface ReminderActionState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  recordId?: string;
}

function revalidateReminderRoutes() {
  revalidatePath("/portal");
  revalidatePath("/portal/reminders");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/medications");
  revalidatePath("/portal/laboratory");
  revalidatePath("/portal/measurements");
}

function parseReminderFormData(formData: FormData) {
  return {
    category:
      String(formData.get("category") ?? "").trim() || "medical_followup",
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    scheduledDate: String(formData.get("scheduledDate") ?? ""),
    scheduledTime: String(formData.get("scheduledTime") ?? ""),
    timezone: String(formData.get("timezone") ?? "").trim() || "UTC",
    notifyDaysBefore: String(formData.get("notifyDaysBefore") ?? "1").trim(),
    notifyAtTime: String(formData.get("notifyAtTime") ?? ""),
    relatedEncounterId: String(formData.get("relatedEncounterId") ?? ""),
    relatedMedicationId: String(formData.get("relatedMedicationId") ?? ""),
    relatedLabResultId: String(formData.get("relatedLabResultId") ?? ""),
    relatedMeasurementId: String(formData.get("relatedMeasurementId") ?? ""),
    clinicianOrFacility: String(formData.get("clinicianOrFacility") ?? ""),
    allowCompletedMedicationRefill:
      formData.get("allowCompletedMedicationRefill") === "true" ||
      formData.get("allowCompletedMedicationRefill") === "on",
  };
}

export async function createReminderAction(
  formData: FormData
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = reminderCreateSchema.safeParse(parseReminderFormData(formData));

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted reminder fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await createMedicalReminderEntry(
    supabase,
    patient.id,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message: "Medical reminder scheduled in your MedPass account.",
    recordId: result.data.id,
  };
}

export async function updateReminderAction(
  reminderId: string,
  formData: FormData
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = reminderUpdateSchema.safeParse(parseReminderFormData(formData));

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review the highlighted reminder fields.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await updateMedicalReminderEntry(
    supabase,
    patient.id,
    reminderId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message: "Reminder details updated.",
    recordId: result.data.id,
  };
}

export async function rescheduleReminderAction(
  reminderId: string,
  formData: FormData
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();
  const rawTimezone = String(formData.get("timezone") ?? "").trim();
  const parsed = reminderRescheduleSchema.safeParse({
    scheduledDate: String(formData.get("scheduledDate") ?? ""),
    scheduledTime: String(formData.get("scheduledTime") ?? ""),
    ...(rawTimezone ? { timezone: rawTimezone } : {}),
    statusNotes: String(formData.get("statusNotes") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please enter a valid reschedule date.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await rescheduleMedicalReminderEntry(
    supabase,
    patient.id,
    reminderId,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message: "Reminder rescheduled while preserving its original scheduled date.",
    recordId: result.data.id,
  };
}

export async function snoozeReminderAction(
  reminderId: string,
  snoozeHours = 24
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();
  const parsed = reminderSnoozeSchema.safeParse({ snoozeHours });
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Invalid snooze duration.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await snoozeMedicalReminderEntry(
    supabase,
    patient.id,
    reminderId,
    parsed.data.snoozeHours
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message: `Reminder snoozed for ${parsed.data.snoozeHours} hours.`,
    recordId: result.data.id,
  };
}

export async function transitionReminderStatusAction(
  reminderId: string,
  nextStatus: "completed" | "cancelled",
  statusNotes?: string
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const result = await transitionMedicalReminderStatus(
    supabase,
    patient.id,
    reminderId,
    nextStatus,
    statusNotes
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message:
      nextStatus === "completed"
        ? "Reminder marked as completed."
        : "Reminder cancelled.",
    recordId: result.data.id,
  };
}

export async function saveNotificationPreferencesAction(
  formData: FormData
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();

  const categoryPreferences: Partial<
    Record<ReminderCategory, { enabled: boolean }>
  > = {};
  for (const category of REMINDER_CATEGORIES) {
    const val = formData.get(`cat_${category}`);
    if (val !== null) {
      categoryPreferences[category] = { enabled: val === "true" || val === "on" };
    }
  }

  const parsed = notificationPreferencesSchema.safeParse({
    inAppEnabled:
      formData.get("inAppEnabled") === "true" ||
      formData.get("inAppEnabled") === "on",
    emailEnabled:
      formData.get("emailEnabled") === "true" ||
      formData.get("emailEnabled") === "on",
    pushEnabled:
      formData.get("pushEnabled") === "true" ||
      formData.get("pushEnabled") === "on",
    defaultNotifyDaysBefore: String(
      formData.get("defaultNotifyDaysBefore") ?? "1"
    ),
    defaultNotifyTime: String(formData.get("defaultNotifyTime") ?? "09:00"),
    timezone: String(formData.get("timezone") ?? "").trim() || "UTC",
    quietHoursEnabled:
      formData.get("quietHoursEnabled") === "true" ||
      formData.get("quietHoursEnabled") === "on",
    quietHoursStart: String(formData.get("quietHoursStart") ?? ""),
    quietHoursEnd: String(formData.get("quietHoursEnd") ?? ""),
    categoryPreferences,
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please review your notification preferences.",
      fieldErrors: extractFieldErrors(parsed.error),
    };
  }

  const supabase = await createSupabaseServerClient();
  const result = await savePatientNotificationPreferences(
    supabase,
    patient.id,
    parsed.data
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message: "Notification preferences saved.",
  };
}

export async function acknowledgeDeliveryAction(
  deliveryId: string
): Promise<ReminderActionState> {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const result = await acknowledgeReminderDelivery(
    supabase,
    patient.id,
    deliveryId
  );

  if (!result.ok) {
    return { status: "error", message: result.error.message };
  }

  revalidateReminderRoutes();
  return {
    status: "success",
    message: "Notification dismissed.",
  };
}
