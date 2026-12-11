import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  buildPrivacySafeNotificationPreview,
  computeEffectiveReminderStatus,
  computeNotificationScheduledAt,
  isAllowedReminderTransition,
  isTimeWithinQuietHours,
  reminderFilterSchema,
  type EffectiveReminderStatus,
  type ReminderFilterInput,
  type ValidatedNotificationPreferencesInput,
  type ValidatedReminderInput,
  type ValidatedReminderRescheduleInput,
} from "@/lib/validations/reminders";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type {
  Database,
  MedicalEncounterRow,
  MedicationStatus,
  NotificationChannel,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
  PatientMedicalReminderRow,
  PatientMedicalReminderUpdate,
  PatientMedicationRow,
  PatientNotificationPreferencesRow,
  PatientProfileRow,
  PatientReminderDeliveryRow,
  ReminderCategory,
  ReminderDeliveryStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface ReminderWithEffectiveStatus extends PatientMedicalReminderRow {
  effectiveStatus: EffectiveReminderStatus;
  linkedEncounterTitle: string | null;
  linkedMedicationName: string | null;
  linkedMedicationStatus: MedicationStatus | null;
  linkedLabTestName: string | null;
  linkedMeasurementTitle: string | null;
}

export interface NotificationChannelCapabilities {
  inAppConfigured: boolean;
  emailConfigured: boolean;
  pushConfigured: boolean;
}

export interface RemindersRegistryData {
  profile: PatientProfileRow;
  reminders: ReminderWithEffectiveStatus[];
  preferences: PatientNotificationPreferencesRow;
  deliveries: PatientReminderDeliveryRow[];
  channelCapabilities: NotificationChannelCapabilities;
  encounters: Array<
    Pick<
      MedicalEncounterRow,
      "id" | "title" | "encounter_type" | "encounter_date" | "status" | "facility_name" | "clinician_name" | "follow_up_date" | "follow_up_instructions"
    >
  >;
  medications: Array<
    Pick<
      PatientMedicationRow,
      "id" | "medication_name" | "strength" | "strength_unit" | "status" | "start_date" | "end_date"
    >
  >;
  labResults: Array<
    Pick<PatientLaboratoryResultRow, "id" | "test_name" | "test_date" | "test_category">
  >;
  measurements: Array<
    Pick<
      PatientMeasurementRow,
      "id" | "measurement_type" | "measurement_label" | "numeric_value" | "secondary_value" | "unit" | "measured_at"
    >
  >;
  summary: {
    totalCount: number;
    upcomingCount: number;
    overdueCount: number;
    scheduledCount: number;
    snoozedCount: number;
    completedCount: number;
    cancelledCount: number;
    unreadDeliveriesCount: number;
  };
}

export interface PortalReminderOverviewSummary {
  available: boolean;
  nextReminder: ReminderWithEffectiveStatus | null;
  overdueCount: number;
  upcomingCount: number;
  upcomingFollowUpsCount: number;
  upcomingRefillsCount: number;
  upcomingLabRemindersCount: number;
  unreadNotificationsCount: number;
}

export function getNotificationChannelCapabilities(): NotificationChannelCapabilities {
  const emailConfigured = Boolean(
    process.env.RESEND_API_KEY?.trim() ||
      process.env.MEDPASS_EMAIL_PROVIDER_KEY?.trim()
  );
  const pushConfigured = Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim()
  );

  return {
    inAppConfigured: true,
    emailConfigured,
    pushConfigured,
  };
}

/**
 * Constant-time bearer / secret check for the protected scheduled reminder processor endpoint.
 */
