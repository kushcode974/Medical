-- MedPass Migration 0005: Patient Data Architecture, Provenance & Audit Foundation
-- Establishes unified source classification, verification lifecycle metadata,
-- tamper-resistant patient provenance enforcement, and append-only audit logging
-- across patient measurements, medical conditions, family history, and documents.

-- 1. Extend public.medical_conditions with verification audit metadata
--    and migrate legacy 'clinician_verified' source values without altering verification status.
ALTER TABLE public.medical_conditions
  DROP CONSTRAINT IF EXISTS medical_conditions_source_valid,
  DROP CONSTRAINT IF EXISTS medical_conditions_verification_valid;

UPDATE public.medical_conditions
SET source = 'clinician_reported'
WHERE source = 'clinician_verified';

ALTER TABLE public.medical_conditions
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_notes text;

ALTER TABLE public.medical_conditions
  ADD CONSTRAINT medical_conditions_source_valid
    CHECK (source IN (
      'patient_reported',
      'clinician_reported',
      'imported_document',
      'laboratory_report',
      'hospital_record',
      'external_system',
      'system_generated',
      'unknown'
    )),
  ADD CONSTRAINT medical_conditions_verification_valid
    CHECK (verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )),
  ADD CONSTRAINT medical_conditions_verification_notes_len
    CHECK (verification_notes IS NULL OR char_length(btrim(verification_notes)) <= 1000);

CREATE INDEX IF NOT EXISTS idx_medical_conditions_patient_verification
  ON public.medical_conditions (patient_id, verification_status);

-- 2. Extend public.family_medical_history with provenance & verification metadata
ALTER TABLE public.family_medical_history
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'patient_reported',
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_notes text;

ALTER TABLE public.family_medical_history
  ADD CONSTRAINT family_medical_history_source_valid
    CHECK (source IN (
      'patient_reported',
      'clinician_reported',
      'imported_document',
      'laboratory_report',
      'hospital_record',
      'external_system',
      'system_generated',
      'unknown'
    )),
  ADD CONSTRAINT family_medical_history_verification_valid
    CHECK (verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )),
  ADD CONSTRAINT family_medical_history_verification_notes_len
    CHECK (verification_notes IS NULL OR char_length(btrim(verification_notes)) <= 1000);

-- 3. Extend public.medical_documents with provenance & verification metadata
ALTER TABLE public.medical_documents
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'patient_reported',
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_notes text;

ALTER TABLE public.medical_documents
  ADD CONSTRAINT medical_documents_source_valid
    CHECK (source IN (
      'patient_reported',
      'clinician_reported',
      'imported_document',
      'laboratory_report',
      'hospital_record',
      'external_system',
      'system_generated',
      'unknown'
    )),
  ADD CONSTRAINT medical_documents_verification_valid
    CHECK (verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )),
  ADD CONSTRAINT medical_documents_verification_notes_len
    CHECK (verification_notes IS NULL OR char_length(btrim(verification_notes)) <= 1000);

-- Permit authenticated patients to update document source classification, while keeping
-- storage_path, file metadata, patient_id, and verification metadata non-updatable via column grants.
GRANT UPDATE (source)
  ON TABLE public.medical_documents
  TO authenticated;

-- 4. Extend public.patient_profiles with measurement provenance & verification metadata
ALTER TABLE public.patient_profiles
  ADD COLUMN IF NOT EXISTS measurements_source text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS measurements_verification_status text NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS measurements_verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS measurements_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS measurements_verification_notes text;

UPDATE public.patient_profiles
SET measurements_source = 'patient_reported'
WHERE measurements_source = 'unknown'
  AND (
    height_cm IS NOT NULL
    OR weight_kg IS NOT NULL
    OR measurements_recorded_at IS NOT NULL
  );

ALTER TABLE public.patient_profiles
  ADD CONSTRAINT patient_profiles_measurements_source_valid
    CHECK (measurements_source IN (
      'patient_reported',
      'clinician_reported',
      'imported_document',
      'laboratory_report',
      'hospital_record',
      'external_system',
      'system_generated',
      'unknown'
    )),
  ADD CONSTRAINT patient_profiles_measurements_verification_valid
    CHECK (measurements_verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )),
  ADD CONSTRAINT patient_profiles_measurements_verification_notes_len
    CHECK (
      measurements_verification_notes IS NULL
      OR char_length(btrim(measurements_verification_notes)) <= 1000
    );

