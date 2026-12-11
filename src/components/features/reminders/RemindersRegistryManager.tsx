"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  BellRing,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Search,
  Settings,
  X,
  XCircle,
} from "lucide-react";
import {
  acknowledgeDeliveryAction,
  createReminderAction,
  rescheduleReminderAction,
  saveNotificationPreferencesAction,
  snoozeReminderAction,
  transitionReminderStatusAction,
  updateReminderAction,
} from "@/app/(portal)/portal/reminders/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import {
  formatDateValue,
  formatDeliveryStatus,
  formatMeasurementType,
  formatMeasurementValueDisplay,
  formatNotificationChannel,
  formatReminderCategory,
  formatReminderStatus,
  deliveryStatusBadgeVariant,
  reminderStatusBadgeVariant,
} from "@/lib/utils/format";
import {
  COMMON_TIMEZONES,
  REMINDER_CATEGORY_OPTIONS,
  REMINDER_FILTER_STATUSES,
  type EffectiveReminderStatus,
} from "@/lib/validations/reminders";
import {
  filterAndSortReminders,
  isCategoryNotificationEnabled,
  type RemindersRegistryData,
  type ReminderWithEffectiveStatus,
} from "@/services/reminders.service";
import type { ReminderCategory } from "@/types/database";

interface RemindersRegistryManagerProps {
  data: RemindersRegistryData;
  initialPrefill?: {
    category?: ReminderCategory;
    title?: string;
    description?: string;
    scheduledDate?: string;
    clinicianOrFacility?: string;
    encounterId?: string;
    medicationId?: string;
    labResultId?: string;
    measurementId?: string;
  };
}