export function verifyReminderSchedulerSecret(
  providedSecret: string | null | undefined,
  configuredSecret: string | undefined = process.env.MEDPASS_REMINDER_CRON_SECRET
): boolean {
  if (!configuredSecret || configuredSecret.trim().length < 16) {
    return false;
  }
  if (!providedSecret) {
    return false;
  }

  const normalizedProvided = providedSecret.startsWith("Bearer ")
    ? providedSecret.slice(7).trim()
    : providedSecret.trim();

  const expectedBuf = Buffer.from(configuredSecret.trim(), "utf8");
  const actualBuf = Buffer.from(normalizedProvided, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function defaultNotificationPreferences(
  patientId: string
): PatientNotificationPreferencesRow {
  const now = new Date().toISOString();
  return {
    patient_id: patientId,
    in_app_enabled: true,
    email_enabled: false,
    push_enabled: false,
    default_notify_days_before: 1,
    default_notify_time: "09:00",
    timezone: "UTC",
    quiet_hours_enabled: false,
    quiet_hours_start: "22:00",
    quiet_hours_end: "07:00",
    category_preferences: {},
    created_at: now,
    updated_at: now,
  };
}

export function isCategoryNotificationEnabled(
  prefs: PatientNotificationPreferencesRow,
  category: ReminderCategory
): boolean {
  const rawMap = prefs.category_preferences;
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) {
    return true;
  }
  const entry = (rawMap as Record<string, unknown>)[category];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return true;
  }
  const enabled = (entry as { enabled?: unknown }).enabled;
  return typeof enabled === "boolean" ? enabled : true;
}

export function enrichReminderRow(
  row: PatientMedicalReminderRow,
  lookups: {
    encountersById?: Map<string, { title: string }>;
    medicationsById?: Map<
      string,
      { medication_name: string; status: MedicationStatus }
    >;
    labsById?: Map<string, { test_name: string }>;
    measurementsById?: Map<string, { label: string }>;
  } = {},
  now: Date = new Date()
): ReminderWithEffectiveStatus {
  const effectiveStatus = computeEffectiveReminderStatus({
    storedStatus: row.status,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    timezone: row.timezone,
    snoozedUntil: row.snoozed_until,
    now,
  });

  const med = row.related_medication_id
    ? lookups.medicationsById?.get(row.related_medication_id)
    : undefined;

  return {
    ...row,
    effectiveStatus,
    linkedEncounterTitle: row.related_encounter_id
      ? lookups.encountersById?.get(row.related_encounter_id)?.title ?? null
      : null,
    linkedMedicationName: med?.medication_name ?? null,
    linkedMedicationStatus: med?.status ?? null,
    linkedLabTestName: row.related_lab_result_id
      ? lookups.labsById?.get(row.related_lab_result_id)?.test_name ?? null
      : null,
    linkedMeasurementTitle: row.related_measurement_id
      ? lookups.measurementsById?.get(row.related_measurement_id)?.label ?? null
      : null,
  };
}

export function filterAndSortReminders(
  reminders: ReminderWithEffectiveStatus[],
  rawFilter?: Partial<ReminderFilterInput>
): ReminderWithEffectiveStatus[] {
  const parsed = reminderFilterSchema.safeParse(rawFilter ?? {});
  const filter: ReminderFilterInput = parsed.success
    ? parsed.data
    : {
        query: "",
        status: "all",
        category: "all",
      };

  const q = filter.query.toLowerCase();

  const filtered = reminders.filter((item) => {
    if (filter.status === "active") {
      if (
        item.effectiveStatus === "completed" ||
        item.effectiveStatus === "cancelled"
      ) {
        return false;
      }
    } else if (
      filter.status !== "all" &&
      item.effectiveStatus !== filter.status
    ) {
      return false;
    }

    if (filter.category !== "all" && item.category !== filter.category) {
      return false;
    }

    if (filter.startDate && item.scheduled_date < filter.startDate) {
      return false;
    }
    if (filter.endDate && item.scheduled_date > filter.endDate) {
      return false;
    }

    if (q.length > 0) {
      const searchable = [
        item.title,
        item.description,
        item.clinician_or_facility,
        item.linkedEncounterTitle,
        item.linkedMedicationName,
        item.linkedLabTestName,
        item.linkedMeasurementTitle,
      ]
        .filter((v): v is string => Boolean(v))
        .join(" ")
        .toLowerCase();
      if (!searchable.includes(q)) {
        return false;
      }
    }

    return true;
  });

  const statusRank = (status: EffectiveReminderStatus) => {
    switch (status) {
      case "overdue":
        return 0;
      case "upcoming":
        return 1;
      case "scheduled":
        return 2;
      case "snoozed":
        return 3;
      case "completed":
        return 4;
      case "cancelled":
      default:
        return 5;
    }
  };

  return [...filtered].sort((a, b) => {
    const rankDiff =
      statusRank(a.effectiveStatus) - statusRank(b.effectiveStatus);
    if (rankDiff !== 0) return rankDiff;
    const dateDiff = a.scheduled_date.localeCompare(b.scheduled_date);
    if (dateDiff !== 0) return dateDiff;
    return (a.scheduled_time ?? "99:99").localeCompare(
      b.scheduled_time ?? "99:99"
    );
  });
}

