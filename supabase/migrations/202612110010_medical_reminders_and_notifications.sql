-- ============================================================================
-- MedPass Migration 0010: Stage 19 — Follow-Up & Medical Reminders
-- ============================================================================
-- Prerequisites: Migrations 0001–0009 applied.
-- Forward-only, non-destructive migration introducing:
--   1. public.patient_medical_reminders
--   2. public.patient_notification_preferences
--   3. public.patient_reminder_deliveries
-- All tables strictly enforce patient-scoped RLS, same-patient linked-record
-- ownership validation, least-privilege grants, and duplicate-delivery guards.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.preserve_reminder_original_date()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.original_scheduled_date := COALESCE(NEW.original_scheduled_date, NEW.scheduled_date);
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.original_scheduled_date := OLD.original_scheduled_date;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.preserve_reminder_original_date()
FROM PUBLIC, anon, authenticated;

-- 1. Patient Medical Reminders
CREATE TABLE IF NOT EXISTS public.patient_medical_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  category text NOT NULL,
  title text NOT NULL,
  description text,
  scheduled_date date NOT NULL,
  scheduled_time text,
  original_scheduled_date date NOT NULL,
  timezone text NOT NULL DEFAULT 'UTC',
  status text NOT NULL DEFAULT 'scheduled',
  snoozed_until timestamptz,
  notify_days_before integer NOT NULL DEFAULT 1,
  notify_at_time text,
  related_encounter_id uuid REFERENCES public.medical_encounters(id) ON DELETE SET NULL,
  related_medication_id uuid REFERENCES public.patient_medications(id) ON DELETE SET NULL,
  related_lab_result_id uuid REFERENCES public.patient_laboratory_results(id) ON DELETE SET NULL,
  related_measurement_id uuid REFERENCES public.patient_measurements(id) ON DELETE SET NULL,
  clinician_or_facility text,
  reschedule_count integer NOT NULL DEFAULT 0,
  status_notes text,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_reminders_category_valid
    CHECK (category IN (
      'medical_followup',
      'medication_refill',
      'laboratory_test',
      'routine_checkup',
      'measurement_followup',
      'other'
    )),
  CONSTRAINT patient_reminders_title_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(title)) BETWEEN 2 AND 160),
  CONSTRAINT patient_reminders_description_len
    CHECK (
      description IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(description)) <= 1000
    ),
  CONSTRAINT patient_reminders_scheduled_date_min
    CHECK (scheduled_date >= DATE '1900-01-01'),
  CONSTRAINT patient_reminders_orig_date_min
    CHECK (original_scheduled_date >= DATE '1900-01-01'),
  CONSTRAINT patient_reminders_time_format
    CHECK (
      scheduled_time IS NULL
      OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    ),
  CONSTRAINT patient_reminders_notify_time_format
    CHECK (
      notify_at_time IS NULL
      OR notify_at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    ),
  CONSTRAINT patient_reminders_tz_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(timezone)) BETWEEN 2 AND 80),
  CONSTRAINT patient_reminders_status_valid
    CHECK (status IN ('scheduled', 'snoozed', 'completed', 'cancelled')),
  CONSTRAINT patient_reminders_notify_days_range
    CHECK (notify_days_before BETWEEN 0 AND 90),
  CONSTRAINT patient_reminders_facility_len
    CHECK (
      clinician_or_facility IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(clinician_or_facility)) <= 160
    ),
  CONSTRAINT patient_reminders_reschedule_non_neg
    CHECK (reschedule_count >= 0),
  CONSTRAINT patient_reminders_status_notes_len
    CHECK (
      status_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(status_notes)) <= 500
    )
);

