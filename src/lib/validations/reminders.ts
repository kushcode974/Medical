import { z } from "zod";
import type {
  ReminderCategory,
  ReminderStoredStatus,
} from "@/types/database";

export const REMINDER_CATEGORIES = [
  "medical_followup",
  "medication_refill",
  "laboratory_test",
  "routine_checkup",
  "measurement_followup",
  "other",
] as const;

export const REMINDER_STORED_STATUSES = [
  "scheduled",
  "snoozed",
  "completed",
  "cancelled",
] as const;

export const REMINDER_FILTER_STATUSES = [
  "all",
  "active",
  "scheduled",
  "upcoming",
  "overdue",
  "snoozed",
  "completed",
  "cancelled",
] as const;

export const REMINDER_CATEGORY_OPTIONS: ReadonlyArray<{
  value: ReminderCategory;
  label: string;
  description: string;
}> = [
  {
    value: "medical_followup",
    label: "Medical Follow-Up",
    description: "Follow-up visit or encounter reminder",
  },
  {
    value: "medication_refill",
    label: "Medication Refill",
    description: "Expected medication refill date reminder",
  },
  {
    value: "laboratory_test",
    label: "Laboratory Test",
    description: "Scheduled or repeat laboratory test reminder",
  },
  {
    value: "routine_checkup",
    label: "Routine Check-Up",
    description: "Periodic check-up or preventive visit reminder",
  },
  {
    value: "measurement_followup",
    label: "Measurement Follow-Up",
    description: "Home or clinic measurement follow-up",
  },
  {
    value: "other",
    label: "Other Medical Activity",
    description: "Other patient-managed health reminder",
  },
];

export const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Australia/Sydney",
] as const;

export function isValidIanaTimeZone(tz: string): boolean {
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 80) return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function isValidReminderDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return false;
  if (y < 1900 || y > 2100) return false;
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

export function isValidTimeString(timeStr: string): boolean {
  return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(timeStr);
}

/**
 * Extracts YYYY-MM-DD and HH:MM parts inside an explicit IANA timezone safely across DST transitions.
 */