/**
 * Verifies same-patient ownership of all linked clinical records before reminder write,
 * and enforces medication lifecycle refill rules (completed/discontinued warning unless explicitly confirmed).
 */
export async function assertPatientOwnsReminderRelations(
  supabase: TypedSupabaseClient,
  patientId: string,
  input: {
    category: ReminderCategory;
    relatedEncounterId: string | null;
    relatedMedicationId: string | null;
    relatedLabResultId: string | null;
    relatedMeasurementId: string | null;
    allowCompletedMedicationRefill?: boolean;
  }
): Promise<DbResult<true>> {
  if (input.relatedEncounterId) {
    const { data, error } = await supabase
      .from("medical_encounters")
      .select("id")
      .eq("id", input.relatedEncounterId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected medical encounter does not belong to your MedPass account.",
        },
      };
    }
  }

  if (input.relatedMedicationId) {
    const { data, error } = await supabase
      .from("patient_medications")
      .select("id, status, medication_name")
      .eq("id", input.relatedMedicationId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected medication record does not belong to your MedPass account.",
        },
      };
    }

    if (
      input.category === "medication_refill" &&
      (data.status === "completed" || data.status === "discontinued") &&
      !input.allowCompletedMedicationRefill
    ) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: `${data.medication_name} is marked ${data.status}. Confirm explicitly if you still want to schedule a refill reminder.`,
        },
      };
    }
  }

  if (input.relatedLabResultId) {
    const { data, error } = await supabase
      .from("patient_laboratory_results")
      .select("id")
      .eq("id", input.relatedLabResultId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected laboratory result does not belong to your MedPass account.",
        },
      };
    }
  }

  if (input.relatedMeasurementId) {
    const { data, error } = await supabase
      .from("patient_measurements")
      .select("id")
      .eq("id", input.relatedMeasurementId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    if (!data) {
      return {
        ok: false,
        error: {
          code: "unauthorized",
          message:
            "The selected measurement record does not belong to your MedPass account.",
        },
      };
    }
  }

  return { ok: true, data: true };
}

/**
 * Evaluates due reminders for in-app notification delivery (and logs safe status for disabled/unconfigured channels).
 * Enforces DB-level occurrence deduplication and quiet hours cleanly.
 */
