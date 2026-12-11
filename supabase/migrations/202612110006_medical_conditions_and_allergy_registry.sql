-- MedPass Migration 0006: Medical Conditions Registry & Allergy / Adverse Reaction Registry
-- Transaction-safe and idempotent/retry-safe migration that:
--   1. Validates existing rows before attaching expanded/new constraints.
--   2. Extends public.medical_conditions with longitudinal registry fields and expanded lifecycle statuses.
--   3. Adds patient-level allergy declaration status + auto-maintained timestamp on public.patient_profiles.
--   4. Creates public.patient_allergies with least-privilege RLS, table/column grants, and triggers.
--   5. Extends public.medical_documents to support patient-owned allergy linking.
--   6. Strengthens Stage 8 enforce_patient_provenance_integrity() with an explicit patient-allowed source policy.
--   7. Expands Stage 8 log_medical_record_audit_event() snapshots for conditions, allergies, declarations, and documents.

BEGIN;

-- 1. Pre-migration validation of existing data before constraint updates
DO $$
DECLARE
  v_invalid_condition_count bigint;
BEGIN
  SELECT pg_catalog.count(*)
  INTO v_invalid_condition_count
  FROM public.medical_conditions
  WHERE status NOT IN (
    'active',
    'resolved',
    'remission',
    'historical',
    'under_investigation',
    'monitoring',
    'unknown'
  )
  OR condition_name IS NULL
  OR pg_catalog.char_length(pg_catalog.btrim(condition_name)) < 2;

  IF v_invalid_condition_count > 0 THEN
    RAISE EXCEPTION 'Migration 0006 aborted: % existing row(s) in public.medical_conditions violate status or name constraints.', v_invalid_condition_count;
  END IF;
END;
$$;

-- 2. Extend public.medical_conditions for longitudinal clinical registry fields
ALTER TABLE public.medical_conditions
  ADD COLUMN IF NOT EXISTS medical_code text,
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS symptoms text,
  ADD COLUMN IF NOT EXISTS diagnosing_clinician text,
  ADD COLUMN IF NOT EXISTS healthcare_organization text,
  ADD COLUMN IF NOT EXISTS treatment_notes text,
  ADD COLUMN IF NOT EXISTS related_medications_summary text,
  ADD COLUMN IF NOT EXISTS related_encounters_summary text;

-- Validate existing and backfilled condition rows against the new constraints prior to attachment
DO $$
DECLARE
  v_invalid_extended_conditions bigint;
BEGIN
  SELECT pg_catalog.count(*)
  INTO v_invalid_extended_conditions
  FROM public.medical_conditions
  WHERE category NOT IN (
    'cardiovascular',
    'respiratory',
    'endocrine_metabolic',
    'neurological',
    'gastrointestinal',
    'musculoskeletal',
    'dermatological',
    'hematologic',
    'immunologic',
    'renal_urologic',
    'infectious',
    'mental_health',
    'reproductive',
    'oncology',
    'ophthalmologic_ent',
    'genetic_congenital',
    'other'
  )
  OR severity NOT IN ('mild', 'moderate', 'severe', 'critical', 'unknown')
  OR (medical_code IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(medical_code)) > 40)
  OR (symptoms IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(symptoms)) > 1000)
  OR (diagnosing_clinician IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(diagnosing_clinician)) > 160)
  OR (healthcare_organization IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(healthcare_organization)) > 160)
  OR (treatment_notes IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(treatment_notes)) > 1000)
  OR (related_medications_summary IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(related_medications_summary)) > 500)
  OR (related_encounters_summary IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(related_encounters_summary)) > 500);

  IF v_invalid_extended_conditions > 0 THEN
    RAISE EXCEPTION 'Migration 0006 aborted: % row(s) in public.medical_conditions fail new registry constraints.', v_invalid_extended_conditions;
  END IF;
END;
$$;

ALTER TABLE public.medical_conditions
  DROP CONSTRAINT IF EXISTS medical_conditions_status_valid,
  DROP CONSTRAINT IF EXISTS medical_conditions_category_valid,
  DROP CONSTRAINT IF EXISTS medical_conditions_severity_valid,
  DROP CONSTRAINT IF EXISTS medical_conditions_code_len,
  DROP CONSTRAINT IF EXISTS medical_conditions_symptoms_len,
  DROP CONSTRAINT IF EXISTS medical_conditions_clinician_len,
  DROP CONSTRAINT IF EXISTS medical_conditions_org_len,
  DROP CONSTRAINT IF EXISTS medical_conditions_treatment_notes_len,
  DROP CONSTRAINT IF EXISTS medical_conditions_meds_summary_len,
  DROP CONSTRAINT IF EXISTS medical_conditions_encounters_summary_len;