-- 5. Append-Only Record Change & Provenance Audit Log
--    Written exclusively by database triggers; patients have read-only RLS SELECT access.
CREATE TABLE public.medical_record_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  event_type text NOT NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL DEFAULT 'patient',
  previous_source text,
  new_source text,
  previous_verification_status text,
  new_verification_status text,
  previous_values jsonb,
  new_values jsonb,
  change_summary text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT medical_record_audit_entity_type_valid
    CHECK (entity_type IN (
      'patient_profile_measurements',
      'medical_condition',
      'family_medical_history',
      'medical_document',
      'allergy',
      'medication',
      'medical_encounter',
      'laboratory_result',
      'measurement',
      'medical_procedure',
      'immunization'
    )),
  CONSTRAINT medical_record_audit_event_type_valid
    CHECK (event_type IN (
      'created',
      'updated',
      'status_changed',
      'source_changed',
      'verification_changed',
      'deleted',
      'archived'
    )),
  CONSTRAINT medical_record_audit_actor_role_valid
    CHECK (actor_role IN ('patient', 'clinician', 'system', 'external')),
  CONSTRAINT medical_record_audit_summary_len
    CHECK (char_length(btrim(change_summary)) BETWEEN 2 AND 300)
);

CREATE INDEX idx_medical_record_audit_patient_occurred
  ON public.medical_record_audit_logs (patient_id, occurred_at DESC);

CREATE INDEX idx_medical_record_audit_entity
  ON public.medical_record_audit_logs (patient_id, entity_type, entity_id, occurred_at DESC);

REVOKE ALL ON TABLE public.medical_record_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.medical_record_audit_logs TO authenticated;
ALTER TABLE public.medical_record_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "medical_record_audit_logs_select_own"
  ON public.medical_record_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_record_audit_logs.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 6. Server/DB Provenance Integrity Guard Trigger
