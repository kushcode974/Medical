-- ============================================================================
-- MedPass Migration 0008: Medical Encounter Records Foundation
-- ============================================================================
-- Establishes patient-owned Medical Encounters and integrates them with
-- existing conditions, medications, documents, provenance guards, and audit logs:
--   0. Precondition assertions verifying Stage 0-10 baseline objects
--   1. public.medical_encounters
--   2. public.medical_encounter_conditions (non-cascading FKs)
--   3. public.medical_encounter_medications (append-only event ledger)
--   4. public.medical_documents.related_encounter_id extension + RLS + grant
--   5. Integrity triggers for cross-patient ownership & medication event chains
--   6. Preserved + extended public.enforce_patient_provenance_integrity()
--   7. Preserved + extended public.log_medical_record_audit_event()
-- ============================================================================

-- 0. Baseline precondition checks (fail fast instead of assuming schema state)
DO $$
BEGIN
  IF to_regclass('public.patient_profiles') IS NULL
     OR to_regclass('public.medical_conditions') IS NULL
     OR to_regclass('public.patient_medications') IS NULL
     OR to_regclass('public.medical_documents') IS NULL
     OR to_regclass('public.medical_record_audit_logs') IS NULL THEN
    RAISE EXCEPTION 'Migration 0008 precondition failed: required Stage 0-10 patient tables do not exist.'
      USING ERRCODE = '42P01';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'prevent_child_record_reassignment'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'set_updated_at'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'enforce_patient_provenance_integrity'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'log_medical_record_audit_event'
  ) THEN
    RAISE EXCEPTION 'Migration 0008 precondition failed: required Stage 0-10 trigger functions are missing.'
      USING ERRCODE = '42883';
  END IF;
  IF to_regclass('public.medical_encounters') IS NOT NULL
     OR to_regclass('public.medical_encounter_conditions') IS NOT NULL
     OR to_regclass('public.medical_encounter_medications') IS NOT NULL THEN
    RAISE EXCEPTION 'Migration 0008 precondition failed: encounter tables already exist in public schema.'
      USING ERRCODE = '42P07';
  END IF;
END;
$$;

-- 1. Core encounter table
CREATE TABLE public.medical_encounters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  encounter_type text NOT NULL CHECK (
    encounter_type IN (
      'hospital_admission',
      'hospital_discharge',
      'clinic_consultation',
      'doctor_visit',
      'emergency_visit',
      'diagnostic_investigation',
      'laboratory_visit',
      'follow_up',
      'surgical_procedure',
      'telehealth_visit',
      'patient_reported_event',
      'other'
    )
  ),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  encounter_date date NOT NULL CHECK (encounter_date >= DATE '1900-01-01'),
  encounter_end_date date NULL CHECK (
    encounter_end_date IS NULL OR encounter_end_date >= DATE '1900-01-01'
  ),
  admission_date date NULL CHECK (
    admission_date IS NULL OR admission_date >= DATE '1900-01-01'
  ),
  discharge_date date NULL CHECK (
    discharge_date IS NULL OR discharge_date >= DATE '1900-01-01'
  ),
  status text NOT NULL DEFAULT 'completed' CHECK (
    status IN (
      'planned',
      'in_progress',
      'completed',
      'cancelled',
      'archived',
      'entered_in_error'
    )
  ),
  facility_name text NULL CHECK (
    facility_name IS NULL OR char_length(btrim(facility_name)) BETWEEN 2 AND 160
  ),
  department text NULL CHECK (
    department IS NULL OR char_length(btrim(department)) BETWEEN 2 AND 120
  ),
  clinician_name text NULL CHECK (
    clinician_name IS NULL OR char_length(btrim(clinician_name)) BETWEEN 2 AND 120
  ),
  clinician_specialty text NULL CHECK (
    clinician_specialty IS NULL OR char_length(btrim(clinician_specialty)) BETWEEN 2 AND 120
  ),
  reason_for_visit text NULL CHECK (
    reason_for_visit IS NULL OR char_length(btrim(reason_for_visit)) BETWEEN 1 AND 500
  ),
  chief_complaint text NULL CHECK (
    chief_complaint IS NULL OR char_length(btrim(chief_complaint)) BETWEEN 1 AND 500
  ),
  symptoms text NULL CHECK (
    symptoms IS NULL OR char_length(btrim(symptoms)) BETWEEN 1 AND 1000
  ),
  clinical_summary text NULL CHECK (
    clinical_summary IS NULL OR char_length(btrim(clinical_summary)) BETWEEN 1 AND 4000
  ),
  treatment_summary text NULL CHECK (
    treatment_summary IS NULL OR char_length(btrim(treatment_summary)) BETWEEN 1 AND 2000
  ),
  outcome_notes text NULL CHECK (
    outcome_notes IS NULL OR char_length(btrim(outcome_notes)) BETWEEN 1 AND 2000
  ),
  follow_up_instructions text NULL CHECK (
    follow_up_instructions IS NULL OR char_length(btrim(follow_up_instructions)) BETWEEN 1 AND 2000
  ),
  follow_up_date date NULL CHECK (
    follow_up_date IS NULL OR follow_up_date >= DATE '1900-01-01'
  ),
  patient_notes text NULL CHECK (
    patient_notes IS NULL OR char_length(btrim(patient_notes)) BETWEEN 1 AND 2000
  ),
  source text NOT NULL DEFAULT 'patient_reported' CHECK (
    source IN (
      'patient_reported',
      'imported_document',
      'laboratory_report',
      'hospital_record',
      'external_system',
      'clinician_reported',
      'system_generated',
      'unknown'
    )
  ),
  source_details text NULL CHECK (
    source_details IS NULL OR char_length(btrim(source_details)) BETWEEN 1 AND 500
  ),
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )
  ),
  verified_by text NULL CHECK (
    verified_by IS NULL OR char_length(btrim(verified_by)) BETWEEN 1 AND 120
  ),
  verified_at timestamptz NULL,
  verification_notes text NULL CHECK (
    verification_notes IS NULL OR char_length(btrim(verification_notes)) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT medical_encounters_end_after_start CHECK (
    encounter_end_date IS NULL OR encounter_end_date >= encounter_date
  ),
  CONSTRAINT medical_encounters_discharge_after_admission CHECK (
    admission_date IS NULL OR discharge_date IS NULL OR discharge_date >= admission_date
  ),
  CONSTRAINT medical_encounters_start_not_after_discharge CHECK (
    discharge_date IS NULL OR encounter_date <= discharge_date
  ),
  CONSTRAINT medical_encounters_end_not_before_admission CHECK (
    encounter_end_date IS NULL OR admission_date IS NULL OR encounter_end_date >= admission_date
  ),
  CONSTRAINT medical_encounters_end_not_before_discharge CHECK (
    encounter_end_date IS NULL OR discharge_date IS NULL OR encounter_end_date >= discharge_date
  ),
  CONSTRAINT medical_encounters_follow_up_not_before_start CHECK (
    follow_up_date IS NULL OR follow_up_date >= encounter_date
  )
);

CREATE INDEX idx_medical_encounters_patient_date
  ON public.medical_encounters (patient_id, encounter_date DESC, created_at DESC);

CREATE INDEX idx_medical_encounters_patient_status_date
  ON public.medical_encounters (patient_id, status, encounter_date DESC);

CREATE INDEX idx_medical_encounters_patient_type_date
  ON public.medical_encounters (patient_id, encounter_type, encounter_date DESC);

ALTER TABLE public.medical_encounters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.medical_encounters FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.medical_encounters TO authenticated;

CREATE POLICY medical_encounters_select_own
  ON public.medical_encounters
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounters.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY medical_encounters_insert_own
  ON public.medical_encounters
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounters.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY medical_encounters_update_own
  ON public.medical_encounters
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounters.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounters.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY medical_encounters_delete_own
  ON public.medical_encounters
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounters.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 2. Encounter <-> Condition association table (non-cascading encounter/condition FKs)
CREATE TABLE public.medical_encounter_conditions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  encounter_id uuid NOT NULL REFERENCES public.medical_encounters(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  condition_id uuid NOT NULL REFERENCES public.medical_conditions(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  relationship_type text NOT NULL DEFAULT 'addressed' CHECK (
    relationship_type IN (
      'primary_diagnosis',
      'secondary_diagnosis',
      'addressed',
      'ruled_out',
      'complication',
      'symptom_presentation',
      'monitoring',
      'follow_up'
    )
  ),
  clinical_notes text NULL CHECK (
    clinical_notes IS NULL OR char_length(btrim(clinical_notes)) BETWEEN 1 AND 1000
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_medical_encounter_conditions_pair UNIQUE (encounter_id, condition_id)
);

CREATE INDEX idx_mec_patient_encounter
  ON public.medical_encounter_conditions (patient_id, encounter_id);

CREATE INDEX idx_mec_patient_condition
  ON public.medical_encounter_conditions (patient_id, condition_id);

ALTER TABLE public.medical_encounter_conditions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.medical_encounter_conditions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.medical_encounter_conditions TO authenticated;

CREATE POLICY mec_select_own
  ON public.medical_encounter_conditions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY mec_insert_own
  ON public.medical_encounter_conditions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_encounters e
      WHERE e.id = medical_encounter_conditions.encounter_id
        AND e.patient_id = medical_encounter_conditions.patient_id
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_conditions c
      WHERE c.id = medical_encounter_conditions.condition_id
        AND c.patient_id = medical_encounter_conditions.patient_id
    )
  );

CREATE POLICY mec_update_own
  ON public.medical_encounter_conditions
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_encounters e
      WHERE e.id = medical_encounter_conditions.encounter_id
        AND e.patient_id = medical_encounter_conditions.patient_id
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_conditions c
      WHERE c.id = medical_encounter_conditions.condition_id
        AND c.patient_id = medical_encounter_conditions.patient_id
    )
  );