ALTER TABLE public.medical_conditions
  ADD CONSTRAINT medical_conditions_status_valid
    CHECK (status IN (
      'active',
      'resolved',
      'remission',
      'historical',
      'under_investigation',
      'monitoring',
      'unknown'
    )),
  ADD CONSTRAINT medical_conditions_category_valid
    CHECK (category IN (
      'cardiovascular',
      'respiratory',
      'endocrine_metabolic',
      'neurological',
      'gastrointestinal',
      'musculoskeletal',
      'dermatological',
      'hematologic',
      'immunologic',
      'renal_urologic',
      'infectious',
      'mental_health',
      'reproductive',
      'oncology',
      'ophthalmologic_ent',
      'genetic_congenital',
      'other'
    )),
  ADD CONSTRAINT medical_conditions_severity_valid
    CHECK (severity IN ('mild', 'moderate', 'severe', 'critical', 'unknown')),
  ADD CONSTRAINT medical_conditions_code_len
    CHECK (medical_code IS NULL OR char_length(btrim(medical_code)) <= 40),
  ADD CONSTRAINT medical_conditions_symptoms_len
    CHECK (symptoms IS NULL OR char_length(btrim(symptoms)) <= 1000),
  ADD CONSTRAINT medical_conditions_clinician_len
    CHECK (diagnosing_clinician IS NULL OR char_length(btrim(diagnosing_clinician)) <= 160),
  ADD CONSTRAINT medical_conditions_org_len
    CHECK (healthcare_organization IS NULL OR char_length(btrim(healthcare_organization)) <= 160),
  ADD CONSTRAINT medical_conditions_treatment_notes_len
    CHECK (treatment_notes IS NULL OR char_length(btrim(treatment_notes)) <= 1000),
  ADD CONSTRAINT medical_conditions_meds_summary_len
    CHECK (related_medications_summary IS NULL OR char_length(btrim(related_medications_summary)) <= 500),
  ADD CONSTRAINT medical_conditions_encounters_summary_len
    CHECK (related_encounters_summary IS NULL OR char_length(btrim(related_encounters_summary)) <= 500);

CREATE INDEX IF NOT EXISTS idx_medical_conditions_patient_category
  ON public.medical_conditions (patient_id, category);

-- 3. Add explicit patient-level allergy declaration on public.patient_profiles
--    Distinct from an empty patient_allergies table ('not_recorded' vs 'no_known_allergies').
ALTER TABLE public.patient_profiles
  ADD COLUMN IF NOT EXISTS allergy_declaration_status text NOT NULL DEFAULT 'not_recorded',
  ADD COLUMN IF NOT EXISTS allergy_declaration_updated_at timestamptz;

DO $$
DECLARE
  v_invalid_profiles bigint;
BEGIN
  SELECT pg_catalog.count(*)
  INTO v_invalid_profiles
  FROM public.patient_profiles
  WHERE allergy_declaration_status NOT IN (
    'not_recorded',
    'known_allergies',
    'no_known_allergies',
    'unknown'
  );

  IF v_invalid_profiles > 0 THEN
    RAISE EXCEPTION 'Migration 0006 aborted: % row(s) in public.patient_profiles fail allergy_declaration_status check.', v_invalid_profiles;
  END IF;
END;
$$;

ALTER TABLE public.patient_profiles
  DROP CONSTRAINT IF EXISTS patient_profiles_allergy_declaration_valid;

ALTER TABLE public.patient_profiles
  ADD CONSTRAINT patient_profiles_allergy_declaration_valid
    CHECK (allergy_declaration_status IN (
      'not_recorded',
      'known_allergies',
      'no_known_allergies',
      'unknown'
    ));

-- Automatically maintain allergy_declaration_updated_at whenever allergy_declaration_status changes
CREATE OR REPLACE FUNCTION public.maintain_patient_allergy_declaration_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.allergy_declaration_status IS DISTINCT FROM 'not_recorded' THEN
      NEW.allergy_declaration_updated_at := pg_catalog.now();
    ELSE
      NEW.allergy_declaration_updated_at := NULL;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.allergy_declaration_status IS DISTINCT FROM OLD.allergy_declaration_status THEN
      NEW.allergy_declaration_updated_at := pg_catalog.now();
    ELSE
      NEW.allergy_declaration_updated_at := OLD.allergy_declaration_updated_at;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.maintain_patient_allergy_declaration_timestamp() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_patient_profiles_allergy_declaration_ts ON public.patient_profiles;