CREATE INDEX IF NOT EXISTS idx_patient_reminders_patient_date
  ON public.patient_medical_reminders (patient_id, status, scheduled_date ASC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_patient_active_refill_occurrence
  ON public.patient_medical_reminders (patient_id, related_medication_id, scheduled_date)
  WHERE category = 'medication_refill'
    AND related_medication_id IS NOT NULL
    AND status IN ('scheduled', 'snoozed');

-- 2. Patient Notification Preferences
CREATE TABLE IF NOT EXISTS public.patient_notification_preferences (
  patient_id uuid PRIMARY KEY REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  in_app_enabled boolean NOT NULL DEFAULT true,
  email_enabled boolean NOT NULL DEFAULT false,
  push_enabled boolean NOT NULL DEFAULT false,
  default_notify_days_before integer NOT NULL DEFAULT 1,
  default_notify_time text NOT NULL DEFAULT '09:00',
  timezone text NOT NULL DEFAULT 'UTC',
  quiet_hours_enabled boolean NOT NULL DEFAULT false,
  quiet_hours_start text,
  quiet_hours_end text,
  category_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_notif_days_range
    CHECK (default_notify_days_before BETWEEN 0 AND 90),
  CONSTRAINT patient_notif_time_format
    CHECK (default_notify_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  CONSTRAINT patient_notif_tz_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(timezone)) BETWEEN 2 AND 80),
  CONSTRAINT patient_notif_quiet_start_format
    CHECK (
      quiet_hours_start IS NULL
      OR quiet_hours_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    ),
  CONSTRAINT patient_notif_quiet_end_format
    CHECK (
      quiet_hours_end IS NULL
      OR quiet_hours_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    )
);

-- 3. Patient Reminder Notification Deliveries (with DB-enforced deduplication)
CREATE TABLE IF NOT EXISTS public.patient_reminder_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  reminder_id uuid NOT NULL REFERENCES public.patient_medical_reminders(id) ON DELETE CASCADE,
  occurrence_key text NOT NULL,
  channel text NOT NULL,
  delivery_status text NOT NULL DEFAULT 'scheduled',
  scheduled_for timestamptz NOT NULL,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  preview_title text NOT NULL,
  preview_body text NOT NULL,
  failure_reason text,
  attempt_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_reminder_deliveries_occ_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(occurrence_key)) BETWEEN 3 AND 160),
  CONSTRAINT patient_reminder_deliveries_channel_valid
    CHECK (channel IN ('in_app', 'email', 'push')),
  CONSTRAINT patient_reminder_deliveries_status_valid
    CHECK (delivery_status IN (
      'scheduled',
      'delivered',
      'acknowledged',
      'failed',
      'skipped_quiet_hours',
      'channel_unconfigured'
    )),
  CONSTRAINT patient_reminder_deliveries_title_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(preview_title)) BETWEEN 2 AND 120),
  CONSTRAINT patient_reminder_deliveries_body_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(preview_body)) BETWEEN 2 AND 240),
  CONSTRAINT patient_reminder_deliveries_failure_len
    CHECK (
      failure_reason IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(failure_reason)) <= 240
    ),
  CONSTRAINT patient_reminder_deliveries_attempts_non_neg
    CHECK (attempt_count >= 0),
  CONSTRAINT uq_reminder_delivery_dedup
    UNIQUE (reminder_id, channel, occurrence_key)
);

CREATE INDEX IF NOT EXISTS idx_patient_reminder_deliveries_patient_scheduled
  ON public.patient_reminder_deliveries (patient_id, delivery_status, scheduled_for DESC);

-- ============================================================================
-- Least-Privilege Grants & Row Level Security
-- ============================================================================

REVOKE ALL ON TABLE public.patient_medical_reminders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.patient_medical_reminders TO authenticated;
GRANT UPDATE (
  category,
  title,
  description,
  scheduled_date,
  scheduled_time,
  timezone,
  status,
  snoozed_until,
  notify_days_before,
  notify_at_time,
  related_encounter_id,
  related_medication_id,
  related_lab_result_id,
  related_measurement_id,
  clinician_or_facility,
  reschedule_count,
  status_notes,
  completed_at,
  cancelled_at
) ON TABLE public.patient_medical_reminders TO authenticated;

ALTER TABLE public.patient_medical_reminders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "patient_reminders_select_own"
  ON public.patient_medical_reminders
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_medical_reminders.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "patient_reminders_insert_own"
  ON public.patient_medical_reminders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_medical_reminders.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      patient_medical_reminders.related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.medical_encounters e
        WHERE e.id = patient_medical_reminders.related_encounter_id
          AND e.patient_id = patient_medical_reminders.patient_id
      )
    )
    AND (
      patient_medical_reminders.related_medication_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_medications m
        WHERE m.id = patient_medical_reminders.related_medication_id
          AND m.patient_id = patient_medical_reminders.patient_id
      )
    )
    AND (
      patient_medical_reminders.related_lab_result_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_laboratory_results l
        WHERE l.id = patient_medical_reminders.related_lab_result_id
          AND l.patient_id = patient_medical_reminders.patient_id
      )
    )
    AND (
      patient_medical_reminders.related_measurement_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_measurements ms
        WHERE ms.id = patient_medical_reminders.related_measurement_id
          AND ms.patient_id = patient_medical_reminders.patient_id
      )
    )
  );