export async function processDuePatientNotifications(
  supabase: TypedSupabaseClient,
  params: {
    patientId: string;
    reminders: PatientMedicalReminderRow[];
    preferences: PatientNotificationPreferencesRow;
    existingDeliveries: PatientReminderDeliveryRow[];
    now?: Date;
  }
): Promise<PatientReminderDeliveryRow[]> {
  const now = params.now ?? new Date();
  const capabilities = getNotificationChannelCapabilities();
  const existingKeys = new Set(
    params.existingDeliveries.map(
      (d) => `${d.reminder_id}:${d.channel}:${d.occurrence_key}`
    )
  );
  const newlyCreated: PatientReminderDeliveryRow[] = [];

  for (const reminder of params.reminders) {
    if (reminder.status === "completed" || reminder.status === "cancelled") {
      continue;
    }

    if (
      reminder.status === "snoozed" &&
      reminder.snoozed_until &&
      Date.parse(reminder.snoozed_until) > now.getTime()
    ) {
      continue;
    }

    if (!isCategoryNotificationEnabled(params.preferences, reminder.category)) {
      continue;
    }

    const scheduledFor = computeNotificationScheduledAt({
      scheduledDate: reminder.scheduled_date,
      notifyDaysBefore: reminder.notify_days_before,
      notifyAtTime: reminder.notify_at_time,
      defaultNotifyTime: params.preferences.default_notify_time,
      timeZone: reminder.timezone || params.preferences.timezone,
    });

    if (scheduledFor.getTime() > now.getTime()) {
      continue;
    }

    const occurrenceKey = `${reminder.scheduled_date}:offset-${reminder.notify_days_before}d`;
    const preview = buildPrivacySafeNotificationPreview({
      category: reminder.category,
      scheduledDate: reminder.scheduled_date,
    });

    const quietHeld = isTimeWithinQuietHours({
      date: now,
      timeZone: params.preferences.timezone || reminder.timezone,
      quietHoursEnabled: params.preferences.quiet_hours_enabled,
      quietHoursStart: params.preferences.quiet_hours_start,
      quietHoursEnd: params.preferences.quiet_hours_end,
    });

    const channelsToEvaluate: NotificationChannel[] = [];
    if (params.preferences.in_app_enabled) channelsToEvaluate.push("in_app");
    if (params.preferences.email_enabled) channelsToEvaluate.push("email");
    if (params.preferences.push_enabled) channelsToEvaluate.push("push");

    for (const channel of channelsToEvaluate) {
      const dedupKey = `${reminder.id}:${channel}:${occurrenceKey}`;
      if (existingKeys.has(dedupKey)) {
        continue;
      }

      let deliveryStatus: ReminderDeliveryStatus = "delivered";
      let deliveredAt: string | null = now.toISOString();
      let failureReason: string | null = null;

      if (quietHeld) {
        deliveryStatus = "skipped_quiet_hours";
        deliveredAt = null;
      } else if (channel === "email" && !capabilities.emailConfigured) {
        deliveryStatus = "channel_unconfigured";
        deliveredAt = null;
        failureReason =
          "Email delivery provider is not configured in this environment.";
      } else if (channel === "push" && !capabilities.pushConfigured) {
        deliveryStatus = "channel_unconfigured";
        deliveredAt = null;
        failureReason =
          "Web Push delivery keys are not configured in this environment.";
      }

      try {
        const { data, error } = await supabase
          .from("patient_reminder_deliveries")
          .insert({
            patient_id: params.patientId,
            reminder_id: reminder.id,
            occurrence_key: occurrenceKey,
            channel,
            delivery_status: deliveryStatus,
            scheduled_for: scheduledFor.toISOString(),
            delivered_at: deliveredAt,
            preview_title: preview.title,
            preview_body: preview.body,
            failure_reason: failureReason,
            attempt_count: 1,
          })
          .select("*")
          .maybeSingle();

        if (!error && data) {
          existingKeys.add(dedupKey);
          newlyCreated.push(data);
        }
      } catch {
        // Deduplication conflicts or table checks never break page loading
      }
    }
  }

  return newlyCreated;
}