export function RemindersRegistryManager({
  data,
  initialPrefill,
}: RemindersRegistryManagerProps) {
  const router = useRouter();
  const hasPrefill = Boolean(
    initialPrefill &&
      (initialPrefill.encounterId ||
        initialPrefill.medicationId ||
        initialPrefill.labResultId ||
        initialPrefill.measurementId ||
        initialPrefill.category)
  );

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    (typeof REMINDER_FILTER_STATUSES)[number]
  >("all");
  const [categoryFilter, setCategoryFilter] = useState<ReminderCategory | "all">(
    "all"
  );
  const [startDateFilter, setStartDateFilter] = useState("");
  const [endDateFilter, setEndDateFilter] = useState("");

  const [isFormOpen, setIsFormOpen] = useState(hasPrefill);
  const [editingReminder, setEditingReminder] =
    useState<ReminderWithEffectiveStatus | null>(null);
  const [reschedulingReminder, setReschedulingReminder] =
    useState<ReminderWithEffectiveStatus | null>(null);
  const [isPrefsOpen, setIsPrefsOpen] = useState(false);

  const [category, setCategory] = useState<ReminderCategory>(
    initialPrefill?.category ?? "medical_followup"
  );
  const [title, setTitle] = useState(initialPrefill?.title ?? "");
  const [description, setDescription] = useState(
    initialPrefill?.description ?? ""
  );
  const [scheduledDate, setScheduledDate] = useState(
    initialPrefill?.scheduledDate ?? ""
  );
  const [scheduledTime, setScheduledTime] = useState("");
  const [timezone, setTimezone] = useState(data.preferences.timezone || "UTC");
  const [notifyDaysBefore, setNotifyDaysBefore] = useState(
    String(data.preferences.default_notify_days_before)
  );
  const [notifyAtTime, setNotifyAtTime] = useState(
    data.preferences.default_notify_time || "09:00"
  );
  const [clinicianOrFacility, setClinicianOrFacility] = useState(
    initialPrefill?.clinicianOrFacility ?? ""
  );
  const [relatedEncounterId, setRelatedEncounterId] = useState(
    initialPrefill?.encounterId ?? ""
  );
  const [relatedMedicationId, setRelatedMedicationId] = useState(
    initialPrefill?.medicationId ?? ""
  );
  const [relatedLabResultId, setRelatedLabResultId] = useState(
    initialPrefill?.labResultId ?? ""
  );
  const [relatedMeasurementId, setRelatedMeasurementId] = useState(
    initialPrefill?.measurementId ?? ""
  );
  const [otherEncounterNote, setOtherEncounterNote] = useState("");
  const [otherMedicationNote, setOtherMedicationNote] = useState("");
  const [otherLabNote, setOtherLabNote] = useState("");
  const [otherMeasurementNote, setOtherMeasurementNote] = useState("");
  const [allowCompletedRefill, setAllowCompletedRefill] = useState(false);

  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [rescheduleNotes, setRescheduleNotes] = useState("");

  // Notification preferences state
  const [prefInApp, setPrefInApp] = useState(data.preferences.in_app_enabled);
  const [prefEmail, setPrefEmail] = useState(data.preferences.email_enabled);
  const [prefPush, setPrefPush] = useState(data.preferences.push_enabled);
  const [prefDays, setPrefDays] = useState(
    String(data.preferences.default_notify_days_before)
  );
  const [prefTime, setPrefTime] = useState(
    data.preferences.default_notify_time || "09:00"
  );
  const [prefTimezone, setPrefTimezone] = useState(
    data.preferences.timezone || "UTC"
  );
  const [prefQuietEnabled, setPrefQuietEnabled] = useState(
    data.preferences.quiet_hours_enabled
  );
  const [prefQuietStart, setPrefQuietStart] = useState(
    data.preferences.quiet_hours_start || "22:00"
  );
  const [prefQuietEnd, setPrefQuietEnd] = useState(
    data.preferences.quiet_hours_end || "07:00"
  );
  const [prefCategories, setPrefCategories] = useState<
    Record<ReminderCategory, boolean>
  >(() => ({
    medical_followup: isCategoryNotificationEnabled(
      data.preferences,
      "medical_followup"
    ),
    medication_refill: isCategoryNotificationEnabled(
      data.preferences,
      "medication_refill"
    ),
    laboratory_test: isCategoryNotificationEnabled(
      data.preferences,
      "laboratory_test"
    ),
    routine_checkup: isCategoryNotificationEnabled(
      data.preferences,
      "routine_checkup"
    ),
    measurement_followup: isCategoryNotificationEnabled(
      data.preferences,
      "measurement_followup"
    ),
    other: isCategoryNotificationEnabled(data.preferences, "other"),
  }));

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const filteredReminders = useMemo(
    () =>
      filterAndSortReminders(data.reminders, {
        query,
        status: statusFilter,
        category: categoryFilter,
        startDate: startDateFilter || undefined,
        endDate: endDateFilter || undefined,
      }),
    [
      data.reminders,
      query,
      statusFilter,
      categoryFilter,
      startDateFilter,
      endDateFilter,
    ]
  );

  const selectedMedication = useMemo(
    () =>
      relatedMedicationId && relatedMedicationId !== "__other__"
        ? data.medications.find((m) => m.id === relatedMedicationId)
        : undefined,
    [data.medications, relatedMedicationId]
  );

  const isSelectedMedInactive =
    selectedMedication &&
    (selectedMedication.status === "completed" ||
      selectedMedication.status === "discontinued");

  const activeDeliveries = useMemo(
    () =>
      data.deliveries.filter(
        (d) =>
          d.channel === "in_app" &&
          (d.delivery_status === "delivered" ||
            d.delivery_status === "skipped_quiet_hours")
      ),
    [data.deliveries]
  );

  function resetFormToNew() {
    setEditingReminder(null);
    setCategory("medical_followup");
    setTitle("");
    setDescription("");
    setScheduledDate("");
    setScheduledTime("");
    setTimezone(data.preferences.timezone || "UTC");
    setNotifyDaysBefore(String(data.preferences.default_notify_days_before));
    setNotifyAtTime(data.preferences.default_notify_time || "09:00");
    setClinicianOrFacility("");
    setRelatedEncounterId("");
    setRelatedMedicationId("");
    setRelatedLabResultId("");
    setRelatedMeasurementId("");
    setOtherEncounterNote("");
    setOtherMedicationNote("");
    setOtherLabNote("");
    setOtherMeasurementNote("");
    setAllowCompletedRefill(false);
    setFieldErrors({});
  }

  function openEditForm(item: ReminderWithEffectiveStatus) {
    setEditingReminder(item);
    setCategory(item.category);
    setTitle(item.title);
    setDescription(item.description ?? "");
    setScheduledDate(item.scheduled_date);
    setScheduledTime(item.scheduled_time ?? "");
    setTimezone(item.timezone || "UTC");
    setNotifyDaysBefore(String(item.notify_days_before));
    setNotifyAtTime(item.notify_at_time ?? "");
    setClinicianOrFacility(item.clinician_or_facility ?? "");
    setRelatedEncounterId(item.related_encounter_id ?? "");
    setRelatedMedicationId(item.related_medication_id ?? "");
    setRelatedLabResultId(item.related_lab_result_id ?? "");
    setRelatedMeasurementId(item.related_measurement_id ?? "");
    setOtherEncounterNote("");
    setOtherMedicationNote("");
    setOtherLabNote("");
    setOtherMeasurementNote("");
    setAllowCompletedRefill(true);
    setFieldErrors({});
    setIsFormOpen(true);
  }

  function openReschedule(item: ReminderWithEffectiveStatus) {
    setReschedulingReminder(item);
    setRescheduleDate(item.scheduled_date);
    setRescheduleTime(item.scheduled_time ?? "");
    setRescheduleNotes("");
    setFieldErrors({});
  }

  async function handleSaveReminder(e: FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setFeedback(null);
    setFieldErrors({});

    const otherNotes = [
      relatedEncounterId === "__other__" && otherEncounterNote.trim()
        ? `Other encounter: ${otherEncounterNote.trim()}`
        : null,
      relatedMedicationId === "__other__" && otherMedicationNote.trim()
        ? `Other medication: ${otherMedicationNote.trim()}`
        : null,
      relatedLabResultId === "__other__" && otherLabNote.trim()
        ? `Other lab result: ${otherLabNote.trim()}`
        : null,
      relatedMeasurementId === "__other__" && otherMeasurementNote.trim()
        ? `Other measurement: ${otherMeasurementNote.trim()}`
        : null,
    ].filter((entry): entry is string => Boolean(entry));

    const combinedDescription = [description.trim(), ...otherNotes]
      .filter((entry) => entry.length > 0)
      .join("\n")
      .slice(0, 1000);

    const fd = new FormData();
    fd.set("category", category);
    fd.set("title", title);
    fd.set("description", combinedDescription);
    fd.set("scheduledDate", scheduledDate);
    fd.set("scheduledTime", scheduledTime);
    fd.set("timezone", timezone);
    fd.set("notifyDaysBefore", notifyDaysBefore);
    fd.set("notifyAtTime", notifyAtTime);
    fd.set("clinicianOrFacility", clinicianOrFacility);
    fd.set(
      "relatedEncounterId",
      relatedEncounterId === "__other__" ? "" : relatedEncounterId
    );
    fd.set(
      "relatedMedicationId",
      relatedMedicationId === "__other__" ? "" : relatedMedicationId
    );
    fd.set(
      "relatedLabResultId",
      relatedLabResultId === "__other__" ? "" : relatedLabResultId
    );
    fd.set(
      "relatedMeasurementId",
      relatedMeasurementId === "__other__" ? "" : relatedMeasurementId
    );
    fd.set(
      "allowCompletedMedicationRefill",
      allowCompletedRefill ? "true" : "false"
    );

    const res = editingReminder
      ? await updateReminderAction(editingReminder.id, fd)
      : await createReminderAction(fd);

    setIsSubmitting(false);
    if (res.status === "error") {
      setFeedback({
        type: "error",
        message: res.message ?? "Unable to save reminder.",
      });
      setFieldErrors(res.fieldErrors ?? {});
      return;
    }

    setFeedback({
      type: "success",
      message: res.message ?? "Reminder saved.",
    });
    setIsFormOpen(false);
    resetFormToNew();
    router.refresh();
  }

  async function handleRescheduleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!reschedulingReminder) return;

    setIsSubmitting(true);
    setFeedback(null);
    setFieldErrors({});

    const fd = new FormData();
    fd.set("scheduledDate", rescheduleDate);
    fd.set("scheduledTime", rescheduleTime);
    fd.set("timezone", reschedulingReminder.timezone);
    fd.set("statusNotes", rescheduleNotes);

    const res = await rescheduleReminderAction(reschedulingReminder.id, fd);
    setIsSubmitting(false);

    if (res.status === "error") {
      setFeedback({
        type: "error",
        message: res.message ?? "Unable to reschedule reminder.",
      });
      setFieldErrors(res.fieldErrors ?? {});
      return;
    }

    setFeedback({
      type: "success",
      message: res.message ?? "Reminder rescheduled.",
    });
    setReschedulingReminder(null);
    router.refresh();
  }

  async function handleQuickTransition(
    reminderId: string,
    nextStatus: "completed" | "cancelled"
  ) {
    setIsSubmitting(true);
    setFeedback(null);
    const res = await transitionReminderStatusAction(reminderId, nextStatus);
    setIsSubmitting(false);
    setFeedback({
      type: res.status === "success" ? "success" : "error",
      message: res.message ?? "Action finished.",
    });
    if (res.status === "success") {
      router.refresh();
    }
  }

  async function handleSnooze(reminderId: string, hours = 24) {
    setIsSubmitting(true);
    setFeedback(null);
    const res = await snoozeReminderAction(reminderId, hours);
    setIsSubmitting(false);
    setFeedback({
      type: res.status === "success" ? "success" : "error",
      message: res.message ?? "Action finished.",
    });
    if (res.status === "success") {
      router.refresh();
    }
  }

  async function handleDismissDelivery(deliveryId: string) {
    setIsSubmitting(true);
    const res = await acknowledgeDeliveryAction(deliveryId);
    setIsSubmitting(false);
    if (res.status === "success") {
      router.refresh();
    } else if (res.message) {
      setFeedback({ type: "error", message: res.message });
    }
  }

  async function handleSavePreferences(e: FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setFeedback(null);
    setFieldErrors({});

    const fd = new FormData();
    fd.set("inAppEnabled", prefInApp ? "true" : "false");
    fd.set("emailEnabled", prefEmail ? "true" : "false");
    fd.set("pushEnabled", prefPush ? "true" : "false");
    fd.set("defaultNotifyDaysBefore", prefDays);
    fd.set("defaultNotifyTime", prefTime);
    fd.set("timezone", prefTimezone);
    fd.set("quietHoursEnabled", prefQuietEnabled ? "true" : "false");
    fd.set("quietHoursStart", prefQuietStart);
    fd.set("quietHoursEnd", prefQuietEnd);
    for (const [cat, enabled] of Object.entries(prefCategories)) {
      fd.set(`cat_${cat}`, enabled ? "true" : "false");
    }

    const res = await saveNotificationPreferencesAction(fd);
    setIsSubmitting(false);

    if (res.status === "error") {
      setFeedback({
        type: "error",
        message: res.message ?? "Unable to save preferences.",
      });
      setFieldErrors(res.fieldErrors ?? {});
      return;
    }

    setFeedback({
      type: "success",
      message: res.message ?? "Preferences saved.",
    });
    setIsPrefsOpen(false);
    router.refresh();
  }

  const isTerminal = (status: EffectiveReminderStatus) =>
    status === "completed" || status === "cancelled";

  return (
    <div className="space-y-6">
      {/* Header */}
      <PortalPageHeader
        icon={<Bell className="h-6 w-6" />}
        badges={
          <Badge variant="info" icon={<Bell className="h-3.5 w-3.5" />}>
            Follow-Ups &amp; Refill Schedule
          </Badge>
        }
        title="Follow-Up & Medical Reminders"
        description="Manage follow-up reminders, expected medication refills, laboratory re-tests, and routine check-ups linked cleanly to your MedPass records."
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setIsPrefsOpen((v) => !v)}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              <span>Notification Preferences</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                resetFormToNew();
                setIsFormOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Reminder</span>
            </Button>
          </>
        }
      />

      {/* Important Clinical Clarification */}
      <Alert variant="info" title="Personal reminder tracker">
        MedPass reminders are personal scheduling tools—not confirmed healthcare
        appointments, laboratory requisitions, or prescription refill
        authorizations. Past-due reminders indicate only that the planned
        calendar date has passed.
      </Alert>

      {feedback ? (
        <Alert variant={feedback.type === "success" ? "verified" : "error"}>
          {feedback.message}
        </Alert>
      ) : null}

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">Upcoming</p>
            <p className="mt-1 text-[24px] font-semibold text-brand tabular-nums">
              {data.summary.upcomingCount + data.summary.scheduledCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              {data.summary.upcomingCount} within 7 days
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">Past Due</p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.overdueCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              {data.summary.snoozedCount} currently snoozed
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">Completed</p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.completedCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Historical completions preserved
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">Cancelled</p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.cancelledCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Cancelled reminders kept in log
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">In-App Alerts</p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.unreadDeliveriesCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Privacy-safe active notifications
            </p>
          </CardContent>
        </Card>
      </div>

      {/* In-App Notifications Inbox */}
      {activeDeliveries.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
              <BellRing className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <CardTitle>In-App Reminder Notifications</CardTitle>
              <CardDescription>
                Privacy-safe alerts generated on schedule without duplicate
                delivery or sensitive previews.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {activeDeliveries.map((del) => (
                <li
                  key={del.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-[13px]"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={deliveryStatusBadgeVariant(del.delivery_status)}
                      >
                        {formatDeliveryStatus(del.delivery_status)}
                      </Badge>
                      <Badge variant="neutral">
                        {formatNotificationChannel(del.channel)}
                      </Badge>
                      <span className="text-[12px] text-muted tabular-nums">
                        {formatDateValue(del.scheduled_for, true)}
                      </span>
                    </div>
                    <p className="font-semibold text-primary">
                      {del.preview_title}
                    </p>
                    <p className="text-secondary">{del.preview_body}</p>
                  </div>

                  {del.delivery_status === "delivered" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isSubmitting}
                      onClick={() => handleDismissDelivery(del.id)}
                    >
                      Dismiss
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {/* Notification Preferences Panel */}
      {isPrefsOpen ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Notification Preferences</CardTitle>
              <CardDescription>
                Configure delivery channels, default timing, timezone, quiet
                hours, and category preferences.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsPrefsOpen(false)}
              aria-label="Close notification preferences"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSavePreferences} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-border-subtle p-3">
                  <Checkbox
                    id="pref-in-app"
                    label="In-App Notifications"
                    checked={prefInApp}
                    onChange={(e) => setPrefInApp(e.target.checked)}
                  />
                  <p className="mt-1 text-[12px] text-secondary">
                    Operational inside MedPass notifications feed.
                  </p>
                </div>

                <div className="rounded-lg border border-border-subtle p-3">
                  <Checkbox
                    id="pref-email"
                    label="Email Notifications"
                    checked={prefEmail}
                    disabled={!data.channelCapabilities.emailConfigured}
                    onChange={(e) => setPrefEmail(e.target.checked)}
                  />
                  <p className="mt-1 text-[12px] text-secondary">
                    {data.channelCapabilities.emailConfigured
                      ? "Configured for external email delivery."
                      : "Requires external email provider configuration (unavailable here)."}
                  </p>
                </div>

                <div className="rounded-lg border border-border-subtle p-3">
                  <Checkbox
                    id="pref-push"
                    label="Push Notifications"
                    checked={prefPush}
                    disabled={!data.channelCapabilities.pushConfigured}
                    onChange={(e) => setPrefPush(e.target.checked)}
                  />
                  <p className="mt-1 text-[12px] text-secondary">
                    {data.channelCapabilities.pushConfigured
                      ? "Web Push keys configured."
                      : "Requires Web Push subscription & VAPID keys (unavailable here)."}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="pref-days"
                  label="Default Lead Time (Days Before)"
                  error={fieldErrors.defaultNotifyDaysBefore}
                >
                  <Input
                    id="pref-days"
                    type="number"
                    min={0}
                    max={90}
                    value={prefDays}
                    onChange={(e) => setPrefDays(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="pref-time"
                  label="Default Notification Time"
                  error={fieldErrors.defaultNotifyTime}
                >
                  <Input
                    id="pref-time"
                    type="time"
                    value={prefTime}
                    onChange={(e) => setPrefTime(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="pref-tz"
                  label="Preferred Timezone"
                  error={fieldErrors.timezone}
                >
                  <Select
                    id="pref-tz"
                    value={prefTimezone}
                    onChange={(e) => setPrefTimezone(e.target.value)}
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="rounded-lg border border-border-subtle p-4 space-y-3">
                <Checkbox
                  id="pref-quiet"
                  label="Enable Quiet Hours (holds notifications during selected window)"
                  checked={prefQuietEnabled}
                  onChange={(e) => setPrefQuietEnabled(e.target.checked)}
                />
                {prefQuietEnabled ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      id="pref-quiet-start"
                      label="Quiet Hours Start"
                      error={fieldErrors.quietHoursStart}
                    >
                      <Input
                        id="pref-quiet-start"
                        type="time"
                        value={prefQuietStart}
                        onChange={(e) => setPrefQuietStart(e.target.value)}
                      />
                    </FormField>
                    <FormField
                      id="pref-quiet-end"
                      label="Quiet Hours End"
                      error={fieldErrors.quietHoursEnd}
                    >
                      <Input
                        id="pref-quiet-end"
                        type="time"
                        value={prefQuietEnd}
                        onChange={(e) => setPrefQuietEnd(e.target.value)}
                      />
                    </FormField>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2">
                <p className="text-[13px] font-medium text-primary">
                  Category Notification Preferences
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {REMINDER_CATEGORY_OPTIONS.map((opt) => (
                    <Checkbox
                      key={opt.value}
                      id={`pref-cat-${opt.value}`}
                      label={opt.label}
                      checked={prefCategories[opt.value]}
                      onChange={(e) =>
                        setPrefCategories((prev) => ({
                          ...prev,
                          [opt.value]: e.target.checked,
                        }))
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsPrefsOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  Save Preferences
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Create / Edit Reminder Form */}
      {isFormOpen ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>
                {editingReminder ? "Edit Medical Reminder" : "Schedule Medical Reminder"}
              </CardTitle>
              <CardDescription>
                Associate optionally with an existing encounter, medication, lab
                result, or measurement without creating duplicate clinical records.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsFormOpen(false)}
              aria-label="Close reminder form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveReminder} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="rem-category"
                  label="Reminder Category"
                  error={fieldErrors.category}
                >
                  <Select
                    id="rem-category"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as ReminderCategory)
                    }
                  >
                    {REMINDER_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  id="rem-title"
                  label="Reminder Title"
                  error={fieldErrors.title}
                >
                  <Input
                    id="rem-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Cardiology follow-up / Metformin refill"
                    required
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="rem-date"
                  label={
                    category === "medication_refill"
                      ? "Expected Refill Date"
                      : "Scheduled Date"
                  }
                  error={fieldErrors.scheduledDate}
                >
                  <Input
                    id="rem-date"
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    required
                  />
                </FormField>

                <FormField
                  id="rem-time"
                  label="Preferred Time (Optional)"
                  error={fieldErrors.scheduledTime}
                >
                  <Input
                    id="rem-time"
                    type="time"
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="rem-tz"
                  label="Timezone"
                  error={fieldErrors.timezone}
                >
                  <Select
                    id="rem-tz"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="rem-notify-days"
                  label="Notify Days Before"
                  error={fieldErrors.notifyDaysBefore}
                >
                  <Input
                    id="rem-notify-days"
                    type="number"
                    min={0}
                    max={90}
                    value={notifyDaysBefore}
                    onChange={(e) => setNotifyDaysBefore(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="rem-notify-time"
                  label="Alert Time (Optional)"
                  error={fieldErrors.notifyAtTime}
                >
                  <Input
                    id="rem-notify-time"
                    type="time"
                    value={notifyAtTime}
                    onChange={(e) => setNotifyAtTime(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="rem-facility"
                  label="Clinician or Facility (Optional)"
                  error={fieldErrors.clinicianOrFacility}
                >
                  <Input
                    id="rem-facility"
                    value={clinicianOrFacility}
                    onChange={(e) => setClinicianOrFacility(e.target.value)}
                    placeholder="e.g., Apollo Clinic"
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField
                  id="rem-enc"
                  label="Related Encounter (Optional)"
                  helperText={
                    data.encounters.length > 0
                      ? `${data.encounters.length} recorded encounter(s) available, or choose Other.`
                      : "No encounters recorded yet. Choose Other or add one in Encounters."
                  }
                  error={fieldErrors.relatedEncounterId}
                >
                  <Select
                    id="rem-enc"
                    value={relatedEncounterId}
                    onChange={(e) => {
                      setRelatedEncounterId(e.target.value);
                      if (e.target.value !== "__other__") {
                        setOtherEncounterNote("");
                      }
                    }}
                  >
                    <option value="">
                      {data.encounters.length > 0
                        ? `None (${data.encounters.length} available)`
                        : "None (no encounters yet)"}
                    </option>
                    {data.encounters.map((enc) => (
                      <option key={enc.id} value={enc.id}>
                        {enc.title} ({formatDateValue(enc.encounter_date)})
                      </option>
                    ))}
                    <option value="__other__">
                      Other (not recorded in Encounters)
                    </option>
                  </Select>
                </FormField>

                <FormField
                  id="rem-med"
                  label="Related Medication (Optional)"
                  helperText={
                    data.medications.length > 0
                      ? `${data.medications.length} recorded medication(s) available, or choose Other.`
                      : "No medications recorded yet. Choose Other or add one in Medications."
                  }
                  error={fieldErrors.relatedMedicationId}
                >
                  <Select
                    id="rem-med"
                    value={relatedMedicationId}
                    onChange={(e) => {
                      setRelatedMedicationId(e.target.value);
                      if (e.target.value !== "__other__") {
                        setOtherMedicationNote("");
                      }
                    }}
                  >
                    <option value="">
                      {data.medications.length > 0
                        ? `None (${data.medications.length} available)`
                        : "None (no medications yet)"}
                    </option>
                    {data.medications.map((med) => (
                      <option key={med.id} value={med.id}>
                        {med.medication_name} ({med.status})
                      </option>
                    ))}
                    <option value="__other__">
                      Other (not recorded in Medications)
                    </option>
                  </Select>
                </FormField>

                <FormField
                  id="rem-lab"
                  label="Related Lab Result (Optional)"
                  helperText={
                    data.labResults.length > 0
                      ? `${data.labResults.length} recorded lab result(s) available, or choose Other.`
                      : "No lab results recorded yet. Choose Other or add one in Laboratory."
                  }
                  error={fieldErrors.relatedLabResultId}
                >
                  <Select
                    id="rem-lab"
                    value={relatedLabResultId}
                    onChange={(e) => {
                      setRelatedLabResultId(e.target.value);
                      if (e.target.value !== "__other__") {
                        setOtherLabNote("");
                      }
                    }}
                  >
                    <option value="">
                      {data.labResults.length > 0
                        ? `None (${data.labResults.length} available)`
                        : "None (no lab results yet)"}
                    </option>
                    {data.labResults.map((lab) => (
                      <option key={lab.id} value={lab.id}>
                        {lab.test_name} ({formatDateValue(lab.test_date)})
                      </option>
                    ))}
                    <option value="__other__">
                      Other (not recorded in Laboratory)
                    </option>
                  </Select>
                </FormField>

                <FormField
                  id="rem-meas"
                  label="Related Measurement (Optional)"
                  helperText={
                    data.measurements.length > 0
                      ? `${data.measurements.length} recorded measurement(s) available, or choose Other.`
                      : "No measurements recorded yet. Choose Other or add one in Measurements."
                  }
                  error={fieldErrors.relatedMeasurementId}
                >
                  <Select
                    id="rem-meas"
                    value={relatedMeasurementId}
                    onChange={(e) => {
                      setRelatedMeasurementId(e.target.value);
                      if (e.target.value !== "__other__") {
                        setOtherMeasurementNote("");
                      }
                    }}
                  >
                    <option value="">
                      {data.measurements.length > 0
                        ? `None (${data.measurements.length} available)`
                        : "None (no measurements yet)"}
                    </option>
                    {data.measurements.map((meas) => (
                      <option key={meas.id} value={meas.id}>
                        {formatMeasurementType(
                          meas.measurement_type,
                          meas.measurement_label
                        )}{" "}
                        ({formatMeasurementValueDisplay(meas)})
                      </option>
                    ))}
                    <option value="__other__">
                      Other (not recorded in Measurements)
                    </option>
                  </Select>
                </FormField>
              </div>

              {relatedEncounterId === "__other__" ||
              relatedMedicationId === "__other__" ||
              relatedLabResultId === "__other__" ||
              relatedMeasurementId === "__other__" ? (
                <div className="grid gap-3 rounded-lg border border-border-subtle bg-subtle/40 p-3.5 sm:grid-cols-2">
                  {relatedEncounterId === "__other__" ? (
                    <FormField
                      id="rem-other-enc"
                      label="Other Encounter Details"
                      optional
                    >
                      <Input
                        id="rem-other-enc"
                        value={otherEncounterNote}
                        onChange={(e) => setOtherEncounterNote(e.target.value)}
                        placeholder="e.g., Cardiology consultation at City Clinic"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}

                  {relatedMedicationId === "__other__" ? (
                    <FormField
                      id="rem-other-med"
                      label="Other Medication Details"
                      optional
                    >
                      <Input
                        id="rem-other-med"
                        value={otherMedicationNote}
                        onChange={(e) => setOtherMedicationNote(e.target.value)}
                        placeholder="e.g., Vitamin D3 weekly supplement"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}

                  {relatedLabResultId === "__other__" ? (
                    <FormField
                      id="rem-other-lab"
                      label="Other Lab Test Details"
                      optional
                    >
                      <Input
                        id="rem-other-lab"
                        value={otherLabNote}
                        onChange={(e) => setOtherLabNote(e.target.value)}
                        placeholder="e.g., Fasting lipid panel"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}

                  {relatedMeasurementId === "__other__" ? (
                    <FormField
                      id="rem-other-meas"
                      label="Other Measurement Details"
                      optional
                    >
                      <Input
                        id="rem-other-meas"
                        value={otherMeasurementNote}
                        onChange={(e) => setOtherMeasurementNote(e.target.value)}
                        placeholder="e.g., Morning blood pressure check"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}
                </div>
              ) : null}

              {category === "medication_refill" && isSelectedMedInactive ? (
                <div className="rounded-lg border border-caution-border bg-caution-bg p-3 space-y-2">
                  <p className="text-[13px] font-medium text-primary">
                    {selectedMedication?.medication_name} is currently marked{" "}
                    <strong>{selectedMedication?.status}</strong>.
                  </p>
                  <Checkbox
                    id="rem-allow-inactive-refill"
                    label="Explicitly confirm scheduling a refill reminder for a completed/discontinued medication"
                    checked={allowCompletedRefill}
                    onChange={(e) => setAllowCompletedRefill(e.target.checked)}
                  />
                </div>
              ) : null}

              <FormField
                id="rem-desc"
                label="Instructions / Notes (Optional)"
                error={fieldErrors.description}
              >
                <Textarea
                  id="rem-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional fasting notes, questions for the clinician, or pharmacy notes"
                />
              </FormField>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsFormOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {editingReminder ? "Save Reminder" : "Schedule Reminder"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Reschedule Modal / Inline Panel */}
      {reschedulingReminder ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>
                Reschedule: {reschedulingReminder.title}
              </CardTitle>
              <CardDescription>
                Original scheduled date (
                {formatDateValue(reschedulingReminder.original_scheduled_date)})
                will remain preserved in your history.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setReschedulingReminder(null)}
              aria-label="Close reschedule panel"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRescheduleSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="resched-date"
                  label="New Scheduled Date"
                  error={fieldErrors.scheduledDate}
                >
                  <Input
                    id="resched-date"
                    type="date"
                    value={rescheduleDate}
                    onChange={(e) => setRescheduleDate(e.target.value)}
                    required
                  />
                </FormField>
                <FormField
                  id="resched-time"
                  label="New Time (Optional)"
                  error={fieldErrors.scheduledTime}
                >
                  <Input
                    id="resched-time"
                    type="time"
                    value={rescheduleTime}
                    onChange={(e) => setRescheduleTime(e.target.value)}
                  />
                </FormField>
              </div>

              <FormField
                id="resched-note"
                label="Reschedule Reason / Note (Optional)"
              >
                <Input
                  id="resched-note"
                  value={rescheduleNotes}
                  onChange={(e) => setRescheduleNotes(e.target.value)}
                  placeholder="Optional reason for rescheduling"
                />
              </FormField>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setReschedulingReminder(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  Confirm Reschedule
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Filter & Search Bar */}
      <Card>
        <CardHeader>
          <CardTitle>Reminder Schedule &amp; History</CardTitle>
          <CardDescription>
            Filter upcoming, past-due, snoozed, completed, or cancelled reminders
            across categories and dates.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative sm:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, instructions, medication, lab, or encounter..."
                aria-label="Search reminders"
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as (typeof REMINDER_FILTER_STATUSES)[number]
                )
              }
            >
              <option value="all">All statuses</option>
              <option value="active">Active (Upcoming + Past Due)</option>
              <option value="upcoming">Upcoming</option>
              <option value="overdue">Past Due</option>
              <option value="scheduled">Scheduled</option>
              <option value="snoozed">Snoozed</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>

            <Select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as ReminderCategory | "all")
              }
            >
              <option value="all">All categories</option>
              {REMINDER_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <div className="min-w-0">
              <label
                htmlFor="reminder-filter-start-date"
                className="mb-1 block text-[12px] font-medium text-secondary"
              >
                From Date (Scheduled)
              </label>
              <Input
                id="reminder-filter-start-date"
                type="date"
                aria-label="Filter start date"
                value={startDateFilter}
                max={endDateFilter || undefined}
                onChange={(e) => setStartDateFilter(e.target.value)}
                className="min-w-0"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="reminder-filter-end-date"
                className="mb-1 block text-[12px] font-medium text-secondary"
              >
                To Date (Scheduled)
              </label>
              <Input
                id="reminder-filter-end-date"
                type="date"
                aria-label="Filter end date"
                value={endDateFilter}
                min={startDateFilter || undefined}
                onChange={(e) => setEndDateFilter(e.target.value)}
                className="min-w-0"
              />
            </div>

            {query.trim() ||
            statusFilter !== "all" ||
            categoryFilter !== "all" ||
            startDateFilter ||
            endDateFilter ? (
              <div className="sm:col-span-2 flex items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                    setCategoryFilter("all");
                    setStartDateFilter("");
                    setEndDateFilter("");
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : null}
          </div>

          {filteredReminders.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5" aria-hidden="true" />}
              title={
                data.reminders.length === 0
                  ? "No medical reminders scheduled yet"
                  : "No matching reminders found"
              }
              description={
                data.reminders.length === 0
                  ? "Schedule follow-ups, medication refills, laboratory re-tests, or routine check-ups from here or directly from any clinical record."
                  : "Try clearing or widening your search, status, category, or date filters."
              }
              action={
                data.reminders.length === 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      resetFormToNew();
                      setIsFormOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Schedule First Reminder
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="space-y-3">
              {filteredReminders.map((rem) => {
                const locked = isTerminal(rem.effectiveStatus);
                return (
                  <li
                    key={rem.id}
                    className="rounded-xl border border-border-subtle bg-white p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="info">
                            {formatReminderCategory(rem.category)}
                          </Badge>
                          <Badge
                            variant={reminderStatusBadgeVariant(
                              rem.effectiveStatus
                            )}
                          >
                            {formatReminderStatus(rem.effectiveStatus)}
                          </Badge>
                          {rem.reschedule_count > 0 ? (
                            <Badge variant="neutral">
                              Rescheduled ({rem.reschedule_count}x)
                            </Badge>
                          ) : null}
                        </div>

                        <h3 className="text-[16px] font-semibold text-primary">
                          {rem.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-3 text-[12px] text-secondary tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                            Scheduled: {formatDateValue(rem.scheduled_date)}
                            {rem.scheduled_time ? ` at ${rem.scheduled_time}` : ""} (
                            {rem.timezone})
                          </span>

                          {rem.original_scheduled_date !== rem.scheduled_date ? (
                            <span>
                              Original date:{" "}
                              {formatDateValue(rem.original_scheduled_date)}
                            </span>
                          ) : null}

                          {rem.clinician_or_facility ? (
                            <span>
                              Facility/Clinician: {rem.clinician_or_facility}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {!locked ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={isSubmitting}
                            onClick={() =>
                              handleQuickTransition(rem.id, "completed")
                            }
                          >
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Complete
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isSubmitting}
                            onClick={() => openReschedule(rem)}
                          >
                            <CalendarClock
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Reschedule
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isSubmitting}
                            onClick={() => handleSnooze(rem.id, 24)}
                          >
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            Snooze 24h
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isSubmitting}
                            onClick={() => openEditForm(rem)}
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isSubmitting}
                            onClick={() =>
                              handleQuickTransition(rem.id, "cancelled")
                            }
                          >
                            <XCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Cancel
                          </Button>
                        </div>
                      ) : null}
                    </div>

                    {rem.description ? (
                      <p className="text-[13px] text-secondary">
                        {rem.description}
                      </p>
                    ) : null}

                    {/* Linked clinical modules */}
                    {rem.linkedEncounterTitle ||
                    rem.linkedMedicationName ||
                    rem.linkedLabTestName ||
                    rem.linkedMeasurementTitle ? (
                      <div className="flex flex-wrap gap-2 text-[12px]">
                        {rem.related_encounter_id && rem.linkedEncounterTitle ? (
                          <Link
                            href={`/portal/encounters?encounterId=${encodeURIComponent(
                              rem.related_encounter_id
                            )}`}
                            className="rounded-md border border-blue-accent bg-light-blue/50 px-2.5 py-1 font-medium text-brand hover:underline"
                          >
                            Encounter: {rem.linkedEncounterTitle}
                          </Link>
                        ) : null}
                        {rem.related_medication_id && rem.linkedMedicationName ? (
                          <Link
                            href={`/portal/medications?medicationId=${encodeURIComponent(
                              rem.related_medication_id
                            )}`}
                            className="rounded-md border border-blue-accent bg-light-blue/50 px-2.5 py-1 font-medium text-brand hover:underline"
                          >
                            Medication: {rem.linkedMedicationName}
                          </Link>
                        ) : null}
                        {rem.related_lab_result_id && rem.linkedLabTestName ? (
                          <Link
                            href={`/portal/laboratory?labResultId=${encodeURIComponent(
                              rem.related_lab_result_id
                            )}`}
                            className="rounded-md border border-blue-accent bg-light-blue/50 px-2.5 py-1 font-medium text-brand hover:underline"
                          >
                            Lab: {rem.linkedLabTestName}
                          </Link>
                        ) : null}
                        {rem.related_measurement_id &&
                        rem.linkedMeasurementTitle ? (
                          <Link
                            href={`/portal/measurements?measurementId=${encodeURIComponent(
                              rem.related_measurement_id
                            )}`}
                            className="rounded-md border border-blue-accent bg-light-blue/50 px-2.5 py-1 font-medium text-brand hover:underline"
                          >
                            Measurement: {rem.linkedMeasurementTitle}
                          </Link>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Lifecycle timestamps & notes */}
                    {rem.completed_at || rem.cancelled_at || rem.status_notes ? (
                      <div className="flex flex-wrap gap-3 text-[12px] text-muted tabular-nums">
                        {rem.completed_at ? (
                          <span>
                            Completed: {formatDateValue(rem.completed_at, true)}
                          </span>
                        ) : null}
                        {rem.cancelled_at ? (
                          <span>
                            Cancelled: {formatDateValue(rem.cancelled_at, true)}
                          </span>
                        ) : null}
                        {rem.status_notes ? (
                          <span>Note: {rem.status_notes}</span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
