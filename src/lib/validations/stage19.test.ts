import { describe, expect, it } from "vitest";
import {
  buildPrivacySafeNotificationPreview,
  computeEffectiveReminderStatus,
  computeNotificationScheduledAt,
  isAllowedReminderTransition,
  isTimeWithinQuietHours,
  notificationPreferencesSchema,
  reminderCreateSchema,
  reminderRescheduleSchema,
  reminderSnoozeSchema,
  zonedDateTimeToUtc,
} from "@/lib/validations/reminders";

describe("Stage 19 reminder validation & timezone/DST scheduling", () => {
  it("validates create, reschedule, and snooze schemas", () => {
    const valid = reminderCreateSchema.safeParse({
      category: "medical_followup",
      title: "Cardiology Clinic Follow-Up",
      scheduledDate: "2026-12-20",
      scheduledTime: "10:30",
      timezone: "Asia/Kolkata",
      notifyDaysBefore: "2",
      notifyAtTime: "09:00",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.notifyDaysBefore).toBe(2);
      expect(valid.data.timezone).toBe("Asia/Kolkata");
    }

    const badTz = reminderCreateSchema.safeParse({
      category: "other",
      title: "Checkup",
      scheduledDate: "2026-12-20",
      timezone: "Mars/OlympusMons",
    });
    expect(badTz.success).toBe(false);

    expect(
      reminderRescheduleSchema.safeParse({
        scheduledDate: "2026-12-25",
        scheduledTime: "11:00",
      }).success
    ).toBe(true);

    expect(reminderSnoozeSchema.safeParse({ snoozeHours: 48 }).success).toBe(
      true
    );
    expect(reminderSnoozeSchema.safeParse({ snoozeHours: 500 }).success).toBe(
      false
    );
  });

  it("handles timezone conversion across DST boundaries accurately", () => {
    // 2026-01-15 09:00 America/New_York is EST (UTC-5) -> 14:00Z
    const winterUtc = zonedDateTimeToUtc({
      date: "2026-01-15",
      time: "09:00",
      timeZone: "America/New_York",
    });
    expect(winterUtc.toISOString()).toBe("2026-01-15T14:00:00.000Z");

    // 2026-03-09 09:00 America/New_York is EDT (UTC-4 after spring-forward) -> 13:00Z
    const springUtc = zonedDateTimeToUtc({
      date: "2026-03-09",
      time: "09:00",
      timeZone: "America/New_York",
    });
    expect(springUtc.toISOString()).toBe("2026-03-09T13:00:00.000Z");

    const scheduledAlert = computeNotificationScheduledAt({
      scheduledDate: "2026-03-10",
      notifyDaysBefore: 1,
      notifyAtTime: "09:00",
      timeZone: "America/New_York",
    });
    expect(scheduledAlert.toISOString()).toBe("2026-03-09T13:00:00.000Z");
  });

  it("computes upcoming, overdue, snoozed, and terminal lifecycle states cleanly", () => {
    const now = new Date("2026-12-11T12:00:00Z");

    expect(
      computeEffectiveReminderStatus({
        storedStatus: "scheduled",
        scheduledDate: "2026-12-10",
        scheduledTime: null,
        timezone: "UTC",
        snoozedUntil: null,
        now,
      })
    ).toBe("overdue");

    expect(
      computeEffectiveReminderStatus({
        storedStatus: "scheduled",
        scheduledDate: "2026-12-14",
        scheduledTime: "09:00",
        timezone: "UTC",
        snoozedUntil: null,
        now,
      })
    ).toBe("upcoming");

    expect(
      computeEffectiveReminderStatus({
        storedStatus: "scheduled",
        scheduledDate: "2026-12-28",
        scheduledTime: null,
        timezone: "UTC",
        snoozedUntil: null,
        now,
      })
    ).toBe("scheduled");

    expect(
      computeEffectiveReminderStatus({
        storedStatus: "snoozed",
        scheduledDate: "2026-12-10",
        scheduledTime: null,
        timezone: "UTC",
        snoozedUntil: "2026-12-12T12:00:00Z",
        now,
      })
    ).toBe("snoozed");

    expect(isAllowedReminderTransition("completed", "scheduled")).toBe(false);
    expect(isAllowedReminderTransition("cancelled", "snoozed")).toBe(false);
    expect(isAllowedReminderTransition("scheduled", "completed")).toBe(true);
  });

  it("validates quiet hours including midnight wrap and builds privacy-safe previews", () => {
    expect(
      notificationPreferencesSchema.safeParse({
        quietHoursEnabled: true,
        quietHoursStart: "22:00",
      }).success
    ).toBe(false);

    expect(
      isTimeWithinQuietHours({
        date: new Date("2026-12-11T23:30:00Z"),
        timeZone: "UTC",
        quietHoursEnabled: true,
        quietHoursStart: "22:00",
        quietHoursEnd: "07:00",
      })
    ).toBe(true);

    expect(
      isTimeWithinQuietHours({
        date: new Date("2026-12-11T10:30:00Z"),
        timeZone: "UTC",
        quietHoursEnabled: true,
        quietHoursStart: "22:00",
        quietHoursEnd: "07:00",
      })
    ).toBe(false);

    const preview = buildPrivacySafeNotificationPreview({
      category: "medication_refill",
      scheduledDate: "2026-12-20",
    });
    expect(preview.title).toBe("MedPass Medication Refill Reminder");
    expect(preview.body).toContain("2026-12-20");
    expect(preview.body).not.toContain("Metformin");
  });
});