CREATE TRIGGER trg_patient_profiles_allergy_declaration_ts
  BEFORE INSERT OR UPDATE ON public.patient_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.maintain_patient_allergy_declaration_timestamp();

-- 4. Create public.patient_allergies registry table
CREATE TABLE IF NOT EXISTS public.patient_allergies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  allergen_name text NOT NULL,
  allergen_category text NOT NULL,
  reaction_type text NOT NULL,
  symptoms text,
  severity text NOT NULL DEFAULT 'unknown',
  first_reaction_date date,
  last_reaction_date date,
  status text NOT NULL DEFAULT 'active',
  known_trigger text,
  notes text,
  source text NOT NULL DEFAULT 'patient_reported',
  verification_status text NOT NULL DEFAULT 'unverified',
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  verification_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_allergies_name_len
    CHECK (char_length(btrim(allergen_name)) BETWEEN 2 AND 160),
  CONSTRAINT patient_allergies_category_valid
    CHECK (allergen_category IN (
      'medication',
      'food',
      'environmental',
      'insect_venom',
      'latex',
      'contrast_media',
      'other',
      'unknown'
    )),
  CONSTRAINT patient_allergies_reaction_type_valid
    CHECK (reaction_type IN (
      'suspected_allergy',
      'confirmed_allergy',
      'intolerance',
      'adverse_drug_reaction',
      'other_adverse_reaction'
    )),
  CONSTRAINT patient_allergies_severity_valid
    CHECK (severity IN ('mild', 'moderate', 'severe', 'life_threatening', 'unknown')),
  CONSTRAINT patient_allergies_status_valid
    CHECK (status IN ('active', 'historical', 'resolved', 'under_investigation')),
  CONSTRAINT patient_allergies_first_date_range
    CHECK (first_reaction_date IS NULL OR first_reaction_date >= DATE '1900-01-01'),
  CONSTRAINT patient_allergies_last_date_range
    CHECK (last_reaction_date IS NULL OR last_reaction_date >= DATE '1900-01-01'),
  CONSTRAINT patient_allergies_date_order
    CHECK (
      last_reaction_date IS NULL
      OR first_reaction_date IS NULL
      OR last_reaction_date >= first_reaction_date
    ),
  CONSTRAINT patient_allergies_symptoms_len
    CHECK (symptoms IS NULL OR char_length(btrim(symptoms)) <= 1000),
  CONSTRAINT patient_allergies_trigger_len
    CHECK (known_trigger IS NULL OR char_length(btrim(known_trigger)) <= 300),
  CONSTRAINT patient_allergies_notes_len
    CHECK (notes IS NULL OR char_length(btrim(notes)) <= 1000),
  CONSTRAINT patient_allergies_source_valid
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
  CONSTRAINT patient_allergies_verification_valid
    CHECK (verification_status IN (
      'unverified',
      'pending_review',
      'verified',
      'rejected',
      'requires_reconfirmation'
    )),
  CONSTRAINT patient_allergies_verification_notes_len
    CHECK (verification_notes IS NULL OR char_length(btrim(verification_notes)) <= 1000)
);

CREATE INDEX IF NOT EXISTS idx_patient_allergies_patient_id
  ON public.patient_allergies (patient_id);

CREATE INDEX IF NOT EXISTS idx_patient_allergies_patient_category
  ON public.patient_allergies (patient_id, allergen_category);

CREATE INDEX IF NOT EXISTS idx_patient_allergies_patient_severity
  ON public.patient_allergies (patient_id, severity);

CREATE INDEX IF NOT EXISTS idx_patient_allergies_patient_status
  ON public.patient_allergies (patient_id, status);

DROP TRIGGER IF EXISTS trg_patient_allergies_updated_at ON public.patient_allergies;
CREATE TRIGGER trg_patient_allergies_updated_at
  BEFORE UPDATE ON public.patient_allergies
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_allergies_immutable_patient ON public.patient_allergies;
CREATE TRIGGER trg_patient_allergies_immutable_patient
  BEFORE UPDATE ON public.patient_allergies
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