--    Blocks authenticated patient sessions from forging clinical verification metadata
--    or claiming clinician/system provenance, and resets verification if clinical data is edited.
CREATE OR REPLACE FUNCTION public.enforce_patient_provenance_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text := pg_catalog.coalesce(
    pg_catalog.nullif(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    pg_catalog.nullif(auth.jwt() ->> 'role', ''),
    ''
  );
BEGIN
  IF v_role <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'patient_profiles' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.measurements_source IN ('clinician_reported', 'system_generated') THEN
        RAISE EXCEPTION 'Patients cannot assign clinician_reported or system_generated source.'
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
         AND NEW.measurements_source IN ('clinician_reported', 'system_generated') THEN
        RAISE EXCEPTION 'Patients cannot assign clinician_reported or system_generated source.'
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

      -- Editing physical measurement values clears any prior clinical verification automatically.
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

  -- Child clinical entities: medical_conditions, family_medical_history, medical_documents
  IF TG_OP = 'INSERT' THEN
    IF NEW.source IN ('clinician_reported', 'system_generated') THEN
      RAISE EXCEPTION 'Patients cannot assign clinician_reported or system_generated source.'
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
       AND NEW.source IN ('clinician_reported', 'system_generated') THEN
      RAISE EXCEPTION 'Patients cannot assign clinician_reported or system_generated source.'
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

    -- Editing clinical/document attributes resets verification to unverified.
    IF TG_TABLE_NAME = 'medical_conditions' THEN
      IF NEW.condition_name IS DISTINCT FROM OLD.condition_name
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.diagnosis_date IS DISTINCT FROM OLD.diagnosis_date
         OR NEW.status IS DISTINCT FROM OLD.status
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
         OR NEW.source IS DISTINCT FROM OLD.source THEN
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

REVOKE ALL ON FUNCTION public.enforce_patient_provenance_integrity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_patient_profiles_provenance_guard
  BEFORE INSERT OR UPDATE ON public.patient_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

CREATE TRIGGER trg_medical_conditions_provenance_guard
  BEFORE INSERT OR UPDATE ON public.medical_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

CREATE TRIGGER trg_family_medical_history_provenance_guard
  BEFORE INSERT OR UPDATE ON public.family_medical_history
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

CREATE TRIGGER trg_medical_documents_provenance_guard
  BEFORE INSERT OR UPDATE ON public.medical_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

-- 7. Automatic Append-Only Audit Trigger Function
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
  v_jwt_role text := pg_catalog.coalesce(
    pg_catalog.nullif(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    pg_catalog.nullif(auth.jwt() ->> 'role', ''),
    ''
  );
BEGIN
  v_actor_role := CASE
    WHEN v_jwt_role = 'authenticated' THEN 'patient'
    ELSE 'system'
  END;

  IF TG_TABLE_NAME = 'patient_profiles' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.height_cm IS NULL AND NEW.weight_kg IS NULL AND NEW.measurements_recorded_at IS NULL THEN
        RETURN NEW;
      END IF;
      v_patient_id := NEW.id;
      v_entity_type := 'patient_profile_measurements';
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.measurements_source;
      v_new_verif := NEW.measurements_verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'height_cm', NEW.height_cm,
        'weight_kg', NEW.weight_kg,
        'measurements_recorded_at', NEW.measurements_recorded_at
      );
      v_summary := 'Baseline body measurements recorded';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.height_cm IS NOT DISTINCT FROM OLD.height_cm
         AND NEW.weight_kg IS NOT DISTINCT FROM OLD.weight_kg
         AND NEW.measurements_recorded_at IS NOT DISTINCT FROM OLD.measurements_recorded_at
         AND NEW.measurements_source IS NOT DISTINCT FROM OLD.measurements_source
         AND NEW.measurements_verification_status IS NOT DISTINCT FROM OLD.measurements_verification_status THEN
        RETURN NEW;
      END IF;
      v_patient_id := NEW.id;
      v_entity_type := 'patient_profile_measurements';
      v_entity_id := NEW.id;
      v_prev_source := OLD.measurements_source;
      v_new_source := NEW.measurements_source;
      v_prev_verif := OLD.measurements_verification_status;
      v_new_verif := NEW.measurements_verification_status;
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
        'status', NEW.status,
        'diagnosis_date', NEW.diagnosis_date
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
        'status', OLD.status,
        'diagnosis_date', OLD.diagnosis_date,
        'description', OLD.description
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'condition_name', NEW.condition_name,
        'status', NEW.status,
        'diagnosis_date', NEW.diagnosis_date,
        'description', NEW.description
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.condition_name IS NOT DISTINCT FROM OLD.condition_name
         AND NEW.status IS NOT DISTINCT FROM OLD.status
         AND NEW.diagnosis_date IS NOT DISTINCT FROM OLD.diagnosis_date
         AND NEW.description IS NOT DISTINCT FROM OLD.description THEN
        v_event_type := 'verification_changed';
        v_summary := 'Verification changed for ' || pg_catalog.left(NEW.condition_name, 140);
      ELSIF NEW.source IS DISTINCT FROM OLD.source
            AND NEW.condition_name IS NOT DISTINCT FROM OLD.condition_name
            AND NEW.status IS NOT DISTINCT FROM OLD.status
            AND NEW.diagnosis_date IS NOT DISTINCT FROM OLD.diagnosis_date
            AND NEW.description IS NOT DISTINCT FROM OLD.description THEN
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
        'status', OLD.status,
        'diagnosis_date', OLD.diagnosis_date
      );
      v_summary := 'Medical condition removed: ' || pg_catalog.left(OLD.condition_name, 140);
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
        'issuing_organization', NEW.issuing_organization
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
        'issuing_organization', OLD.issuing_organization
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'title', NEW.title,
        'category', NEW.category,
        'document_date', NEW.document_date,
        'issuing_organization', NEW.issuing_organization
      );
      IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
         AND NEW.title IS NOT DISTINCT FROM OLD.title
         AND NEW.category IS NOT DISTINCT FROM OLD.category
         AND NEW.document_date IS NOT DISTINCT FROM OLD.document_date
         AND NEW.issuing_organization IS NOT DISTINCT FROM OLD.issuing_organization
         AND NEW.issuing_authority IS NOT DISTINCT FROM OLD.issuing_authority
         AND NEW.description IS NOT DISTINCT FROM OLD.description
         AND NEW.related_condition_id IS NOT DISTINCT FROM OLD.related_condition_id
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
            AND NEW.related_condition_id IS NOT DISTINCT FROM OLD.related_condition_id THEN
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
        'document_date', OLD.document_date
      );
      v_summary := 'Medical document removed: ' || pg_catalog.left(OLD.title, 140);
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

REVOKE ALL ON FUNCTION public.log_medical_record_audit_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_patient_profiles_measurements_audit
  AFTER INSERT OR UPDATE ON public.patient_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

CREATE TRIGGER trg_medical_conditions_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.medical_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

CREATE TRIGGER trg_family_medical_history_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.family_medical_history
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

CREATE TRIGGER trg_medical_documents_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.medical_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();