CREATE POLICY mec_delete_own
  ON public.medical_encounter_conditions
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 3. Encounter <-> Medication append-only lifecycle event ledger
CREATE TABLE public.medical_encounter_medications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  encounter_id uuid NOT NULL REFERENCES public.medical_encounters(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  medication_id uuid NOT NULL REFERENCES public.patient_medications(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  change_type text NOT NULL CHECK (
    change_type IN (
      'started',
      'prescribed',
      'reviewed',
      'continued',
      'dosage_changed',
      'held',
      'resumed',
      'completed',
      'discontinued',
      'corrected',
      'entered_in_error'
    )
  ),
  dosage_snapshot text NULL CHECK (
    dosage_snapshot IS NULL OR char_length(btrim(dosage_snapshot)) BETWEEN 1 AND 160
  ),
  frequency_snapshot text NULL CHECK (
    frequency_snapshot IS NULL OR char_length(btrim(frequency_snapshot)) BETWEEN 1 AND 160
  ),
  route_snapshot text NULL CHECK (
    route_snapshot IS NULL OR char_length(btrim(route_snapshot)) BETWEEN 1 AND 120
  ),
  status_snapshot text NULL CHECK (
    status_snapshot IS NULL OR status_snapshot IN (
      'prescribed',
      'active',
      'modified',
      'on_hold',
      'completed',
      'discontinued'
    )
  ),
  change_notes text NULL CHECK (
    change_notes IS NULL OR char_length(btrim(change_notes)) BETWEEN 1 AND 1000
  ),
  event_at timestamptz NOT NULL CHECK (event_at >= TIMESTAMPTZ '1900-01-01T00:00:00Z'),
  event_sequence integer NOT NULL DEFAULT 0 CHECK (event_sequence BETWEEN 1 AND 100000),
  supersedes_event_id uuid NULL REFERENCES public.medical_encounter_medications(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  source text NOT NULL DEFAULT 'patient_reported' CHECK (
    source IN (
      'patient_reported',
      'imported_document',
      'laboratory_report',
      'hospital_record',
      'external_system',
      'clinician_reported',
      'system_generated',
      'unknown'
    )
  ),
  source_details text NULL CHECK (
    source_details IS NULL OR char_length(btrim(source_details)) BETWEEN 1 AND 500
  ),
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )
  ),
  verified_by text NULL CHECK (
    verified_by IS NULL OR char_length(btrim(verified_by)) BETWEEN 1 AND 120
  ),
  verified_at timestamptz NULL,
  verification_notes text NULL CHECK (
    verification_notes IS NULL OR char_length(btrim(verification_notes)) BETWEEN 1 AND 500
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mem_no_self_supersede CHECK (
    supersedes_event_id IS NULL OR supersedes_event_id <> id
  ),
  CONSTRAINT mem_correction_change_type_consistency CHECK (
    (
      change_type IN ('corrected', 'entered_in_error')
      AND supersedes_event_id IS NOT NULL
      AND change_notes IS NOT NULL
      AND char_length(btrim(change_notes)) > 0
    )
    OR (
      change_type NOT IN ('corrected', 'entered_in_error')
      AND supersedes_event_id IS NULL
    )
  )
);

CREATE UNIQUE INDEX uq_mem_encounter_medication_event_order
  ON public.medical_encounter_medications (encounter_id, medication_id, event_at, event_sequence);

CREATE UNIQUE INDEX uq_mem_single_superseding_event
  ON public.medical_encounter_medications (supersedes_event_id)
  WHERE supersedes_event_id IS NOT NULL;

CREATE INDEX idx_mem_patient_encounter_event
  ON public.medical_encounter_medications (patient_id, encounter_id, event_at DESC, event_sequence DESC);

CREATE INDEX idx_mem_patient_medication_event
  ON public.medical_encounter_medications (patient_id, medication_id, event_at DESC, event_sequence DESC);

ALTER TABLE public.medical_encounter_medications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.medical_encounter_medications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.medical_encounter_medications TO authenticated;

CREATE POLICY mem_select_own
  ON public.medical_encounter_medications
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY mem_insert_own
  ON public.medical_encounter_medications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_encounter_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_encounters e
      WHERE e.id = medical_encounter_medications.encounter_id
        AND e.patient_id = medical_encounter_medications.patient_id
    )
    AND EXISTS (
      SELECT 1
      FROM public.patient_medications m
      WHERE m.id = medical_encounter_medications.medication_id
        AND m.patient_id = medical_encounter_medications.patient_id
    )
  );

-- 4. Extend public.medical_documents for optional encounter association
ALTER TABLE public.medical_documents
  ADD COLUMN related_encounter_id uuid REFERENCES public.medical_encounters(id) ON DELETE SET NULL;

CREATE INDEX idx_medical_documents_patient_encounter
  ON public.medical_documents (patient_id, related_encounter_id)
  WHERE related_encounter_id IS NOT NULL;

GRANT UPDATE (related_encounter_id)
ON TABLE public.medical_documents
TO authenticated;

ALTER POLICY medical_documents_insert_own
  ON public.medical_documents
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND pg_catalog.split_part(storage_path, '/', 1) = ((SELECT auth.uid())::text)
    AND (
      related_condition_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_conditions c
        WHERE c.id = medical_documents.related_condition_id
          AND c.patient_id = medical_documents.patient_id
      )
    )
    AND (
      related_allergy_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.patient_allergies a
        WHERE a.id = medical_documents.related_allergy_id
          AND a.patient_id = medical_documents.patient_id
      )
    )
    AND (
      related_medication_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.patient_medications m
        WHERE m.id = medical_documents.related_medication_id
          AND m.patient_id = medical_documents.patient_id
      )
    )
    AND (
      related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_encounters e
        WHERE e.id = medical_documents.related_encounter_id
          AND e.patient_id = medical_documents.patient_id
      )
    )
  );

ALTER POLICY medical_documents_update_own
  ON public.medical_documents
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND pg_catalog.split_part(storage_path, '/', 1) = ((SELECT auth.uid())::text)
    AND (
      related_condition_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_conditions c
        WHERE c.id = medical_documents.related_condition_id
          AND c.patient_id = medical_documents.patient_id
      )
    )
    AND (
      related_allergy_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.patient_allergies a
        WHERE a.id = medical_documents.related_allergy_id
          AND a.patient_id = medical_documents.patient_id
      )
    )
    AND (
      related_medication_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.patient_medications m
        WHERE m.id = medical_documents.related_medication_id
          AND m.patient_id = medical_documents.patient_id
      )
    )
    AND (
      related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_encounters e
        WHERE e.id = medical_documents.related_encounter_id
          AND e.patient_id = medical_documents.patient_id
      )
    )
  );