CREATE POLICY "patient_reminders_update_own"
  ON public.patient_medical_reminders
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_medical_reminders.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_medical_reminders.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      patient_medical_reminders.related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.medical_encounters e
        WHERE e.id = patient_medical_reminders.related_encounter_id
          AND e.patient_id = patient_medical_reminders.patient_id
      )
    )
    AND (
      patient_medical_reminders.related_medication_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_medications m
        WHERE m.id = patient_medical_reminders.related_medication_id
          AND m.patient_id = patient_medical_reminders.patient_id
      )
    )
    AND (
      patient_medical_reminders.related_lab_result_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_laboratory_results l
        WHERE l.id = patient_medical_reminders.related_lab_result_id
          AND l.patient_id = patient_medical_reminders.patient_id
      )
    )
    AND (
      patient_medical_reminders.related_measurement_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_measurements ms
        WHERE ms.id = patient_medical_reminders.related_measurement_id
          AND ms.patient_id = patient_medical_reminders.patient_id
      )
    )
  );

CREATE POLICY "patient_reminders_delete_own"
  ON public.patient_medical_reminders
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_medical_reminders.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

REVOKE ALL ON TABLE public.patient_notification_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.patient_notification_preferences TO authenticated;
ALTER TABLE public.patient_notification_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "patient_notif_prefs_select_own"
  ON public.patient_notification_preferences
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_notification_preferences.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "patient_notif_prefs_insert_own"
  ON public.patient_notification_preferences
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_notification_preferences.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "patient_notif_prefs_update_own"
  ON public.patient_notification_preferences
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_notification_preferences.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_notification_preferences.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

REVOKE ALL ON TABLE public.patient_reminder_deliveries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.patient_reminder_deliveries TO authenticated;
GRANT UPDATE (delivery_status, delivered_at, acknowledged_at, failure_reason, attempt_count)
  ON TABLE public.patient_reminder_deliveries TO authenticated;
ALTER TABLE public.patient_reminder_deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "patient_reminder_deliveries_select_own"
  ON public.patient_reminder_deliveries
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_reminder_deliveries.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "patient_reminder_deliveries_insert_own"
  ON public.patient_reminder_deliveries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_reminder_deliveries.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM public.patient_medical_reminders r
      WHERE r.id = patient_reminder_deliveries.reminder_id
        AND r.patient_id = patient_reminder_deliveries.patient_id
    )
  );

CREATE POLICY "patient_reminder_deliveries_update_own"
  ON public.patient_reminder_deliveries
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_reminder_deliveries.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = patient_reminder_deliveries.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- Triggers
DROP TRIGGER IF EXISTS trg_patient_reminders_immutable_patient ON public.patient_medical_reminders;
CREATE TRIGGER trg_patient_reminders_immutable_patient
  BEFORE UPDATE ON public.patient_medical_reminders
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_patient_reminders_preserve_original_date ON public.patient_medical_reminders;
CREATE TRIGGER trg_patient_reminders_preserve_original_date
  BEFORE INSERT OR UPDATE ON public.patient_medical_reminders
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_reminder_original_date();

DROP TRIGGER IF EXISTS trg_patient_reminders_set_updated_at ON public.patient_medical_reminders;
CREATE TRIGGER trg_patient_reminders_set_updated_at
  BEFORE UPDATE ON public.patient_medical_reminders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_notif_prefs_immutable_patient ON public.patient_notification_preferences;
CREATE TRIGGER trg_patient_notif_prefs_immutable_patient
  BEFORE UPDATE ON public.patient_notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_patient_notif_prefs_set_updated_at ON public.patient_notification_preferences;
CREATE TRIGGER trg_patient_notif_prefs_set_updated_at
  BEFORE UPDATE ON public.patient_notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_reminder_deliveries_immutable_patient ON public.patient_reminder_deliveries;
CREATE TRIGGER trg_patient_reminder_deliveries_immutable_patient
  BEFORE UPDATE ON public.patient_reminder_deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_patient_reminder_deliveries_set_updated_at ON public.patient_reminder_deliveries;
CREATE TRIGGER trg_patient_reminder_deliveries_set_updated_at
  BEFORE UPDATE ON public.patient_reminder_deliveries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