export async function getRemindersRegistryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  now: Date = new Date()
): Promise<DbResult<RemindersRegistryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [remRes, prefsRes, deliveriesRes, encRes, medRes] = await Promise.all([
      supabase
        .from("patient_medical_reminders")
        .select("*")
        .eq("patient_id", profile.id)
        .order("scheduled_date", { ascending: true }),
      supabase
        .from("patient_notification_preferences")
        .select("*")
        .eq("patient_id", profile.id)
        .maybeSingle(),
      supabase
        .from("patient_reminder_deliveries")
        .select("*")
        .eq("patient_id", profile.id)
        .order("scheduled_for", { ascending: false })
        .limit(100),
      supabase
        .from("medical_encounters")
        .select(
          "id, title, encounter_type, encounter_date, status, facility_name, clinician_name, follow_up_date, follow_up_instructions"
        )
        .eq("patient_id", profile.id)
        .not("status", "in", "(archived,entered_in_error)")
        .order("encounter_date", { ascending: false }),
      supabase
        .from("patient_medications")
        .select(
          "id, medication_name, strength, strength_unit, status, start_date, end_date"
        )
        .eq("patient_id", profile.id)
        .order("medication_name", { ascending: true }),
    ]);

    const criticalError =
      remRes.error ??
      prefsRes.error ??
      deliveriesRes.error ??
      encRes.error ??
      medRes.error;
    if (criticalError) {
      const mapped = mapDatabaseError(criticalError);
      if (mapped.code === "schema_not_migrated") {
        return {
          ok: false,
          error: {
            code: "schema_not_migrated",
            message:
              "Reminders tables are not initialized on Supabase yet. Apply supabase/migrations/202612110009_measurements_and_laboratory_history.sql and 202612110010_medical_reminders_and_notifications.sql in the Supabase SQL Editor.",
          },
        };
      }
      return { ok: false, error: mapped };
    }

    const [labRows, measRows] = await Promise.all([
      (async () => {
        try {
          const r = await supabase
            .from("patient_laboratory_results")
            .select("id, test_name, test_date, test_category")
            .eq("patient_id", profile.id)
            .order("test_date", { ascending: false });
          return r.error ? [] : (r.data ?? []);
        } catch {
          return [];
        }
      })(),
      (async () => {
        try {
          const r = await supabase
            .from("patient_measurements")
            .select(
              "id, measurement_type, measurement_label, numeric_value, secondary_value, unit, measured_at"
            )
            .eq("patient_id", profile.id)
            .order("measured_at", { ascending: false });
          return r.error ? [] : (r.data ?? []);
        } catch {
          return [];
        }
      })(),
    ]);

    const remindersRaw = remRes.data ?? [];
    const preferences =
      prefsRes.data ?? defaultNotificationPreferences(profile.id);
    const existingDeliveries = deliveriesRes.data ?? [];

    const createdDeliveries = await processDuePatientNotifications(supabase, {
      patientId: profile.id,
      reminders: remindersRaw,
      preferences,
      existingDeliveries,
      now,
    });

    const deliveries = [...createdDeliveries, ...existingDeliveries].sort(
      (a, b) => b.scheduled_for.localeCompare(a.scheduled_for)
    );

    const encounters = encRes.data ?? [];
    const medications = medRes.data ?? [];

    const encountersById = new Map(encounters.map((e) => [e.id, e]));
    const medicationsById = new Map(medications.map((m) => [m.id, m]));
    const labsById = new Map(labRows.map((l) => [l.id, l]));
    const measurementsById = new Map(
      measRows.map((m) => [
        m.id,
        {
          label: `${m.measurement_label || m.measurement_type.replace(/_/g, " ")} (${m.numeric_value}${m.secondary_value !== null ? `/${m.secondary_value}` : ""} ${m.unit})`,
        },
      ])
    );

    const reminders = remindersRaw.map((row) =>
      enrichReminderRow(
        row,
        {
          encountersById,
          medicationsById,
          labsById,
          measurementsById,
        },
        now
      )
    );

    return {
      ok: true,
      data: {
        profile,
        reminders,
        preferences,
        deliveries,
        channelCapabilities: getNotificationChannelCapabilities(),
        encounters,
        medications,
        labResults: labRows,
        measurements: measRows,
        summary: {
          totalCount: reminders.length,
          upcomingCount: reminders.filter(
            (r) => r.effectiveStatus === "upcoming"
          ).length,
          overdueCount: reminders.filter(
            (r) => r.effectiveStatus === "overdue"
          ).length,
          scheduledCount: reminders.filter(
            (r) => r.effectiveStatus === "scheduled"
          ).length,
          snoozedCount: reminders.filter(
            (r) => r.effectiveStatus === "snoozed"
          ).length,
          completedCount: reminders.filter(
            (r) => r.effectiveStatus === "completed"
          ).length,
          cancelledCount: reminders.filter(
            (r) => r.effectiveStatus === "cancelled"
          ).length,
          unreadDeliveriesCount: deliveries.filter(
            (d) => d.channel === "in_app" && d.delivery_status === "delivered"
          ).length,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function getPatientPortalReminderSummary(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  now: Date = new Date()
): Promise<PortalReminderOverviewSummary> {
  const empty: PortalReminderOverviewSummary = {
    available: false,
    nextReminder: null,
    overdueCount: 0,
    upcomingCount: 0,
    upcomingFollowUpsCount: 0,
    upcomingRefillsCount: 0,
    upcomingLabRemindersCount: 0,
    unreadNotificationsCount: 0,
  };

  try {
    const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
    if (!profileResult.ok) {
      return empty;
    }

    const [remRes, delRes] = await Promise.all([
      supabase
        .from("patient_medical_reminders")
        .select("*")
        .eq("patient_id", profileResult.data.id)
        .in("status", ["scheduled", "snoozed"])
        .order("scheduled_date", { ascending: true }),
      supabase
        .from("patient_reminder_deliveries")
        .select("id")
        .eq("patient_id", profileResult.data.id)
        .eq("channel", "in_app")
        .eq("delivery_status", "delivered"),
    ]);

    if (remRes.error) {
      return empty;
    }

    const enriched = filterAndSortReminders(
      (remRes.data ?? []).map((row) => enrichReminderRow(row, {}, now))
    );

    const active = enriched.filter(
      (r) =>
        r.effectiveStatus !== "completed" &&
        r.effectiveStatus !== "cancelled"
    );

    const upcomingOrDue = active.filter(
      (r) => r.effectiveStatus !== "snoozed"
    );

    const upcomingOnly = active.filter(
      (r) =>
        r.effectiveStatus === "upcoming" || r.effectiveStatus === "scheduled"
    );

    return {
      available: true,
      nextReminder: upcomingOrDue[0] ?? active[0] ?? null,
      overdueCount: active.filter((r) => r.effectiveStatus === "overdue")
        .length,
      upcomingCount: upcomingOnly.length,
      upcomingFollowUpsCount: upcomingOnly.filter(
        (r) => r.category === "medical_followup"
      ).length,
      upcomingRefillsCount: upcomingOnly.filter(
        (r) => r.category === "medication_refill"
      ).length,
      upcomingLabRemindersCount: upcomingOnly.filter(
        (r) => r.category === "laboratory_test"
      ).length,
      unreadNotificationsCount: delRes.error ? 0 : (delRes.data?.length ?? 0),
    };
  } catch {
    return empty;
  }
}

export async function createMedicalReminderEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: ValidatedReminderInput
): Promise<DbResult<PatientMedicalReminderRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const ownership = await assertPatientOwnsReminderRelations(
    supabase,
    profileResult.data.id,
    {
      category: input.category,
      relatedEncounterId: input.relatedEncounterId,
      relatedMedicationId: input.relatedMedicationId,
      relatedLabResultId: input.relatedLabResultId,
      relatedMeasurementId: input.relatedMeasurementId,
      allowCompletedMedicationRefill: input.allowCompletedMedicationRefill,
    }
  );
  if (!ownership.ok) {
    return ownership;
  }

  try {
    // Check for duplicate active refill reminder for same medication & expected refill occurrence.
    if (
      input.category === "medication_refill" &&
      input.relatedMedicationId
    ) {
      const { data: dupe, error: dupeErr } = await supabase
        .from("patient_medical_reminders")
        .select("id")
        .eq("patient_id", profileResult.data.id)
        .eq("category", "medication_refill")
        .eq("related_medication_id", input.relatedMedicationId)
        .eq("scheduled_date", input.scheduledDate)
        .in("status", ["scheduled", "snoozed"])
        .maybeSingle();

      if (dupeErr) {
        return { ok: false, error: mapDatabaseError(dupeErr) };
      }
      if (dupe) {
        return {
          ok: false,
          error: {
            code: "duplicate_record",
            message:
              "An active refill reminder already exists for this medication on the selected date.",
          },
        };
      }
    }

    const { data, error } = await supabase
      .from("patient_medical_reminders")
      .insert({
        patient_id: profileResult.data.id,
        category: input.category,
        title: input.title,
        description: input.description,
        scheduled_date: input.scheduledDate,
        scheduled_time: input.scheduledTime,
        original_scheduled_date: input.scheduledDate,
        timezone: input.timezone,
        status: "scheduled",
        notify_days_before: input.notifyDaysBefore,
        notify_at_time: input.notifyAtTime,
        related_encounter_id: input.relatedEncounterId,
        related_medication_id: input.relatedMedicationId,
        related_lab_result_id: input.relatedLabResultId,
        related_measurement_id: input.relatedMeasurementId,
        clinician_or_facility: input.clinicianOrFacility,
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

export async function updateMedicalReminderEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  reminderId: string,
  input: ValidatedReminderInput
): Promise<DbResult<PatientMedicalReminderRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medical_reminders")
      .select("id, status, scheduled_date, reschedule_count")
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Reminder could not be found in your MedPass account.",
        },
      };
    }

    if (!isAllowedReminderTransition(existing.status, "scheduled")) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: `Reminders marked ${existing.status} cannot be edited. Create a new reminder instead.`,
        },
      };
    }

    const ownership = await assertPatientOwnsReminderRelations(
      supabase,
      profileResult.data.id,
      {
        category: input.category,
        relatedEncounterId: input.relatedEncounterId,
        relatedMedicationId: input.relatedMedicationId,
        relatedLabResultId: input.relatedLabResultId,
        relatedMeasurementId: input.relatedMeasurementId,
        allowCompletedMedicationRefill: input.allowCompletedMedicationRefill,
      }
    );
    if (!ownership.ok) {
      return ownership;
    }

    const dateChanged = existing.scheduled_date !== input.scheduledDate;
    const payload: PatientMedicalReminderUpdate = {
      category: input.category,
      title: input.title,
      description: input.description,
      scheduled_date: input.scheduledDate,
      scheduled_time: input.scheduledTime,
      timezone: input.timezone,
      notify_days_before: input.notifyDaysBefore,
      notify_at_time: input.notifyAtTime,
      related_encounter_id: input.relatedEncounterId,
      related_medication_id: input.relatedMedicationId,
      related_lab_result_id: input.relatedLabResultId,
      related_measurement_id: input.relatedMeasurementId,
      clinician_or_facility: input.clinicianOrFacility,
      ...(dateChanged
        ? {
            reschedule_count: existing.reschedule_count + 1,
            status: "scheduled",
            snoozed_until: null,
          }
        : {}),
    };

    const { data, error } = await supabase
      .from("patient_medical_reminders")
      .update(payload)
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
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

export async function rescheduleMedicalReminderEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  reminderId: string,
  input: ValidatedReminderRescheduleInput
): Promise<DbResult<PatientMedicalReminderRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medical_reminders")
      .select("id, status, reschedule_count")
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) return { ok: false, error: mapDatabaseError(fetchError) };
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Reminder could not be found in your MedPass account.",
        },
      };
    }

    if (!isAllowedReminderTransition(existing.status, "scheduled")) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: `Completed or cancelled reminders cannot be rescheduled. Create a new reminder instead.`,
        },
      };
    }

    const { data, error } = await supabase
      .from("patient_medical_reminders")
      .update({
        scheduled_date: input.scheduledDate,
        scheduled_time: input.scheduledTime,
        ...(input.timezone ? { timezone: input.timezone } : {}),
        status: "scheduled",
        snoozed_until: null,
        reschedule_count: existing.reschedule_count + 1,
        status_notes: input.statusNotes,
      })
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .select("*")
      .single();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function snoozeMedicalReminderEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  reminderId: string,
  snoozeHours: number,
  now: Date = new Date()
): Promise<DbResult<PatientMedicalReminderRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medical_reminders")
      .select("id, status")
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) return { ok: false, error: mapDatabaseError(fetchError) };
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Reminder could not be found in your MedPass account.",
        },
      };
    }

    if (!isAllowedReminderTransition(existing.status, "snoozed")) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: `Completed or cancelled reminders cannot be snoozed.`,
        },
      };
    }

    const snoozedUntil = new Date(
      now.getTime() + snoozeHours * 60 * 60 * 1000
    ).toISOString();

    const { data, error } = await supabase
      .from("patient_medical_reminders")
      .update({
        status: "snoozed",
        snoozed_until: snoozedUntil,
      })
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .select("*")
      .single();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function transitionMedicalReminderStatus(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  reminderId: string,
  nextStatus: "completed" | "cancelled",
  statusNotes?: string | null,
  now: Date = new Date()
): Promise<DbResult<PatientMedicalReminderRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_medical_reminders")
      .select("id, status")
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .maybeSingle();

    if (fetchError) return { ok: false, error: mapDatabaseError(fetchError) };
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Reminder could not be found in your MedPass account.",
        },
      };
    }

    if (!isAllowedReminderTransition(existing.status, nextStatus)) {
      return {
        ok: false,
        error: {
          code: "constraint_violation",
          message: `Reminder is already ${existing.status} and cannot transition to ${nextStatus}.`,
        },
      };
    }

    const stamp = now.toISOString();
    const { data, error } = await supabase
      .from("patient_medical_reminders")
      .update({
        status: nextStatus,
        snoozed_until: null,
        completed_at: nextStatus === "completed" ? stamp : null,
        cancelled_at: nextStatus === "cancelled" ? stamp : null,
        status_notes: statusNotes?.trim() || null,
      })
      .eq("id", reminderId)
      .eq("patient_id", profileResult.data.id)
      .select("*")
      .single();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function savePatientNotificationPreferences(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: ValidatedNotificationPreferencesInput
): Promise<DbResult<PatientNotificationPreferencesRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const capabilities = getNotificationChannelCapabilities();
  const safeEmailEnabled =
    capabilities.emailConfigured && input.emailEnabled;
  const safePushEnabled =
    capabilities.pushConfigured && input.pushEnabled;

  try {
    const { data, error } = await supabase
      .from("patient_notification_preferences")
      .upsert(
        {
          patient_id: profileResult.data.id,
          in_app_enabled: input.inAppEnabled,
          email_enabled: safeEmailEnabled,
          push_enabled: safePushEnabled,
          default_notify_days_before: input.defaultNotifyDaysBefore,
          default_notify_time: input.defaultNotifyTime,
          timezone: input.timezone,
          quiet_hours_enabled: input.quietHoursEnabled,
          quiet_hours_start: input.quietHoursEnabled
            ? input.quietHoursStart
            : null,
          quiet_hours_end: input.quietHoursEnabled ? input.quietHoursEnd : null,
          category_preferences: input.categoryPreferences,
        },
        { onConflict: "patient_id" }
      )
      .select("*")
      .single();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function acknowledgeReminderDelivery(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  deliveryId: string,
  now: Date = new Date()
): Promise<DbResult<PatientReminderDeliveryRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  try {
    const { data, error } = await supabase
      .from("patient_reminder_deliveries")
      .update({
        delivery_status: "acknowledged",
        acknowledged_at: now.toISOString(),
      })
      .eq("id", deliveryId)
      .eq("patient_id", profileResult.data.id)
      .select("*")
      .maybeSingle();

    if (error) return { ok: false, error: mapDatabaseError(error) };
    if (!data) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Notification delivery record not found.",
        },
      };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