-- 5. Encounter lifecycle, ownership, sequencing & correction-chain guards
CREATE OR REPLACE FUNCTION public.validate_encounter_lifecycle_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'entered_in_error' AND (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.encounter_type IS DISTINCT FROM OLD.encounter_type
    OR NEW.title IS DISTINCT FROM OLD.title
    OR NEW.encounter_date IS DISTINCT FROM OLD.encounter_date
    OR NEW.encounter_end_date IS DISTINCT FROM OLD.encounter_end_date
    OR NEW.admission_date IS DISTINCT FROM OLD.admission_date
    OR NEW.discharge_date IS DISTINCT FROM OLD.discharge_date
    OR NEW.facility_name IS DISTINCT FROM OLD.facility_name
    OR NEW.department IS DISTINCT FROM OLD.department
    OR NEW.clinician_name IS DISTINCT FROM OLD.clinician_name
    OR NEW.clinician_specialty IS DISTINCT FROM OLD.clinician_specialty
    OR NEW.reason_for_visit IS DISTINCT FROM OLD.reason_for_visit
    OR NEW.chief_complaint IS DISTINCT FROM OLD.chief_complaint
    OR NEW.symptoms IS DISTINCT FROM OLD.symptoms
    OR NEW.clinical_summary IS DISTINCT FROM OLD.clinical_summary
    OR NEW.treatment_summary IS DISTINCT FROM OLD.treatment_summary
    OR NEW.outcome_notes IS DISTINCT FROM OLD.outcome_notes
    OR NEW.follow_up_instructions IS DISTINCT FROM OLD.follow_up_instructions
    OR NEW.follow_up_date IS DISTINCT FROM OLD.follow_up_date
    OR NEW.patient_notes IS DISTINCT FROM OLD.patient_notes
  ) THEN
    RAISE EXCEPTION 'Encounters marked entered_in_error cannot be reactivated or edited. Record a new encounter instead.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_encounter_lifecycle_transition()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_encounter_condition_link_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_enc_patient_id uuid;
  v_cond_patient_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
       OR NEW.condition_id IS DISTINCT FROM OLD.condition_id THEN
      RAISE EXCEPTION 'Encounter-condition links cannot be reassigned to another encounter or condition. Unlink and create a new link instead.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  SELECT e.patient_id INTO v_enc_patient_id
  FROM public.medical_encounters e
  WHERE e.id = NEW.encounter_id;

  IF NOT FOUND OR v_enc_patient_id <> NEW.patient_id THEN
    RAISE EXCEPTION 'Referenced encounter does not exist or belongs to another patient.'
      USING ERRCODE = '42501';
  END IF;

  SELECT c.patient_id INTO v_cond_patient_id
  FROM public.medical_conditions c
  WHERE c.id = NEW.condition_id;

  IF NOT FOUND OR v_cond_patient_id <> NEW.patient_id THEN
    RAISE EXCEPTION 'Referenced condition does not exist or belongs to another patient.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_encounter_condition_link_integrity()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_encounter_medication_event_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enc_patient_id uuid;
  v_enc_status text;
  v_med_patient_id uuid;
  v_target public.medical_encounter_medications%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
       OR NEW.medication_id IS DISTINCT FROM OLD.medication_id
       OR NEW.supersedes_event_id IS DISTINCT FROM OLD.supersedes_event_id
       OR NEW.change_type IS DISTINCT FROM OLD.change_type
       OR NEW.dosage_snapshot IS DISTINCT FROM OLD.dosage_snapshot
       OR NEW.frequency_snapshot IS DISTINCT FROM OLD.frequency_snapshot
       OR NEW.route_snapshot IS DISTINCT FROM OLD.route_snapshot
       OR NEW.status_snapshot IS DISTINCT FROM OLD.status_snapshot
       OR NEW.change_notes IS DISTINCT FROM OLD.change_notes
       OR NEW.event_at IS DISTINCT FROM OLD.event_at
       OR NEW.event_sequence IS DISTINCT FROM OLD.event_sequence THEN
      RAISE EXCEPTION 'Medication lifecycle events are append-only; clinical fields cannot be modified in place.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  SELECT e.patient_id, e.status
  INTO v_enc_patient_id, v_enc_status
  FROM public.medical_encounters e
  WHERE e.id = NEW.encounter_id;

  IF NOT FOUND OR v_enc_patient_id <> NEW.patient_id THEN
    RAISE EXCEPTION 'Referenced encounter does not exist or belongs to another patient.'
      USING ERRCODE = '42501';
  END IF;

  IF v_enc_status = 'entered_in_error' AND NEW.change_type NOT IN ('corrected', 'entered_in_error') THEN
    RAISE EXCEPTION 'New clinical medication actions cannot be recorded under an entered_in_error encounter.'
      USING ERRCODE = '23514';
  END IF;

  -- Lock parent medication row to serialize concurrent event sequencing safely
  SELECT m.patient_id
  INTO v_med_patient_id
  FROM public.patient_medications m
  WHERE m.id = NEW.medication_id
  FOR UPDATE;

  IF NOT FOUND OR v_med_patient_id <> NEW.patient_id THEN
    RAISE EXCEPTION 'Referenced medication does not exist or belongs to another patient.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.event_sequence IS NULL OR NEW.event_sequence <= 0 THEN
    SELECT COALESCE(MAX(existing_evt.event_sequence), 0) + 1
    INTO NEW.event_sequence
    FROM public.medical_encounter_medications existing_evt
    WHERE existing_evt.encounter_id = NEW.encounter_id
      AND existing_evt.medication_id = NEW.medication_id
      AND existing_evt.event_at = NEW.event_at;
  END IF;

  IF NEW.supersedes_event_id IS NOT NULL THEN
    SELECT *
    INTO v_target
    FROM public.medical_encounter_medications p
    WHERE p.id = NEW.supersedes_event_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target event for supersession does not exist.'
        USING ERRCODE = '23503';
    END IF;

    IF v_target.patient_id <> NEW.patient_id THEN
      RAISE EXCEPTION 'Cross-patient event supersession is not permitted.'
        USING ERRCODE = '42501';
    END IF;

    IF v_target.encounter_id <> NEW.encounter_id OR v_target.medication_id <> NEW.medication_id THEN
      RAISE EXCEPTION 'Superseding event must match the target encounter_id and medication_id.'
        USING ERRCODE = '22023';
    END IF;

    IF v_target.change_type = 'entered_in_error' THEN
      RAISE EXCEPTION 'An entered_in_error event cannot be superseded.'
        USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.medical_encounter_medications existing_sup
      WHERE existing_sup.supersedes_event_id = NEW.supersedes_event_id
    ) THEN
      RAISE EXCEPTION 'Target medication event has already been superseded.'
        USING ERRCODE = '23505';
    END IF;

    IF NEW.event_at < v_target.event_at
       OR (NEW.event_at = v_target.event_at AND NEW.event_sequence <= v_target.event_sequence) THEN
      RAISE EXCEPTION 'Superseding event must occur chronologically after the target event.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_encounter_medication_event_integrity()
FROM PUBLIC, anon, authenticated;

-- 6. Preserve and extend public.enforce_patient_provenance_integrity()
CREATE OR REPLACE FUNCTION public.enforce_patient_provenance_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.jwt() ->> 'role', ''),
    ''
  );
BEGIN
  IF v_role <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'patient_profiles' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.measurements_source IS NULL
         OR NEW.measurements_source NOT IN ('patient_reported', 'unknown') THEN
        RAISE EXCEPTION 'Authenticated patients may only assign patient_reported or unknown as measurement source.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.measurements_verification_status IN ('verified', 'rejected', 'requires_reconfirmation')
         OR NEW.measurements_verified_by IS NOT NULL
         OR NEW.measurements_verified_at IS NOT NULL
         OR NEW.measurements_verification_notes IS NOT NULL THEN
        RAISE EXCEPTION 'Patients cannot mark measurements as verified or supply verification metadata.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.measurements_source IS DISTINCT FROM OLD.measurements_source
         AND (
           NEW.measurements_source IS NULL
           OR NEW.measurements_source NOT IN ('patient_reported', 'unknown')
         ) THEN
        RAISE EXCEPTION 'Authenticated patients may only assign patient_reported or unknown as measurement source.'
          USING ERRCODE = '42501';
      END IF;

      IF (
        NEW.measurements_verification_status IS DISTINCT FROM OLD.measurements_verification_status
        AND NEW.measurements_verification_status NOT IN ('unverified', 'pending_review')
      )
      OR (
        NEW.measurements_verified_by IS DISTINCT FROM OLD.measurements_verified_by
        AND NEW.measurements_verified_by IS NOT NULL
      )
      OR (
        NEW.measurements_verified_at IS DISTINCT FROM OLD.measurements_verified_at
        AND NEW.measurements_verified_at IS NOT NULL
      )
      OR (
        NEW.measurements_verification_notes IS DISTINCT FROM OLD.measurements_verification_notes
        AND NEW.measurements_verification_notes IS NOT NULL
      ) THEN
        RAISE EXCEPTION 'Patients cannot modify clinical verification status or verifier metadata.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.height_cm IS DISTINCT FROM OLD.height_cm
         OR NEW.weight_kg IS DISTINCT FROM OLD.weight_kg
         OR NEW.measurements_recorded_at IS DISTINCT FROM OLD.measurements_recorded_at
         OR NEW.measurements_source IS DISTINCT FROM OLD.measurements_source THEN
        NEW.measurements_verification_status := 'unverified';
        NEW.measurements_verified_by := NULL;
        NEW.measurements_verified_at := NULL;
        NEW.measurements_verification_notes := NULL;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- Child clinical entities: medical_conditions, patient_allergies, patient_medications, family_medical_history, medical_documents, medical_encounters, medical_encounter_medications
  IF TG_OP = 'INSERT' THEN
    IF NEW.source IS NULL
       OR NEW.source NOT IN ('patient_reported', 'unknown') THEN
      RAISE EXCEPTION 'Authenticated patients may only assign patient_reported or unknown as record source.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.verification_status IN ('verified', 'rejected', 'requires_reconfirmation')
       OR NEW.verified_by IS NOT NULL
       OR NEW.verified_at IS NOT NULL
       OR NEW.verification_notes IS NOT NULL THEN
      RAISE EXCEPTION 'Patients cannot mark records as verified or supply verification metadata.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.source IS DISTINCT FROM OLD.source
       AND (
         NEW.source IS NULL
         OR NEW.source NOT IN ('patient_reported', 'unknown')
       ) THEN
      RAISE EXCEPTION 'Authenticated patients may only assign patient_reported or unknown as record source.'
        USING ERRCODE = '42501';
    END IF;

    IF (
      NEW.verification_status IS DISTINCT FROM OLD.verification_status
      AND NEW.verification_status NOT IN ('unverified', 'pending_review')
    )
    OR (
      NEW.verified_by IS DISTINCT FROM OLD.verified_by
      AND NEW.verified_by IS NOT NULL
    )
    OR (
      NEW.verified_at IS DISTINCT FROM OLD.verified_at
      AND NEW.verified_at IS NOT NULL
    )
    OR (
      NEW.verification_notes IS DISTINCT FROM OLD.verification_notes
      AND NEW.verification_notes IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Patients cannot modify clinical verification status or verifier metadata.'
        USING ERRCODE = '42501';
    END IF;

    IF TG_TABLE_NAME = 'medical_conditions' THEN
      IF NEW.condition_name IS DISTINCT FROM OLD.condition_name
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.medical_code IS DISTINCT FROM OLD.medical_code
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.diagnosis_date IS DISTINCT FROM OLD.diagnosis_date
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.severity IS DISTINCT FROM OLD.severity
         OR NEW.symptoms IS DISTINCT FROM OLD.symptoms
         OR NEW.diagnosing_clinician IS DISTINCT FROM OLD.diagnosing_clinician
         OR NEW.healthcare_organization IS DISTINCT FROM OLD.healthcare_organization
         OR NEW.treatment_notes IS DISTINCT FROM OLD.treatment_notes
         OR NEW.related_medications_summary IS DISTINCT FROM OLD.related_medications_summary
         OR NEW.related_encounters_summary IS DISTINCT FROM OLD.related_encounters_summary
         OR NEW.source IS DISTINCT FROM OLD.source THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'patient_allergies' THEN
      IF NEW.allergen_name IS DISTINCT FROM OLD.allergen_name
         OR NEW.allergen_category IS DISTINCT FROM OLD.allergen_category
         OR NEW.reaction_type IS DISTINCT FROM OLD.reaction_type
         OR NEW.symptoms IS DISTINCT FROM OLD.symptoms
         OR NEW.severity IS DISTINCT FROM OLD.severity
         OR NEW.first_reaction_date IS DISTINCT FROM OLD.first_reaction_date
         OR NEW.last_reaction_date IS DISTINCT FROM OLD.last_reaction_date
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.known_trigger IS DISTINCT FROM OLD.known_trigger
         OR NEW.notes IS DISTINCT FROM OLD.notes
         OR NEW.source IS DISTINCT FROM OLD.source THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'patient_medications' THEN
      IF NEW.medication_name IS DISTINCT FROM OLD.medication_name
         OR NEW.generic_name IS DISTINCT FROM OLD.generic_name
         OR NEW.brand_name IS DISTINCT FROM OLD.brand_name
         OR NEW.medication_category IS DISTINCT FROM OLD.medication_category
         OR NEW.medication_type IS DISTINCT FROM OLD.medication_type
         OR NEW.strength IS DISTINCT FROM OLD.strength
         OR NEW.strength_unit IS DISTINCT FROM OLD.strength_unit
         OR NEW.dosage_amount IS DISTINCT FROM OLD.dosage_amount
         OR NEW.dosage_unit IS DISTINCT FROM OLD.dosage_unit
         OR NEW.route IS DISTINCT FROM OLD.route
         OR NEW.frequency IS DISTINCT FROM OLD.frequency
         OR NEW.instructions IS DISTINCT FROM OLD.instructions
         OR NEW.administration_notes IS DISTINCT FROM OLD.administration_notes
         OR NEW.start_date IS DISTINCT FROM OLD.start_date
         OR NEW.end_date IS DISTINCT FROM OLD.end_date
         OR NEW.adherence_notes IS DISTINCT FROM OLD.adherence_notes
         OR NEW.related_condition_id IS DISTINCT FROM OLD.related_condition_id
         OR NEW.related_document_id IS DISTINCT FROM OLD.related_document_id
         OR NEW.indication IS DISTINCT FROM OLD.indication
         OR NEW.prescribing_clinician IS DISTINCT FROM OLD.prescribing_clinician
         OR NEW.prescribing_organization IS DISTINCT FROM OLD.prescribing_organization
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.discontinuation_reason IS DISTINCT FROM OLD.discontinuation_reason
         OR NEW.source IS DISTINCT FROM OLD.source THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'family_medical_history' THEN
      IF NEW.family_relationship IS DISTINCT FROM OLD.family_relationship
         OR NEW.medical_condition IS DISTINCT FROM OLD.medical_condition
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.notes IS DISTINCT FROM OLD.notes
         OR NEW.source IS DISTINCT FROM OLD.source THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'medical_documents' THEN
      IF NEW.title IS DISTINCT FROM OLD.title
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.document_date IS DISTINCT FROM OLD.document_date
         OR NEW.issuing_organization IS DISTINCT FROM OLD.issuing_organization
         OR NEW.issuing_authority IS DISTINCT FROM OLD.issuing_authority
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.related_condition_id IS DISTINCT FROM OLD.related_condition_id
         OR NEW.related_allergy_id IS DISTINCT FROM OLD.related_allergy_id
         OR NEW.related_medication_id IS DISTINCT FROM OLD.related_medication_id
         OR NEW.related_encounter_id IS DISTINCT FROM OLD.related_encounter_id
         OR NEW.source IS DISTINCT FROM OLD.source THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'medical_encounters' THEN
      IF NEW.encounter_type IS DISTINCT FROM OLD.encounter_type
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.encounter_date IS DISTINCT FROM OLD.encounter_date
         OR NEW.encounter_end_date IS DISTINCT FROM OLD.encounter_end_date
         OR NEW.admission_date IS DISTINCT FROM OLD.admission_date
         OR NEW.discharge_date IS DISTINCT FROM OLD.discharge_date
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.facility_name IS DISTINCT FROM OLD.facility_name
         OR NEW.department IS DISTINCT FROM OLD.department
         OR NEW.clinician_name IS DISTINCT FROM OLD.clinician_name
         OR NEW.clinician_specialty IS DISTINCT FROM OLD.clinician_specialty
         OR NEW.reason_for_visit IS DISTINCT FROM OLD.reason_for_visit
         OR NEW.chief_complaint IS DISTINCT FROM OLD.chief_complaint
         OR NEW.symptoms IS DISTINCT FROM OLD.symptoms
         OR NEW.clinical_summary IS DISTINCT FROM OLD.clinical_summary
         OR NEW.treatment_summary IS DISTINCT FROM OLD.treatment_summary
         OR NEW.outcome_notes IS DISTINCT FROM OLD.outcome_notes
         OR NEW.follow_up_instructions IS DISTINCT FROM OLD.follow_up_instructions
         OR NEW.follow_up_date IS DISTINCT FROM OLD.follow_up_date
         OR NEW.patient_notes IS DISTINCT FROM OLD.patient_notes
         OR NEW.source IS DISTINCT FROM OLD.source
         OR NEW.source_details IS DISTINCT FROM OLD.source_details THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'medical_encounter_medications' THEN
      IF NEW.source IS DISTINCT FROM OLD.source
         OR NEW.source_details IS DISTINCT FROM OLD.source_details THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_patient_provenance_integrity()
FROM PUBLIC, anon, authenticated;

-- 7. Preserve and extend public.log_medical_record_audit_event()
CREATE OR REPLACE FUNCTION public.log_medical_record_audit_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_patient_id uuid;
  v_entity_type text;
  v_entity_id uuid;
  v_event_type text;
  v_actor_user_id uuid := auth.uid();
  v_actor_role text;
  v_prev_source text;
  v_new_source text;
  v_prev_verif text;
  v_new_verif text;
  v_prev_values jsonb;
  v_new_values jsonb;
  v_summary text;
  v_jwt_role text := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.jwt() ->> 'role', ''),
    ''
  );
  v_meas_changed boolean := false;
  v_decl_changed boolean := false;