export function getLocalPartsInTimeZone(
  date: Date,
  timeZone: string
): { date: string; time: string; year: number; month: number; day: number; hour: number; minute: number } {
  const safeTz = isValidIanaTimeZone(timeZone) ? timeZone : "UTC";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const lookup = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");

  const year = lookup("year");
  const month = lookup("month");
  const day = lookup("day");
  const hour = lookup("hour") % 24;
  const minute = lookup("minute");

  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${year}-${pad(month)}-${pad(day)}`,
    time: `${pad(hour)}:${pad(minute)}`,
    year,
    month,
    day,
    hour,
    minute,
  };
}

/**
 * Converts a local calendar date/time inside an IANA timezone to an accurate UTC Date
 * using iterative offset refinement so DST boundaries behave predictably.
 */
export function zonedDateTimeToUtc(params: {
  date: string;
  time: string;
  timeZone: string;
}): Date {
  const safeTz = isValidIanaTimeZone(params.timeZone) ? params.timeZone : "UTC";
  const [y, m, d] = params.date.split("-").map(Number);
  const [hh, mm] = params.time.split(":").map(Number);
  const targetAsUtcMs = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0);

  let guess = new Date(targetAsUtcMs);
  for (let i = 0; i < 3; i += 1) {
    const local = getLocalPartsInTimeZone(guess, safeTz);
    const localAsUtcMs = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute
    );
    const diffMs = targetAsUtcMs - localAsUtcMs;
    if (diffMs === 0) break;
    guess = new Date(guess.getTime() + diffMs);
  }
  return guess;
}

export function subtractDaysFromDateString(
  dateStr: string,
  days: number
): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) - days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  return subtractDaysFromDateString(dateStr, -days);
}

export function computeNotificationScheduledAt(params: {
  scheduledDate: string;
  notifyDaysBefore: number;
  notifyAtTime: string | null;
  defaultNotifyTime?: string;
  timeZone: string;
}): Date {
  const notifyDate = subtractDaysFromDateString(
    params.scheduledDate,
    Math.max(0, params.notifyDaysBefore)
  );
  const notifyTime =
    params.notifyAtTime && isValidTimeString(params.notifyAtTime)
      ? params.notifyAtTime
      : params.defaultNotifyTime && isValidTimeString(params.defaultNotifyTime)
        ? params.defaultNotifyTime
        : "09:00";

  return zonedDateTimeToUtc({
    date: notifyDate,
    time: notifyTime,
    timeZone: params.timeZone,
  });
}

export function isTimeWithinQuietHours(params: {
  date: Date;
  timeZone: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
}): boolean {
  if (
    !params.quietHoursEnabled ||
    !params.quietHoursStart ||
    !params.quietHoursEnd
  ) {
    return false;
  }

  const local = getLocalPartsInTimeZone(params.date, params.timeZone);
  const current = local.time;
  const start = params.quietHoursStart;
  const end = params.quietHoursEnd;

  if (start === end) return false;
  if (start < end) {
    return current >= start && current < end;
  }
  // Wraps across midnight (e.g. 22:00 to 07:00)
  return current >= start || current < end;
}

export type EffectiveReminderStatus =
  | "scheduled"
  | "upcoming"
  | "overdue"
  | "snoozed"
  | "completed"
  | "cancelled";

/**
 * Computes effective reminder lifecycle state in the reminder's configured timezone.
 * Overdue reflects calendar timing only, never implying clinical non-adherence.
 */
export function computeEffectiveReminderStatus(params: {
  storedStatus: ReminderStoredStatus;
  scheduledDate: string;
  scheduledTime: string | null;
  timezone: string;
  snoozedUntil: string | null;
  now?: Date;
  upcomingWindowDays?: number;
}): EffectiveReminderStatus {
  if (params.storedStatus === "completed") return "completed";
  if (params.storedStatus === "cancelled") return "cancelled";

  const now = params.now ?? new Date();
  if (params.storedStatus === "snoozed" && params.snoozedUntil) {
    const snoozeMs = Date.parse(params.snoozedUntil);
    if (!Number.isNaN(snoozeMs) && snoozeMs > now.getTime()) {
      return "snoozed";
    }
  }

  const localNow = getLocalPartsInTimeZone(now, params.timezone);
  const windowDays = params.upcomingWindowDays ?? 7;
  const upcomingCutoffDate = addDaysToDateString(localNow.date, windowDays);

  if (params.scheduledDate < localNow.date) {
    return "overdue";
  }

  if (params.scheduledDate === localNow.date) {
    if (params.scheduledTime && params.scheduledTime < localNow.time) {
      return "overdue";
    }
    return "upcoming";
  }

  if (params.scheduledDate <= upcomingCutoffDate) {
    return "upcoming";
  }

  return "scheduled";
}

export function isAllowedReminderTransition(
  currentStatus: ReminderStoredStatus,
  nextStatus: ReminderStoredStatus
): boolean {
  if (currentStatus === "completed" || currentStatus === "cancelled") {
    return false;
  }
  return REMINDER_STORED_STATUSES.includes(nextStatus);
}

/**
 * Builds generic privacy-safe notification preview text that never exposes
 * medication names, diagnoses, clinician names, or free-text patient notes.
 */
export function buildPrivacySafeNotificationPreview(params: {
  category: ReminderCategory;
  scheduledDate: string;
}): { title: string; body: string } {
  const categoryTitleMap: Record<ReminderCategory, string> = {
    medical_followup: "MedPass Follow-Up Reminder",
    medication_refill: "MedPass Medication Refill Reminder",
    laboratory_test: "MedPass Laboratory Reminder",
    routine_checkup: "MedPass Check-Up Reminder",
    measurement_followup: "MedPass Measurement Reminder",
    other: "MedPass Health Reminder",
  };

  return {
    title: categoryTitleMap[params.category] ?? "MedPass Health Reminder",
    body: `Scheduled for ${params.scheduledDate}. Sign in to MedPass to view full details privately.`,
  };
}

function optionalNullableText(maxLen: number, label: string) {
  return z
    .string()
    .max(maxLen, `${label} must be ${maxLen} characters or fewer.`)
    .nullish()
    .transform((val) => {
      if (!val) return null;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    });
}

function optionalTimeField(label: string) {
  return z
    .string()
    .trim()
    .nullish()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine((val) => val === null || isValidTimeString(val), {
      message: `${label} must use HH:MM 24-hour format.`,
    });
}

function optionalUuidField(message: string) {
  return z
    .union([z.string().trim().length(0), z.string().trim().uuid(message)])
    .nullish()
    .transform((val) =>
      typeof val === "string" && val.length > 0 ? val : null
    );
}

export const timezoneSchema = z
  .string()
  .trim()
  .min(2, "Select a valid timezone.")
  .max(80, "Timezone identifier is too long.")
  .refine(isValidIanaTimeZone, "Select a valid IANA timezone (e.g., UTC or Asia/Kolkata).");

export const reminderCreateSchema = z
  .object({
    category: z.enum(REMINDER_CATEGORIES).default("medical_followup"),
    title: z
      .string()
      .trim()
      .min(2, "Enter a reminder title (at least 2 characters).")
      .max(160, "Reminder title must be 160 characters or fewer."),
    description: optionalNullableText(1000, "Description / instructions"),
    scheduledDate: z
      .string()
      .trim()
      .refine(isValidReminderDateString, "Enter a valid scheduled date (YYYY-MM-DD)."),
    scheduledTime: optionalTimeField("Scheduled time"),
    timezone: timezoneSchema.default("UTC"),
    notifyDaysBefore: z.coerce
      .number()
      .int("Lead days must be a whole number.")
      .min(0, "Notification lead time must be between 0 and 90 days.")
      .max(90, "Notification lead time must be between 0 and 90 days.")
      .default(1),
    notifyAtTime: optionalTimeField("Notification time"),
    relatedEncounterId: optionalUuidField("Select a valid encounter."),
    relatedMedicationId: optionalUuidField("Select a valid medication."),
    relatedLabResultId: optionalUuidField("Select a valid laboratory result."),
    relatedMeasurementId: optionalUuidField("Select a valid measurement."),
    clinicianOrFacility: optionalNullableText(160, "Clinician or facility"),
    allowCompletedMedicationRefill: z.boolean().optional().default(false),
  })
  .strict();

export const reminderUpdateSchema = reminderCreateSchema;

export const reminderRescheduleSchema = z
  .object({
    scheduledDate: z
      .string()
      .trim()
      .refine(isValidReminderDateString, "Enter a valid new date (YYYY-MM-DD)."),
    scheduledTime: optionalTimeField("Scheduled time"),
    timezone: timezoneSchema.optional(),
    statusNotes: optionalNullableText(500, "Reschedule note"),
  })
  .strict();

export const reminderSnoozeSchema = z
  .object({
    snoozeHours: z.coerce
      .number()
      .int("Snooze duration must be a whole number of hours.")
      .min(1, "Snooze for at least 1 hour.")
      .max(168, "Snooze duration cannot exceed 7 days (168 hours).")
      .default(24),
  })
  .strict();

export const categoryPreferenceSchema = z.object({
  enabled: z.boolean().default(true),
  notifyDaysBefore: z.coerce.number().int().min(0).max(90).optional(),
});

export const notificationPreferencesSchema = z
  .object({
    inAppEnabled: z.boolean().default(true),
    emailEnabled: z.boolean().default(false),
    pushEnabled: z.boolean().default(false),
    defaultNotifyDaysBefore: z.coerce.number().int().min(0).max(90).default(1),
    defaultNotifyTime: z
      .string()
      .trim()
      .refine(isValidTimeString, "Default notification time must use HH:MM 24-hour format.")
      .default("09:00"),
    timezone: timezoneSchema.default("UTC"),
    quietHoursEnabled: z.boolean().default(false),
    quietHoursStart: optionalTimeField("Quiet hours start"),
    quietHoursEnd: optionalTimeField("Quiet hours end"),
    categoryPreferences: z
      .partialRecord(z.enum(REMINDER_CATEGORIES), categoryPreferenceSchema)
      .optional()
      .default({}),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.quietHoursEnabled) {
      if (!data.quietHoursStart) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["quietHoursStart"],
          message: "Select quiet hours start time.",
        });
      }
      if (!data.quietHoursEnd) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["quietHoursEnd"],
          message: "Select quiet hours end time.",
        });
      }
    }
  });

export const reminderFilterSchema = z.object({
  query: z.string().trim().max(120).optional().default(""),
  status: z.enum(REMINDER_FILTER_STATUSES).optional().default("all"),
  category: z.enum([...REMINDER_CATEGORIES, "all"]).optional().default("all"),
  startDate: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || isValidReminderDateString(val),
      "Invalid start date filter."
    ),
  endDate: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => !val || isValidReminderDateString(val),
      "Invalid end date filter."
    ),
});

export type ValidatedReminderInput = z.output<typeof reminderCreateSchema>;
export type ValidatedReminderRescheduleInput = z.output<
  typeof reminderRescheduleSchema
>;
export type ValidatedNotificationPreferencesInput = z.output<
  typeof notificationPreferencesSchema
>;
export type ReminderFilterInput = z.infer<typeof reminderFilterSchema>;