-- Least-privilege table and column grants on public.patient_allergies
REVOKE ALL ON TABLE public.patient_allergies FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE
  ON TABLE public.patient_allergies
  TO authenticated;
GRANT UPDATE (
  allergen_name,
  allergen_category,
  reaction_type,
  symptoms,
  severity,
  first_reaction_date,
  last_reaction_date,
  status,
  known_trigger,
  notes,
  source
)
  ON TABLE public.patient_allergies
  TO authenticated;

ALTER TABLE public.patient_allergies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "patient_allergies_select_own" ON public.patient_allergies;
CREATE POLICY "patient_allergies_select_own"
  ON public.patient_allergies
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_allergies.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "patient_allergies_insert_own" ON public.patient_allergies;
CREATE POLICY "patient_allergies_insert_own"
  ON public.patient_allergies
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_allergies.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "patient_allergies_update_own" ON public.patient_allergies;
CREATE POLICY "patient_allergies_update_own"
  ON public.patient_allergies
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_allergies.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_allergies.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "patient_allergies_delete_own" ON public.patient_allergies;
CREATE POLICY "patient_allergies_delete_own"
  ON public.patient_allergies
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_allergies.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 5. Support linking Medical Documents Vault records to patient allergies
ALTER TABLE public.medical_documents
  ADD COLUMN IF NOT EXISTS related_allergy_id uuid REFERENCES public.patient_allergies(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_medical_documents_related_allergy
  ON public.medical_documents (related_allergy_id)
  WHERE related_allergy_id IS NOT NULL;

GRANT UPDATE (related_allergy_id)
  ON TABLE public.medical_documents
  TO authenticated;

DROP POLICY IF EXISTS "medical_documents_insert_own" ON public.medical_documents;
CREATE POLICY "medical_documents_insert_own"
  ON public.medical_documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND split_part(medical_documents.storage_path, '/', 1) = (SELECT auth.uid())::text
    AND (
      medical_documents.related_condition_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_conditions c
        WHERE c.id = medical_documents.related_condition_id
          AND c.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_allergy_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.patient_allergies a
        WHERE a.id = medical_documents.related_allergy_id
          AND a.patient_id = medical_documents.patient_id
      )
    )
  );

DROP POLICY IF EXISTS "medical_documents_update_own" ON public.medical_documents;
CREATE POLICY "medical_documents_update_own"
  ON public.medical_documents
  FOR UPDATE
  TO authenticated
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
    AND split_part(medical_documents.storage_path, '/', 1) = (SELECT auth.uid())::text
    AND (
      medical_documents.related_condition_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_conditions c
        WHERE c.id = medical_documents.related_condition_id
          AND c.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_allergy_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.patient_allergies a
        WHERE a.id = medical_documents.related_allergy_id
          AND a.patient_id = medical_documents.patient_id
      )
    )
  );

-- 6. Strengthen Stage 8 Provenance Integrity Guard across all patient clinical tables
--    Explicit patient-allowed source policy:
--      - Permitted for authenticated patients: 'patient_reported', 'unknown'
--      - Blocked for authenticated patients on INSERT or UPDATE source change:
--        'imported_document', 'laboratory_report', 'hospital_record',
--        'external_system', 'clinician_reported', 'system_generated'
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

  -- Child clinical entities: medical_conditions, patient_allergies, family_medical_history, medical_documents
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

DROP TRIGGER IF EXISTS trg_patient_allergies_provenance_guard ON public.patient_allergies;
CREATE TRIGGER trg_patient_allergies_provenance_guard
  BEFORE INSERT OR UPDATE ON public.patient_allergies
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

-- 7. Expand Stage 8 Append-Only Audit Trigger for conditions, allergies, declarations, and documents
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
        'related_allergy_id', NEW.related_allergy_id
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
        'related_allergy_id', OLD.related_allergy_id
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'title', NEW.title,
        'category', NEW.category,
        'document_date', NEW.document_date,
        'issuing_organization', NEW.issuing_organization,
        'related_condition_id', NEW.related_condition_id,
        'related_allergy_id', NEW.related_allergy_id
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
            AND NEW.related_allergy_id IS NOT DISTINCT FROM OLD.related_allergy_id THEN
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
        'related_allergy_id', OLD.related_allergy_id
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

DROP TRIGGER IF EXISTS trg_patient_allergies_audit ON public.patient_allergies;
CREATE TRIGGER trg_patient_allergies_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.patient_allergies
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

COMMIT;