BEGIN
  v_actor_role := CASE
    WHEN v_jwt_role = 'authenticated' THEN 'patient'
    ELSE 'system'
  END;

  IF TG_TABLE_NAME = 'patient_profiles' THEN
    IF TG_OP = 'INSERT' THEN
      IF EXISTS (SELECT 1 FROM public.patient_profiles p WHERE p.id = NEW.id) THEN
        IF NEW.height_cm IS NOT NULL OR NEW.weight_kg IS NOT NULL OR NEW.measurements_recorded_at IS NOT NULL THEN
          INSERT INTO public.medical_record_audit_logs (
            patient_id, entity_type, entity_id, event_type, actor_user_id, actor_role,
            new_source, new_verification_status, new_values, change_summary
          ) VALUES (
            NEW.id,
            'patient_profile_measurements',
            NEW.id,
            'created',
            v_actor_user_id,
            v_actor_role,
            NEW.measurements_source,
            NEW.measurements_verification_status,
            pg_catalog.jsonb_build_object(
              'height_cm', NEW.height_cm,
              'weight_kg', NEW.weight_kg,
              'measurements_recorded_at', NEW.measurements_recorded_at
            ),
            'Baseline body measurements recorded'
          );
        END IF;

        IF NEW.allergy_declaration_status IS DISTINCT FROM 'not_recorded' THEN
          INSERT INTO public.medical_record_audit_logs (
            patient_id, entity_type, entity_id, event_type, actor_user_id, actor_role,
            previous_values, new_values, change_summary
          ) VALUES (
            NEW.id,
            'allergy',
            NEW.id,
            'status_changed',
            v_actor_user_id,
            v_actor_role,
            pg_catalog.jsonb_build_object(
              'allergy_declaration_status', 'not_recorded',
              'allergy_declaration_updated_at', NULL
            ),
            pg_catalog.jsonb_build_object(
              'allergy_declaration_status', NEW.allergy_declaration_status,
              'allergy_declaration_updated_at', NEW.allergy_declaration_updated_at
            ),
            'Allergy declaration status set to ' || NEW.allergy_declaration_status
          );
        END IF;
      END IF;
      RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
      v_meas_changed :=
        NEW.height_cm IS DISTINCT FROM OLD.height_cm
        OR NEW.weight_kg IS DISTINCT FROM OLD.weight_kg
        OR NEW.measurements_recorded_at IS DISTINCT FROM OLD.measurements_recorded_at
        OR NEW.measurements_source IS DISTINCT FROM OLD.measurements_source
        OR NEW.measurements_verification_status IS DISTINCT FROM OLD.measurements_verification_status;

      v_decl_changed :=
        NEW.allergy_declaration_status IS DISTINCT FROM OLD.allergy_declaration_status;

      IF v_meas_changed AND EXISTS (SELECT 1 FROM public.patient_profiles p WHERE p.id = NEW.id) THEN
        v_prev_values := pg_catalog.jsonb_build_object(
          'height_cm', OLD.height_cm,
          'weight_kg', OLD.weight_kg,
          'measurements_recorded_at', OLD.measurements_recorded_at
        );
        v_new_values := pg_catalog.jsonb_build_object(
          'height_cm', NEW.height_cm,
          'weight_kg', NEW.weight_kg,
          'measurements_recorded_at', NEW.measurements_recorded_at
        );
        IF OLD.height_cm IS NULL AND OLD.weight_kg IS NULL AND OLD.measurements_recorded_at IS NULL THEN
          v_event_type := 'created';
          v_summary := 'Baseline body measurements recorded';
        ELSIF NEW.measurements_verification_status IS DISTINCT FROM OLD.measurements_verification_status
              AND NEW.height_cm IS NOT DISTINCT FROM OLD.height_cm
              AND NEW.weight_kg IS NOT DISTINCT FROM OLD.weight_kg THEN
          v_event_type := 'verification_changed';
          v_summary := 'Measurement verification status updated';
        ELSIF NEW.measurements_source IS DISTINCT FROM OLD.measurements_source
              AND NEW.height_cm IS NOT DISTINCT FROM OLD.height_cm
              AND NEW.weight_kg IS NOT DISTINCT FROM OLD.weight_kg THEN
          v_event_type := 'source_changed';
          v_summary := 'Measurement source updated';
        ELSE
          v_event_type := 'updated';
          v_summary := 'Baseline body measurements updated';
        END IF;

        INSERT INTO public.medical_record_audit_logs (
          patient_id, entity_type, entity_id, event_type, actor_user_id, actor_role,
          previous_source, new_source, previous_verification_status, new_verification_status,
          previous_values, new_values, change_summary
        ) VALUES (
          NEW.id, 'patient_profile_measurements', NEW.id, v_event_type, v_actor_user_id, v_actor_role,
          OLD.measurements_source, NEW.measurements_source,
          OLD.measurements_verification_status, NEW.measurements_verification_status,
          v_prev_values, v_new_values, v_summary
        );
      END IF;

      IF v_decl_changed AND EXISTS (SELECT 1 FROM public.patient_profiles p WHERE p.id = NEW.id) THEN
        INSERT INTO public.medical_record_audit_logs (
          patient_id, entity_type, entity_id, event_type, actor_user_id, actor_role,
          previous_values, new_values, change_summary
        ) VALUES (
          NEW.id,
          'allergy',
          NEW.id,
          'status_changed',
          v_actor_user_id,
          v_actor_role,
          pg_catalog.jsonb_build_object(
            'allergy_declaration_status', OLD.allergy_declaration_status,
            'allergy_declaration_updated_at', OLD.allergy_declaration_updated_at
          ),
          pg_catalog.jsonb_build_object(
            'allergy_declaration_status', NEW.allergy_declaration_status,
            'allergy_declaration_updated_at', NEW.allergy_declaration_updated_at
          ),
          'Allergy declaration status changed from ' || OLD.allergy_declaration_status || ' to ' || NEW.allergy_declaration_status
        );
      END IF;
      RETURN NEW;
    ELSE
      RETURN OLD;
    END IF;

  ELSIF TG_TABLE_NAME = 'medical_conditions' THEN
    v_entity_type := 'medical_condition';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'condition_name', NEW.condition_name,
        'description', NEW.description,
        'medical_code', NEW.medical_code,
        'category', NEW.category,
        'diagnosis_date', NEW.diagnosis_date,
        'status', NEW.status,
        'severity', NEW.severity,
        'symptoms', NEW.symptoms,
        'diagnosing_clinician', NEW.diagnosing_clinician,
        'healthcare_organization', NEW.healthcare_organization,
        'treatment_notes', NEW.treatment_notes,
        'related_medications_summary', NEW.related_medications_summary,
        'related_encounters_summary', NEW.related_encounters_summary
      );
      v_summary := 'Medical condition recorded: ' || pg_catalog.left(NEW.condition_name, 160);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'condition_name', OLD.condition_name,
        'description', OLD.description,
        'medical_code', OLD.medical_code,
        'category', OLD.category,
        'diagnosis_date', OLD.diagnosis_date,
        'status', OLD.status,
        'severity', OLD.severity,
        'symptoms', OLD.symptoms,
        'diagnosing_clinician', OLD.diagnosing_clinician,
        'healthcare_organization', OLD.healthcare_organization,
        'treatment_notes', OLD.treatment_notes,
        'related_medications_summary', OLD.related_medications_summary,
        'related_encounters_summary', OLD.related_encounters_summary
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'condition_name', NEW.condition_name,
        'description', NEW.description,
        'medical_code', NEW.medical_code,
        'category', NEW.category,
        'diagnosis_date', NEW.diagnosis_date,
        'status', NEW.status,
        'severity', NEW.severity,
        'symptoms', NEW.symptoms,
        'diagnosing_clinician', NEW.diagnosing_clinician,
        'healthcare_organization', NEW.healthcare_organization,
        'treatment_notes', NEW.treatment_notes,
        'related_medications_summary', NEW.related_medications_summary,
        'related_encounters_summary', NEW.related_encounters_summary
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.condition_name IS NOT DISTINCT FROM OLD.condition_name
         AND NEW.description IS NOT DISTINCT FROM OLD.description
         AND NEW.medical_code IS NOT DISTINCT FROM OLD.medical_code
         AND NEW.category IS NOT DISTINCT FROM OLD.category
         AND NEW.diagnosis_date IS NOT DISTINCT FROM OLD.diagnosis_date
         AND NEW.status IS NOT DISTINCT FROM OLD.status
         AND NEW.severity IS NOT DISTINCT FROM OLD.severity
         AND NEW.symptoms IS NOT DISTINCT FROM OLD.symptoms
         AND NEW.diagnosing_clinician IS NOT DISTINCT FROM OLD.diagnosing_clinician
         AND NEW.healthcare_organization IS NOT DISTINCT FROM OLD.healthcare_organization
         AND NEW.treatment_notes IS NOT DISTINCT FROM OLD.treatment_notes
         AND NEW.related_medications_summary IS NOT DISTINCT FROM OLD.related_medications_summary
         AND NEW.related_encounters_summary IS NOT DISTINCT FROM OLD.related_encounters_summary
         AND NEW.source IS NOT DISTINCT FROM OLD.source THEN
        v_event_type := 'verification_changed';
        v_summary := 'Verification changed for ' || pg_catalog.left(NEW.condition_name, 140);
      ELSIF NEW.source IS DISTINCT FROM OLD.source
            AND NEW.condition_name IS NOT DISTINCT FROM OLD.condition_name
            AND NEW.description IS NOT DISTINCT FROM OLD.description
            AND NEW.medical_code IS NOT DISTINCT FROM OLD.medical_code
            AND NEW.category IS NOT DISTINCT FROM OLD.category
            AND NEW.diagnosis_date IS NOT DISTINCT FROM OLD.diagnosis_date
            AND NEW.status IS NOT DISTINCT FROM OLD.status
            AND NEW.severity IS NOT DISTINCT FROM OLD.severity
            AND NEW.symptoms IS NOT DISTINCT FROM OLD.symptoms
            AND NEW.diagnosing_clinician IS NOT DISTINCT FROM OLD.diagnosing_clinician
            AND NEW.healthcare_organization IS NOT DISTINCT FROM OLD.healthcare_organization
            AND NEW.treatment_notes IS NOT DISTINCT FROM OLD.treatment_notes
            AND NEW.related_medications_summary IS NOT DISTINCT FROM OLD.related_medications_summary
            AND NEW.related_encounters_summary IS NOT DISTINCT FROM OLD.related_encounters_summary THEN
        v_event_type := 'source_changed';
        v_summary := 'Source updated for ' || pg_catalog.left(NEW.condition_name, 140);
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        v_event_type := 'status_changed';
        v_summary := pg_catalog.left(NEW.condition_name, 120) || ' status changed from ' || OLD.status || ' to ' || NEW.status;
      ELSE
        v_event_type := 'updated';
        v_summary := 'Medical condition updated: ' || pg_catalog.left(NEW.condition_name, 140);
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'condition_name', OLD.condition_name,
        'description', OLD.description,
        'medical_code', OLD.medical_code,
        'category', OLD.category,
        'diagnosis_date', OLD.diagnosis_date,
        'status', OLD.status,
        'severity', OLD.severity,
        'symptoms', OLD.symptoms,
        'diagnosing_clinician', OLD.diagnosing_clinician,
        'healthcare_organization', OLD.healthcare_organization,
        'treatment_notes', OLD.treatment_notes,
        'related_medications_summary', OLD.related_medications_summary,
        'related_encounters_summary', OLD.related_encounters_summary
      );
      v_summary := 'Medical condition removed: ' || pg_catalog.left(OLD.condition_name, 140);
    END IF;

  ELSIF TG_TABLE_NAME = 'patient_allergies' THEN
    v_entity_type := 'allergy';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'allergen_name', NEW.allergen_name,
        'allergen_category', NEW.allergen_category,
        'reaction_type', NEW.reaction_type,
        'symptoms', NEW.symptoms,
        'severity', NEW.severity,
        'first_reaction_date', NEW.first_reaction_date,
        'last_reaction_date', NEW.last_reaction_date,
        'status', NEW.status,
        'known_trigger', NEW.known_trigger,
        'notes', NEW.notes
      );
      v_summary := 'Allergy / reaction recorded: ' || pg_catalog.left(NEW.allergen_name, 160);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'allergen_name', OLD.allergen_name,
        'allergen_category', OLD.allergen_category,
        'reaction_type', OLD.reaction_type,
        'symptoms', OLD.symptoms,
        'severity', OLD.severity,
        'first_reaction_date', OLD.first_reaction_date,
        'last_reaction_date', OLD.last_reaction_date,
        'status', OLD.status,
        'known_trigger', OLD.known_trigger,
        'notes', OLD.notes
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'allergen_name', NEW.allergen_name,
        'allergen_category', NEW.allergen_category,
        'reaction_type', NEW.reaction_type,
        'symptoms', NEW.symptoms,
        'severity', NEW.severity,
        'first_reaction_date', NEW.first_reaction_date,
        'last_reaction_date', NEW.last_reaction_date,
        'status', NEW.status,
        'known_trigger', NEW.known_trigger,
        'notes', NEW.notes
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.allergen_name IS NOT DISTINCT FROM OLD.allergen_name
         AND NEW.allergen_category IS NOT DISTINCT FROM OLD.allergen_category
         AND NEW.reaction_type IS NOT DISTINCT FROM OLD.reaction_type
         AND NEW.symptoms IS NOT DISTINCT FROM OLD.symptoms
         AND NEW.severity IS NOT DISTINCT FROM OLD.severity
         AND NEW.first_reaction_date IS NOT DISTINCT FROM OLD.first_reaction_date
         AND NEW.last_reaction_date IS NOT DISTINCT FROM OLD.last_reaction_date
         AND NEW.status IS NOT DISTINCT FROM OLD.status
         AND NEW.known_trigger IS NOT DISTINCT FROM OLD.known_trigger
         AND NEW.notes IS NOT DISTINCT FROM OLD.notes
         AND NEW.source IS NOT DISTINCT FROM OLD.source THEN
        v_event_type := 'verification_changed';
        v_summary := 'Verification changed for allergy: ' || pg_catalog.left(NEW.allergen_name, 140);
      ELSIF NEW.source IS DISTINCT FROM OLD.source
            AND NEW.allergen_name IS NOT DISTINCT FROM OLD.allergen_name
            AND NEW.allergen_category IS NOT DISTINCT FROM OLD.allergen_category
            AND NEW.reaction_type IS NOT DISTINCT FROM OLD.reaction_type
            AND NEW.symptoms IS NOT DISTINCT FROM OLD.symptoms
            AND NEW.severity IS NOT DISTINCT FROM OLD.severity
            AND NEW.first_reaction_date IS NOT DISTINCT FROM OLD.first_reaction_date
            AND NEW.last_reaction_date IS NOT DISTINCT FROM OLD.last_reaction_date
            AND NEW.status IS NOT DISTINCT FROM OLD.status
            AND NEW.known_trigger IS NOT DISTINCT FROM OLD.known_trigger
            AND NEW.notes IS NOT DISTINCT FROM OLD.notes THEN
        v_event_type := 'source_changed';
        v_summary := 'Source updated for allergy: ' || pg_catalog.left(NEW.allergen_name, 140);
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        v_event_type := 'status_changed';
        v_summary := pg_catalog.left(NEW.allergen_name, 120) || ' allergy status changed from ' || OLD.status || ' to ' || NEW.status;
      ELSE
        v_event_type := 'updated';
        v_summary := 'Allergy / reaction updated: ' || pg_catalog.left(NEW.allergen_name, 140);
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'allergen_name', OLD.allergen_name,
        'allergen_category', OLD.allergen_category,
        'reaction_type', OLD.reaction_type,
        'symptoms', OLD.symptoms,
        'severity', OLD.severity,
        'first_reaction_date', OLD.first_reaction_date,
        'last_reaction_date', OLD.last_reaction_date,
        'status', OLD.status,
        'known_trigger', OLD.known_trigger,
        'notes', OLD.notes
      );
      v_summary := 'Allergy / reaction removed: ' || pg_catalog.left(OLD.allergen_name, 140);
    END IF;

  ELSIF TG_TABLE_NAME = 'patient_medications' THEN
    v_entity_type := 'medication';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'medication_name', NEW.medication_name,
        'generic_name', NEW.generic_name,
        'brand_name', NEW.brand_name,
        'medication_category', NEW.medication_category,
        'medication_type', NEW.medication_type,
        'strength', NEW.strength,
        'strength_unit', NEW.strength_unit,
        'dosage_amount', NEW.dosage_amount,
        'dosage_unit', NEW.dosage_unit,
        'route', NEW.route,
        'frequency', NEW.frequency
      ) || pg_catalog.jsonb_build_object(
        'instructions', NEW.instructions,
        'administration_notes', NEW.administration_notes,
        'start_date', NEW.start_date,
        'end_date', NEW.end_date,
        'adherence_notes', NEW.adherence_notes,
        'related_condition_id', NEW.related_condition_id,
        'related_document_id', NEW.related_document_id,
        'indication', NEW.indication,
        'prescribing_clinician', NEW.prescribing_clinician,
        'prescribing_organization', NEW.prescribing_organization,
        'status', NEW.status,
        'discontinuation_reason', NEW.discontinuation_reason
      );
      v_summary := 'Medication recorded: ' || pg_catalog.left(NEW.medication_name, 160);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'medication_name', OLD.medication_name,
        'generic_name', OLD.generic_name,
        'brand_name', OLD.brand_name,
        'medication_category', OLD.medication_category,
        'medication_type', OLD.medication_type,
        'strength', OLD.strength,
        'strength_unit', OLD.strength_unit,
        'dosage_amount', OLD.dosage_amount,
        'dosage_unit', OLD.dosage_unit,
        'route', OLD.route,
        'frequency', OLD.frequency
      ) || pg_catalog.jsonb_build_object(
        'instructions', OLD.instructions,
        'administration_notes', OLD.administration_notes,
        'start_date', OLD.start_date,
        'end_date', OLD.end_date,
        'adherence_notes', OLD.adherence_notes,
        'related_condition_id', OLD.related_condition_id,
        'related_document_id', OLD.related_document_id,
        'indication', OLD.indication,
        'prescribing_clinician', OLD.prescribing_clinician,
        'prescribing_organization', OLD.prescribing_organization,
        'status', OLD.status,
        'discontinuation_reason', OLD.discontinuation_reason
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'medication_name', NEW.medication_name,
        'generic_name', NEW.generic_name,
        'brand_name', NEW.brand_name,
        'medication_category', NEW.medication_category,
        'medication_type', NEW.medication_type,
        'strength', NEW.strength,
        'strength_unit', NEW.strength_unit,
        'dosage_amount', NEW.dosage_amount,
        'dosage_unit', NEW.dosage_unit,
        'route', NEW.route,
        'frequency', NEW.frequency
      ) || pg_catalog.jsonb_build_object(
        'instructions', NEW.instructions,
        'administration_notes', NEW.administration_notes,
        'start_date', NEW.start_date,
        'end_date', NEW.end_date,
        'adherence_notes', NEW.adherence_notes,
        'related_condition_id', NEW.related_condition_id,
        'related_document_id', NEW.related_document_id,
        'indication', NEW.indication,
        'prescribing_clinician', NEW.prescribing_clinician,
        'prescribing_organization', NEW.prescribing_organization,
        'status', NEW.status,
        'discontinuation_reason', NEW.discontinuation_reason
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.medication_name IS NOT DISTINCT FROM OLD.medication_name
         AND NEW.generic_name IS NOT DISTINCT FROM OLD.generic_name
         AND NEW.brand_name IS NOT DISTINCT FROM OLD.brand_name
         AND NEW.medication_category IS NOT DISTINCT FROM OLD.medication_category
         AND NEW.medication_type IS NOT DISTINCT FROM OLD.medication_type
         AND NEW.strength IS NOT DISTINCT FROM OLD.strength
         AND NEW.strength_unit IS NOT DISTINCT FROM OLD.strength_unit
         AND NEW.dosage_amount IS NOT DISTINCT FROM OLD.dosage_amount
         AND NEW.dosage_unit IS NOT DISTINCT FROM OLD.dosage_unit
         AND NEW.route IS NOT DISTINCT FROM OLD.route
         AND NEW.frequency IS NOT DISTINCT FROM OLD.frequency
         AND NEW.instructions IS NOT DISTINCT FROM OLD.instructions
         AND NEW.administration_notes IS NOT DISTINCT FROM OLD.administration_notes
         AND NEW.start_date IS NOT DISTINCT FROM OLD.start_date
         AND NEW.end_date IS NOT DISTINCT FROM OLD.end_date
         AND NEW.adherence_notes IS NOT DISTINCT FROM OLD.adherence_notes
         AND NEW.related_condition_id IS NOT DISTINCT FROM OLD.related_condition_id
         AND NEW.related_document_id IS NOT DISTINCT FROM OLD.related_document_id
         AND NEW.indication IS NOT DISTINCT FROM OLD.indication
         AND NEW.prescribing_clinician IS NOT DISTINCT FROM OLD.prescribing_clinician
         AND NEW.prescribing_organization IS NOT DISTINCT FROM OLD.prescribing_organization
         AND NEW.status IS NOT DISTINCT FROM OLD.status
         AND NEW.discontinuation_reason IS NOT DISTINCT FROM OLD.discontinuation_reason
         AND NEW.source IS NOT DISTINCT FROM OLD.source THEN
        v_event_type := 'verification_changed';
        v_summary := 'Verification changed for medication: ' || pg_catalog.left(NEW.medication_name, 140);
      ELSIF NEW.source IS DISTINCT FROM OLD.source
            AND NEW.medication_name IS NOT DISTINCT FROM OLD.medication_name
            AND NEW.generic_name IS NOT DISTINCT FROM OLD.generic_name
            AND NEW.brand_name IS NOT DISTINCT FROM OLD.brand_name
            AND NEW.medication_category IS NOT DISTINCT FROM OLD.medication_category
            AND NEW.medication_type IS NOT DISTINCT FROM OLD.medication_type
            AND NEW.strength IS NOT DISTINCT FROM OLD.strength
            AND NEW.strength_unit IS NOT DISTINCT FROM OLD.strength_unit
            AND NEW.dosage_amount IS NOT DISTINCT FROM OLD.dosage_amount
            AND NEW.dosage_unit IS NOT DISTINCT FROM OLD.dosage_unit
            AND NEW.route IS NOT DISTINCT FROM OLD.route
            AND NEW.frequency IS NOT DISTINCT FROM OLD.frequency
            AND NEW.instructions IS NOT DISTINCT FROM OLD.instructions
            AND NEW.administration_notes IS NOT DISTINCT FROM OLD.administration_notes
            AND NEW.start_date IS NOT DISTINCT FROM OLD.start_date
            AND NEW.end_date IS NOT DISTINCT FROM OLD.end_date
            AND NEW.adherence_notes IS NOT DISTINCT FROM OLD.adherence_notes
            AND NEW.related_condition_id IS NOT DISTINCT FROM OLD.related_condition_id
            AND NEW.related_document_id IS NOT DISTINCT FROM OLD.related_document_id
            AND NEW.indication IS NOT DISTINCT FROM OLD.indication
            AND NEW.prescribing_clinician IS NOT DISTINCT FROM OLD.prescribing_clinician
            AND NEW.prescribing_organization IS NOT DISTINCT FROM OLD.prescribing_organization
            AND NEW.status IS NOT DISTINCT FROM OLD.status
            AND NEW.discontinuation_reason IS NOT DISTINCT FROM OLD.discontinuation_reason THEN
        v_event_type := 'source_changed';
        v_summary := 'Source updated for medication: ' || pg_catalog.left(NEW.medication_name, 140);
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        v_event_type := 'status_changed';
        IF NEW.status = 'discontinued' THEN
          v_summary := 'Medication discontinued: ' || pg_catalog.left(NEW.medication_name, 140);
        ELSIF NEW.status = 'completed' THEN
          v_summary := 'Medication completed: ' || pg_catalog.left(NEW.medication_name, 140);
        ELSIF NEW.status = 'on_hold' THEN
          v_summary := 'Medication placed on hold: ' || pg_catalog.left(NEW.medication_name, 140);
        ELSE
          v_summary := pg_catalog.left(NEW.medication_name, 120) || ' medication status changed from ' || OLD.status || ' to ' || NEW.status;
        END IF;
      ELSE
        v_event_type := 'updated';
        v_summary := 'Medication record updated: ' || pg_catalog.left(NEW.medication_name, 140);
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'medication_name', OLD.medication_name,
        'generic_name', OLD.generic_name,
        'brand_name', OLD.brand_name,
        'medication_category', OLD.medication_category,
        'medication_type', OLD.medication_type,
        'strength', OLD.strength,
        'strength_unit', OLD.strength_unit,
        'dosage_amount', OLD.dosage_amount,
        'dosage_unit', OLD.dosage_unit,
        'route', OLD.route,
        'frequency', OLD.frequency
      ) || pg_catalog.jsonb_build_object(
        'instructions', OLD.instructions,
        'administration_notes', OLD.administration_notes,
        'start_date', OLD.start_date,
        'end_date', OLD.end_date,
        'adherence_notes', OLD.adherence_notes,
        'related_condition_id', OLD.related_condition_id,
        'related_document_id', OLD.related_document_id,
        'indication', OLD.indication,
        'prescribing_clinician', OLD.prescribing_clinician,
        'prescribing_organization', OLD.prescribing_organization,
        'status', OLD.status,
        'discontinuation_reason', OLD.discontinuation_reason
      );
      v_summary := 'Medication record removed: ' || pg_catalog.left(OLD.medication_name, 140);
    END IF;

  ELSIF TG_TABLE_NAME = 'family_medical_history' THEN
    v_entity_type := 'family_medical_history';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'family_relationship', NEW.family_relationship,
        'medical_condition', NEW.medical_condition,
        'status', NEW.status
      );
      v_summary := 'Family medical history recorded: ' || pg_catalog.left(NEW.medical_condition, 140);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'family_relationship', OLD.family_relationship,
        'medical_condition', OLD.medical_condition,
        'status', OLD.status,
        'notes', OLD.notes
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'family_relationship', NEW.family_relationship,
        'medical_condition', NEW.medical_condition,
        'status', NEW.status,
        'notes', NEW.notes
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        v_event_type := 'verification_changed';
        v_summary := 'Family history verification updated';
      ELSIF NEW.source IS DISTINCT FROM OLD.source THEN
        v_event_type := 'source_changed';
        v_summary := 'Family history source updated';
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        v_event_type := 'status_changed';
        v_summary := 'Family history reporting status changed';
      ELSE
        v_event_type := 'updated';
        v_summary := 'Family medical history updated: ' || pg_catalog.left(NEW.medical_condition, 140);
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'family_relationship', OLD.family_relationship,
        'medical_condition', OLD.medical_condition,
        'status', OLD.status
      );
      v_summary := 'Family medical history removed: ' || pg_catalog.left(OLD.medical_condition, 140);
    END IF;

  ELSIF TG_TABLE_NAME = 'medical_documents' THEN
    v_entity_type := 'medical_document';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'title', NEW.title,
        'category', NEW.category,
        'document_date', NEW.document_date,
        'issuing_organization', NEW.issuing_organization,
        'related_condition_id', NEW.related_condition_id,
        'related_allergy_id', NEW.related_allergy_id,
        'related_medication_id', NEW.related_medication_id,
        'related_encounter_id', NEW.related_encounter_id
      );
      v_summary := 'Medical document uploaded: ' || pg_catalog.left(NEW.title, 140);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'title', OLD.title,
        'category', OLD.category,
        'document_date', OLD.document_date,
        'issuing_organization', OLD.issuing_organization,
        'related_condition_id', OLD.related_condition_id,
        'related_allergy_id', OLD.related_allergy_id,
        'related_medication_id', OLD.related_medication_id,
        'related_encounter_id', OLD.related_encounter_id
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'title', NEW.title,
        'category', NEW.category,
        'document_date', NEW.document_date,
        'issuing_organization', NEW.issuing_organization,
        'related_condition_id', NEW.related_condition_id,
        'related_allergy_id', NEW.related_allergy_id,
        'related_medication_id', NEW.related_medication_id,
        'related_encounter_id', NEW.related_encounter_id
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.title IS NOT DISTINCT FROM OLD.title
         AND NEW.category IS NOT DISTINCT FROM OLD.category
         AND NEW.document_date IS NOT DISTINCT FROM OLD.document_date
         AND NEW.issuing_organization IS NOT DISTINCT FROM OLD.issuing_organization
         AND NEW.issuing_authority IS NOT DISTINCT FROM OLD.issuing_authority
         AND NEW.description IS NOT DISTINCT FROM OLD.description
         AND NEW.related_condition_id IS NOT DISTINCT FROM OLD.related_condition_id
         AND NEW.related_allergy_id IS NOT DISTINCT FROM OLD.related_allergy_id
         AND NEW.related_medication_id IS NOT DISTINCT FROM OLD.related_medication_id
         AND NEW.related_encounter_id IS NOT DISTINCT FROM OLD.related_encounter_id
         AND NEW.source IS NOT DISTINCT FROM OLD.source THEN
        v_event_type := 'verification_changed';
        v_summary := 'Document verification updated: ' || pg_catalog.left(NEW.title, 140);
      ELSIF NEW.source IS DISTINCT FROM OLD.source
            AND NEW.title IS NOT DISTINCT FROM OLD.title
            AND NEW.category IS NOT DISTINCT FROM OLD.category
            AND NEW.document_date IS NOT DISTINCT FROM OLD.document_date
            AND NEW.issuing_organization IS NOT DISTINCT FROM OLD.issuing_organization
            AND NEW.issuing_authority IS NOT DISTINCT FROM OLD.issuing_authority
            AND NEW.description IS NOT DISTINCT FROM OLD.description
            AND NEW.related_condition_id IS NOT DISTINCT FROM OLD.related_condition_id
            AND NEW.related_allergy_id IS NOT DISTINCT FROM OLD.related_allergy_id
            AND NEW.related_medication_id IS NOT DISTINCT FROM OLD.related_medication_id
            AND NEW.related_encounter_id IS NOT DISTINCT FROM OLD.related_encounter_id THEN
        v_event_type := 'source_changed';
        v_summary := 'Document source updated: ' || pg_catalog.left(NEW.title, 140);
      ELSE
        v_event_type := 'updated';
        v_summary := 'Document metadata updated: ' || pg_catalog.left(NEW.title, 140);
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'title', OLD.title,
        'category', OLD.category,
        'document_date', OLD.document_date,
        'issuing_organization', OLD.issuing_organization,
        'related_condition_id', OLD.related_condition_id,
        'related_allergy_id', OLD.related_allergy_id,
        'related_medication_id', OLD.related_medication_id,
        'related_encounter_id', OLD.related_encounter_id
      );
      v_summary := 'Medical document removed: ' || pg_catalog.left(OLD.title, 140);
    END IF;

  ELSIF TG_TABLE_NAME = 'medical_encounters' THEN
    v_entity_type := 'medical_encounter';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'encounter_type', NEW.encounter_type,
        'title', NEW.title,
        'encounter_date', NEW.encounter_date,
        'encounter_end_date', NEW.encounter_end_date,
        'admission_date', NEW.admission_date,
        'discharge_date', NEW.discharge_date,
        'status', NEW.status,
        'facility_name', NEW.facility_name,
        'department', NEW.department,
        'clinician_name', NEW.clinician_name,
        'clinician_specialty', NEW.clinician_specialty,
        'follow_up_date', NEW.follow_up_date
      );
      v_summary := 'Medical encounter recorded: ' || pg_catalog.left(NEW.title, 140);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'encounter_type', OLD.encounter_type,
        'title', OLD.title,
        'encounter_date', OLD.encounter_date,
        'encounter_end_date', OLD.encounter_end_date,
        'admission_date', OLD.admission_date,
        'discharge_date', OLD.discharge_date,
        'status', OLD.status,
        'facility_name', OLD.facility_name,
        'department', OLD.department,
        'clinician_name', OLD.clinician_name,
        'clinician_specialty', OLD.clinician_specialty,
        'follow_up_date', OLD.follow_up_date
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'encounter_type', NEW.encounter_type,
        'title', NEW.title,
        'encounter_date', NEW.encounter_date,
        'encounter_end_date', NEW.encounter_end_date,
        'admission_date', NEW.admission_date,
        'discharge_date', NEW.discharge_date,
        'status', NEW.status,
        'facility_name', NEW.facility_name,
        'department', NEW.department,
        'clinician_name', NEW.clinician_name,
        'clinician_specialty', NEW.clinician_specialty,
        'follow_up_date', NEW.follow_up_date
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.encounter_type IS NOT DISTINCT FROM OLD.encounter_type
         AND NEW.title IS NOT DISTINCT FROM OLD.title
         AND NEW.encounter_date IS NOT DISTINCT FROM OLD.encounter_date
         AND NEW.encounter_end_date IS NOT DISTINCT FROM OLD.encounter_end_date
         AND NEW.admission_date IS NOT DISTINCT FROM OLD.admission_date
         AND NEW.discharge_date IS NOT DISTINCT FROM OLD.discharge_date
         AND NEW.status IS NOT DISTINCT FROM OLD.status
         AND NEW.facility_name IS NOT DISTINCT FROM OLD.facility_name
         AND NEW.department IS NOT DISTINCT FROM OLD.department
         AND NEW.clinician_name IS NOT DISTINCT FROM OLD.clinician_name
         AND NEW.clinician_specialty IS NOT DISTINCT FROM OLD.clinician_specialty
         AND NEW.reason_for_visit IS NOT DISTINCT FROM OLD.reason_for_visit
         AND NEW.chief_complaint IS NOT DISTINCT FROM OLD.chief_complaint
         AND NEW.symptoms IS NOT DISTINCT FROM OLD.symptoms
         AND NEW.clinical_summary IS NOT DISTINCT FROM OLD.clinical_summary
         AND NEW.treatment_summary IS NOT DISTINCT FROM OLD.treatment_summary
         AND NEW.outcome_notes IS NOT DISTINCT FROM OLD.outcome_notes
         AND NEW.follow_up_instructions IS NOT DISTINCT FROM OLD.follow_up_instructions
         AND NEW.follow_up_date IS NOT DISTINCT FROM OLD.follow_up_date
         AND NEW.patient_notes IS NOT DISTINCT FROM OLD.patient_notes
         AND NEW.source IS NOT DISTINCT FROM OLD.source
         AND NEW.source_details IS NOT DISTINCT FROM OLD.source_details THEN
        v_event_type := 'verification_changed';
        v_summary := 'Verification changed for encounter: ' || pg_catalog.left(NEW.title, 140);
      ELSIF NEW.source IS DISTINCT FROM OLD.source
            AND NEW.encounter_type IS NOT DISTINCT FROM OLD.encounter_type
            AND NEW.title IS NOT DISTINCT FROM OLD.title
            AND NEW.encounter_date IS NOT DISTINCT FROM OLD.encounter_date
            AND NEW.encounter_end_date IS NOT DISTINCT FROM OLD.encounter_end_date
            AND NEW.admission_date IS NOT DISTINCT FROM OLD.admission_date
            AND NEW.discharge_date IS NOT DISTINCT FROM OLD.discharge_date
            AND NEW.status IS NOT DISTINCT FROM OLD.status
            AND NEW.facility_name IS NOT DISTINCT FROM OLD.facility_name
            AND NEW.department IS NOT DISTINCT FROM OLD.department
            AND NEW.clinician_name IS NOT DISTINCT FROM OLD.clinician_name
            AND NEW.clinician_specialty IS NOT DISTINCT FROM OLD.clinician_specialty
            AND NEW.reason_for_visit IS NOT DISTINCT FROM OLD.reason_for_visit
            AND NEW.chief_complaint IS NOT DISTINCT FROM OLD.chief_complaint
            AND NEW.symptoms IS NOT DISTINCT FROM OLD.symptoms
            AND NEW.clinical_summary IS NOT DISTINCT FROM OLD.clinical_summary
            AND NEW.treatment_summary IS NOT DISTINCT FROM OLD.treatment_summary
            AND NEW.outcome_notes IS NOT DISTINCT FROM OLD.outcome_notes
            AND NEW.follow_up_instructions IS NOT DISTINCT FROM OLD.follow_up_instructions
            AND NEW.follow_up_date IS NOT DISTINCT FROM OLD.follow_up_date
            AND NEW.patient_notes IS NOT DISTINCT FROM OLD.patient_notes THEN
        v_event_type := 'source_changed';
        v_summary := 'Source updated for encounter: ' || pg_catalog.left(NEW.title, 140);
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NEW.status = 'archived' THEN
          v_event_type := 'archived';
          v_summary := 'Medical encounter archived: ' || pg_catalog.left(NEW.title, 140);
        ELSE
          v_event_type := 'status_changed';
          v_summary := pg_catalog.left(NEW.title, 120) || ' encounter status changed from ' || OLD.status || ' to ' || NEW.status;
        END IF;
      ELSE
        v_event_type := 'updated';
        v_summary := 'Medical encounter updated: ' || pg_catalog.left(NEW.title, 140);
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'encounter_type', OLD.encounter_type,
        'title', OLD.title,
        'encounter_date', OLD.encounter_date,
        'encounter_end_date', OLD.encounter_end_date,
        'admission_date', OLD.admission_date,
        'discharge_date', OLD.discharge_date,
        'status', OLD.status,
        'facility_name', OLD.facility_name
      );
      v_summary := 'Medical encounter removed: ' || pg_catalog.left(OLD.title, 140);
    END IF;

  ELSIF TG_TABLE_NAME = 'medical_encounter_conditions' THEN
    v_entity_type := 'medical_encounter';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.encounter_id;
      v_event_type := 'updated';
      v_new_values := pg_catalog.jsonb_build_object(
        'link_id', NEW.id,
        'encounter_id', NEW.encounter_id,
        'condition_id', NEW.condition_id,
        'relationship_type', NEW.relationship_type,
        'action', 'condition_linked'
      );
      v_summary := 'Condition linked to medical encounter (' || NEW.relationship_type || ')';
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.encounter_id;
      v_event_type := 'updated';
      v_prev_values := pg_catalog.jsonb_build_object(
        'link_id', OLD.id,
        'encounter_id', OLD.encounter_id,
        'condition_id', OLD.condition_id,
        'relationship_type', OLD.relationship_type
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'link_id', NEW.id,
        'encounter_id', NEW.encounter_id,
        'condition_id', NEW.condition_id,
        'relationship_type', NEW.relationship_type,
        'action', 'condition_link_updated'
      );
      v_summary := 'Encounter condition link updated (' || NEW.relationship_type || ')';
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.encounter_id;
      v_event_type := 'updated';
      v_prev_values := pg_catalog.jsonb_build_object(
        'link_id', OLD.id,
        'encounter_id', OLD.encounter_id,
        'condition_id', OLD.condition_id,
        'relationship_type', OLD.relationship_type,
        'action', 'condition_unlinked'
      );
      v_summary := 'Condition unlinked from medical encounter (' || OLD.relationship_type || ')';
    END IF;

  ELSIF TG_TABLE_NAME = 'medical_encounter_medications' THEN
    v_entity_type := 'medical_encounter';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.encounter_id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'event_id', NEW.id,
        'encounter_id', NEW.encounter_id,
        'medication_id', NEW.medication_id,
        'change_type', NEW.change_type,
        'dosage_snapshot', NEW.dosage_snapshot,
        'frequency_snapshot', NEW.frequency_snapshot,
        'route_snapshot', NEW.route_snapshot,
        'status_snapshot', NEW.status_snapshot,
        'event_at', NEW.event_at,
        'event_sequence', NEW.event_sequence,
        'supersedes_event_id', NEW.supersedes_event_id
      );
      IF NEW.change_type = 'corrected' THEN
        v_summary := 'Encounter medication event corrected';
      ELSIF NEW.change_type = 'entered_in_error' THEN
        v_summary := 'Encounter medication event marked entered_in_error';
      ELSE
        v_summary := 'Encounter medication event recorded: ' || NEW.change_type;
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.encounter_id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'event_id', OLD.id,
        'encounter_id', OLD.encounter_id,
        'medication_id', OLD.medication_id,
        'change_type', OLD.change_type,
        'event_at', OLD.event_at,
        'event_sequence', OLD.event_sequence
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'event_id', NEW.id,
        'encounter_id', NEW.encounter_id,
        'medication_id', NEW.medication_id,
        'change_type', NEW.change_type,
        'event_at', NEW.event_at,
        'event_sequence', NEW.event_sequence
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        v_event_type := 'verification_changed';
        v_summary := 'Encounter medication event verification updated';
      ELSIF NEW.source IS DISTINCT FROM OLD.source THEN
        v_event_type := 'source_changed';
        v_summary := 'Encounter medication event source updated';
      ELSE
        v_event_type := 'updated';
        v_summary := 'Encounter medication event metadata updated';
      END IF;
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.encounter_id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'event_id', OLD.id,
        'encounter_id', OLD.encounter_id,
        'medication_id', OLD.medication_id,
        'change_type', OLD.change_type,
        'event_at', OLD.event_at,
        'event_sequence', OLD.event_sequence,
        'supersedes_event_id', OLD.supersedes_event_id
      );
      v_summary := 'Encounter medication event removed (' || OLD.change_type || ')';
    END IF;
  END IF;

  -- Skip audit insertion if parent patient_profiles row is already being cascade-deleted.
  IF EXISTS (SELECT 1 FROM public.patient_profiles p WHERE p.id = v_patient_id) THEN
    INSERT INTO public.medical_record_audit_logs (
      patient_id,
      entity_type,
      entity_id,
      event_type,
      actor_user_id,
      actor_role,
      previous_source,
      new_source,
      previous_verification_status,
      new_verification_status,
      previous_values,
      new_values,
      change_summary
    )
    VALUES (
      v_patient_id,
      v_entity_type,
      v_entity_id,
      v_event_type,
      v_actor_user_id,
      v_actor_role,
      v_prev_source,
      v_new_source,
      v_prev_verif,
      v_new_verif,
      v_prev_values,
      v_new_values,
      v_summary
    );
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.log_medical_record_audit_event()
FROM PUBLIC, anon, authenticated;

-- 8. Attach triggers on encounter tables (deterministic alphabetical ordering)
CREATE TRIGGER trg_medical_encounters_immutable_patient
  BEFORE UPDATE ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

CREATE TRIGGER trg_medical_encounters_lifecycle_guard
  BEFORE UPDATE ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_encounter_lifecycle_transition();

CREATE TRIGGER trg_medical_encounters_provenance_guard
  BEFORE INSERT OR UPDATE ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

CREATE TRIGGER trg_medical_encounters_updated_at
  BEFORE UPDATE ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_medical_encounters_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

CREATE TRIGGER trg_mec_immutable_patient
  BEFORE UPDATE ON public.medical_encounter_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

CREATE TRIGGER trg_mec_ownership_guard
  BEFORE INSERT OR UPDATE ON public.medical_encounter_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_encounter_condition_link_integrity();

CREATE TRIGGER trg_mec_updated_at
  BEFORE UPDATE ON public.medical_encounter_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_mec_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.medical_encounter_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

CREATE TRIGGER trg_mem_immutable_patient
  BEFORE UPDATE ON public.medical_encounter_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

CREATE TRIGGER trg_mem_integrity_guard
  BEFORE INSERT OR UPDATE ON public.medical_encounter_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_encounter_medication_event_integrity();

CREATE TRIGGER trg_mem_provenance_guard
  BEFORE INSERT OR UPDATE ON public.medical_encounter_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

CREATE TRIGGER trg_mem_updated_at
  BEFORE UPDATE ON public.medical_encounter_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_mem_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.medical_encounter_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();
