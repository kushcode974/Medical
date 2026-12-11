-- =============================================================================
-- MedPass Stage 17 Migration: Medical Measurements & Laboratory History
-- Forward-only, non-destructive, patient-isolated, least-privilege schema
-- =============================================================================

-- 1. Create public.patient_measurements
CREATE TABLE IF NOT EXISTS public.patient_measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  measurement_category text NOT NULL,
  measurement_type text NOT NULL,
  measurement_label text,
  numeric_value numeric NOT NULL,
  secondary_value numeric,
  unit text NOT NULL,
  measured_at timestamptz NOT NULL,
  reference_range_text text,
  reference_range_low numeric,
  reference_range_high numeric,
  is_calculated boolean NOT NULL DEFAULT false,
  notes text,
  related_encounter_id uuid REFERENCES public.medical_encounters(id) ON DELETE SET NULL,
  related_document_id uuid REFERENCES public.medical_documents(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'patient_reported',
  source_details text,
  verification_status text NOT NULL DEFAULT 'unverified',
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  verification_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_measurements_category_valid
    CHECK (measurement_category IN ('vital_signs', 'body_measurement', 'other')),
  CONSTRAINT patient_measurements_type_valid
    CHECK (
      measurement_type IN (
        'blood_pressure',
        'heart_rate',
        'body_temperature',
        'respiratory_rate',
        'oxygen_saturation',
        'height',
        'weight',
        'bmi',
        'waist_circumference',
        'blood_glucose',
        'other'
      )
    ),
  CONSTRAINT patient_measurements_label_len
    CHECK (
      measurement_label IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(measurement_label)) >= 1
        AND pg_catalog.char_length(pg_catalog.btrim(measurement_label)) <= 120
      )
    ),
  CONSTRAINT patient_measurements_custom_label_req
    CHECK (
      measurement_type <> 'other'
      OR (
        measurement_label IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(measurement_label)) >= 2
      )
    ),
  CONSTRAINT patient_measurements_numeric_range
    CHECK (numeric_value > 0 AND numeric_value <= 10000),
  CONSTRAINT patient_measurements_secondary_range
    CHECK (
      secondary_value IS NULL
      OR (secondary_value > 0 AND secondary_value <= 10000)
    ),
  CONSTRAINT patient_measurements_bp_pair
    CHECK (
      measurement_type <> 'blood_pressure'
      OR (secondary_value IS NOT NULL AND numeric_value > secondary_value)
    ),
  CONSTRAINT patient_measurements_unit_len
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(unit)) >= 1
      AND pg_catalog.char_length(pg_catalog.btrim(unit)) <= 32
    ),
  CONSTRAINT patient_measurements_measured_at_min
    CHECK (measured_at >= TIMESTAMPTZ '1900-01-01T00:00:00Z'),
  CONSTRAINT patient_measurements_ref_text_len
    CHECK (
      reference_range_text IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(reference_range_text)) <= 120
    ),
  CONSTRAINT patient_measurements_ref_bounds
    CHECK (
      reference_range_low IS NULL
      OR reference_range_high IS NULL
      OR reference_range_high >= reference_range_low
    ),
  CONSTRAINT patient_measurements_notes_len
    CHECK (
      notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(notes)) <= 1000
    ),
  CONSTRAINT patient_measurements_source_valid
    CHECK (
      source IN (
        'patient_reported',
        'clinician_reported',
        'imported_document',
        'laboratory_report',
        'hospital_record',
        'external_system',
        'system_generated',
        'unknown'
      )
    ),
  CONSTRAINT patient_measurements_source_details_len
    CHECK (
      source_details IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(source_details)) <= 240
    ),
  CONSTRAINT patient_measurements_verification_valid
    CHECK (
      verification_status IN (
        'unverified',
        'pending_review',
        'verified',
        'rejected',
        'requires_reconfirmation'
      )
    ),
  CONSTRAINT patient_measurements_verification_notes_len
    CHECK (
      verification_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(verification_notes)) <= 1000
    )
);

CREATE INDEX IF NOT EXISTS idx_patient_measurements_patient_measured
  ON public.patient_measurements (patient_id, measured_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_measurements_patient_type_measured
  ON public.patient_measurements (patient_id, measurement_type, measured_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_measurements_patient_encounter
  ON public.patient_measurements (patient_id, related_encounter_id)
  WHERE related_encounter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patient_measurements_patient_document
  ON public.patient_measurements (patient_id, related_document_id)
  WHERE related_document_id IS NOT NULL;

-- 2. Create public.patient_laboratory_results
CREATE TABLE IF NOT EXISTS public.patient_laboratory_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  test_name text NOT NULL,
  test_category text NOT NULL DEFAULT 'other',
  result_type text NOT NULL DEFAULT 'numeric',
  numeric_value numeric,
  result_text text,
  qualitative_value text,
  unit text,
  reference_range_text text,
  reference_range_low numeric,
  reference_range_high numeric,
  abnormal_flag text NOT NULL DEFAULT 'not_specified',
  specimen_type text,
  performing_laboratory text,
  ordering_clinician text,
  test_date date NOT NULL,
  result_date date,
  clinical_notes text,
  related_encounter_id uuid REFERENCES public.medical_encounters(id) ON DELETE SET NULL,
  related_document_id uuid REFERENCES public.medical_documents(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'patient_reported',
  source_details text,
  verification_status text NOT NULL DEFAULT 'unverified',
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  verification_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_lab_test_name_len
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(test_name)) >= 2
      AND pg_catalog.char_length(pg_catalog.btrim(test_name)) <= 160
    ),
  CONSTRAINT patient_lab_category_valid
    CHECK (
      test_category IN (
        'hematology',
        'biochemistry',
        'lipid_panel',
        'metabolic_endocrine',
        'liver_function',
        'renal_function',
        'thyroid',
        'urinalysis',
        'microbiology',
        'immunology',
        'coagulation',
        'other'
      )
    ),
  CONSTRAINT patient_lab_result_type_valid
    CHECK (result_type IN ('numeric', 'text', 'qualitative')),
  CONSTRAINT patient_lab_value_present
    CHECK (
      (result_type = 'numeric' AND numeric_value IS NOT NULL)
      OR (
        result_type IN ('text', 'qualitative')
        AND result_text IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(result_text)) >= 1
      )
    ),
  CONSTRAINT patient_lab_result_text_len
    CHECK (
      result_text IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(result_text)) <= 500
    ),
  CONSTRAINT patient_lab_qualitative_valid
    CHECK (
      qualitative_value IS NULL
      OR qualitative_value IN (
        'positive',
        'negative',
        'reactive',
        'non_reactive',
        'detected',
        'not_detected',
        'indeterminate',
        'normal',
        'abnormal',
        'other'
      )
    ),
  CONSTRAINT patient_lab_unit_len
    CHECK (
      unit IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(unit)) <= 40
    ),
  CONSTRAINT patient_lab_ref_text_len
    CHECK (
      reference_range_text IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(reference_range_text)) <= 160
    ),
  CONSTRAINT patient_lab_ref_bounds
    CHECK (
      reference_range_low IS NULL
      OR reference_range_high IS NULL
      OR reference_range_high >= reference_range_low
    ),
  CONSTRAINT patient_lab_abnormal_flag_valid
    CHECK (
      abnormal_flag IN (
        'not_specified',
        'normal',
        'low',
        'high',
        'critical_low',
        'critical_high',
        'abnormal'
      )
    ),
  CONSTRAINT patient_lab_specimen_len
    CHECK (
      specimen_type IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(specimen_type)) <= 100
    ),
  CONSTRAINT patient_lab_performing_lab_len
    CHECK (
      performing_laboratory IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(performing_laboratory)) <= 160
    ),
  CONSTRAINT patient_lab_clinician_len
    CHECK (
      ordering_clinician IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(ordering_clinician)) <= 160
    ),
  CONSTRAINT patient_lab_test_date_min
    CHECK (test_date >= DATE '1900-01-01'),
  CONSTRAINT patient_lab_result_date_order
    CHECK (
      result_date IS NULL
      OR (result_date >= DATE '1900-01-01' AND result_date >= test_date)
    ),
  CONSTRAINT patient_lab_notes_len
    CHECK (
      clinical_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(clinical_notes)) <= 1000
    ),
  CONSTRAINT patient_lab_source_valid
    CHECK (
      source IN (
        'patient_reported',
        'clinician_reported',
        'imported_document',
        'laboratory_report',
        'hospital_record',
        'external_system',
        'system_generated',
        'unknown'
      )
    ),
  CONSTRAINT patient_lab_source_details_len
    CHECK (
      source_details IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(source_details)) <= 240
    ),
  CONSTRAINT patient_lab_verification_valid
    CHECK (
      verification_status IN (
        'unverified',
        'pending_review',
        'verified',
        'rejected',
        'requires_reconfirmation'
      )
    ),
  CONSTRAINT patient_lab_verification_notes_len
    CHECK (
      verification_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(verification_notes)) <= 1000
    )
);

CREATE INDEX IF NOT EXISTS idx_patient_lab_results_patient_test_date
  ON public.patient_laboratory_results (patient_id, test_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_lab_results_patient_name_date
  ON public.patient_laboratory_results (patient_id, pg_catalog.lower(test_name), test_date DESC);

CREATE INDEX IF NOT EXISTS idx_patient_lab_results_patient_encounter
  ON public.patient_laboratory_results (patient_id, related_encounter_id)
  WHERE related_encounter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patient_lab_results_patient_document
  ON public.patient_laboratory_results (patient_id, related_document_id)
  WHERE related_document_id IS NOT NULL;

-- 3. RLS, Least-Privilege Grants & Ownership Policies
ALTER TABLE public.patient_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_laboratory_results ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.patient_measurements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.patient_measurements TO authenticated;
GRANT UPDATE (
  measurement_category,
  measurement_type,
  measurement_label,
  numeric_value,
  secondary_value,
  unit,
  measured_at,
  reference_range_text,
  reference_range_low,
  reference_range_high,
  is_calculated,
  notes,
  related_encounter_id,
  related_document_id,
  source,
  source_details
) ON TABLE public.patient_measurements TO authenticated;

REVOKE ALL ON TABLE public.patient_laboratory_results FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.patient_laboratory_results TO authenticated;
GRANT UPDATE (
  test_name,
  test_category,
  result_type,
  numeric_value,
  result_text,
  qualitative_value,
  unit,
  reference_range_text,
  reference_range_low,
  reference_range_high,
  abnormal_flag,
  specimen_type,
  performing_laboratory,
  ordering_clinician,
  test_date,
  result_date,
  clinical_notes,
  related_encounter_id,
  related_document_id,
  source,
  source_details
) ON TABLE public.patient_laboratory_results TO authenticated;

DROP POLICY IF EXISTS pm_select_own ON public.patient_measurements;
CREATE POLICY pm_select_own
  ON public.patient_measurements
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_measurements.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS pm_insert_own ON public.patient_measurements;
CREATE POLICY pm_insert_own
  ON public.patient_measurements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_measurements.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_encounters e
        WHERE e.id = patient_measurements.related_encounter_id
          AND e.patient_id = patient_measurements.patient_id
      )
    )
    AND (
      related_document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_documents d
        WHERE d.id = patient_measurements.related_document_id
          AND d.patient_id = patient_measurements.patient_id
      )
    )
  );

DROP POLICY IF EXISTS pm_update_own ON public.patient_measurements;
CREATE POLICY pm_update_own
  ON public.patient_measurements
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_measurements.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_measurements.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_encounters e
        WHERE e.id = patient_measurements.related_encounter_id
          AND e.patient_id = patient_measurements.patient_id
      )
    )
    AND (
      related_document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_documents d
        WHERE d.id = patient_measurements.related_document_id
          AND d.patient_id = patient_measurements.patient_id
      )
    )
  );

DROP POLICY IF EXISTS pm_delete_own ON public.patient_measurements;
CREATE POLICY pm_delete_own
  ON public.patient_measurements
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_measurements.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS plr_select_own ON public.patient_laboratory_results;
CREATE POLICY plr_select_own
  ON public.patient_laboratory_results
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_laboratory_results.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS plr_insert_own ON public.patient_laboratory_results;
CREATE POLICY plr_insert_own
  ON public.patient_laboratory_results
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_laboratory_results.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_encounters e
        WHERE e.id = patient_laboratory_results.related_encounter_id
          AND e.patient_id = patient_laboratory_results.patient_id
      )
    )
    AND (
      related_document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_documents d
        WHERE d.id = patient_laboratory_results.related_document_id
          AND d.patient_id = patient_laboratory_results.patient_id
      )
    )
  );

DROP POLICY IF EXISTS plr_update_own ON public.patient_laboratory_results;
CREATE POLICY plr_update_own
  ON public.patient_laboratory_results
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_laboratory_results.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_laboratory_results.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_encounters e
        WHERE e.id = patient_laboratory_results.related_encounter_id
          AND e.patient_id = patient_laboratory_results.patient_id
      )
    )
    AND (
      related_document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_documents d
        WHERE d.id = patient_laboratory_results.related_document_id
          AND d.patient_id = patient_laboratory_results.patient_id
      )
    )
  );

DROP POLICY IF EXISTS plr_delete_own ON public.patient_laboratory_results;
CREATE POLICY plr_delete_own
  ON public.patient_laboratory_results
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_laboratory_results.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 4. Dedicated Provenance Integrity & Audit Triggers for Measurements and Laboratory Results
CREATE OR REPLACE FUNCTION public.enforce_stage17_provenance_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_jwt_role text := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.jwt() ->> 'role', ''),
    ''
  );
BEGIN
  IF v_jwt_role <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.source IS NULL OR NEW.source NOT IN ('patient_reported', 'unknown') THEN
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
       AND (NEW.source IS NULL OR NEW.source NOT IN ('patient_reported', 'unknown')) THEN
      RAISE EXCEPTION 'Authenticated patients may only assign patient_reported or unknown as record source.'
        USING ERRCODE = '42501';
    END IF;

    IF (
      NEW.verification_status IS DISTINCT FROM OLD.verification_status
      AND NEW.verification_status NOT IN ('unverified', 'pending_review')
    )
    OR (NEW.verified_by IS DISTINCT FROM OLD.verified_by AND NEW.verified_by IS NOT NULL)
    OR (NEW.verified_at IS DISTINCT FROM OLD.verified_at AND NEW.verified_at IS NOT NULL)
    OR (NEW.verification_notes IS DISTINCT FROM OLD.verification_notes AND NEW.verification_notes IS NOT NULL) THEN
      RAISE EXCEPTION 'Patients cannot modify clinical verification status or verifier metadata.'
        USING ERRCODE = '42501';
    END IF;

    IF TG_TABLE_NAME = 'patient_measurements' THEN
      IF NEW.measurement_category IS DISTINCT FROM OLD.measurement_category
         OR NEW.measurement_type IS DISTINCT FROM OLD.measurement_type
         OR NEW.measurement_label IS DISTINCT FROM OLD.measurement_label
         OR NEW.numeric_value IS DISTINCT FROM OLD.numeric_value
         OR NEW.secondary_value IS DISTINCT FROM OLD.secondary_value
         OR NEW.unit IS DISTINCT FROM OLD.unit
         OR NEW.measured_at IS DISTINCT FROM OLD.measured_at
         OR NEW.reference_range_text IS DISTINCT FROM OLD.reference_range_text
         OR NEW.reference_range_low IS DISTINCT FROM OLD.reference_range_low
         OR NEW.reference_range_high IS DISTINCT FROM OLD.reference_range_high
         OR NEW.is_calculated IS DISTINCT FROM OLD.is_calculated
         OR NEW.notes IS DISTINCT FROM OLD.notes
         OR NEW.related_encounter_id IS DISTINCT FROM OLD.related_encounter_id
         OR NEW.related_document_id IS DISTINCT FROM OLD.related_document_id
         OR NEW.source IS DISTINCT FROM OLD.source
         OR NEW.source_details IS DISTINCT FROM OLD.source_details THEN
        NEW.verification_status := 'unverified';
        NEW.verified_by := NULL;
        NEW.verified_at := NULL;
        NEW.verification_notes := NULL;
      END IF;
    ELSIF TG_TABLE_NAME = 'patient_laboratory_results' THEN
      IF NEW.test_name IS DISTINCT FROM OLD.test_name
         OR NEW.test_category IS DISTINCT FROM OLD.test_category
         OR NEW.result_type IS DISTINCT FROM OLD.result_type
         OR NEW.numeric_value IS DISTINCT FROM OLD.numeric_value
         OR NEW.result_text IS DISTINCT FROM OLD.result_text
         OR NEW.qualitative_value IS DISTINCT FROM OLD.qualitative_value
         OR NEW.unit IS DISTINCT FROM OLD.unit
         OR NEW.reference_range_text IS DISTINCT FROM OLD.reference_range_text
         OR NEW.reference_range_low IS DISTINCT FROM OLD.reference_range_low
         OR NEW.reference_range_high IS DISTINCT FROM OLD.reference_range_high
         OR NEW.abnormal_flag IS DISTINCT FROM OLD.abnormal_flag
         OR NEW.specimen_type IS DISTINCT FROM OLD.specimen_type
         OR NEW.performing_laboratory IS DISTINCT FROM OLD.performing_laboratory
         OR NEW.ordering_clinician IS DISTINCT FROM OLD.ordering_clinician
         OR NEW.test_date IS DISTINCT FROM OLD.test_date
         OR NEW.result_date IS DISTINCT FROM OLD.result_date
         OR NEW.clinical_notes IS DISTINCT FROM OLD.clinical_notes
         OR NEW.related_encounter_id IS DISTINCT FROM OLD.related_encounter_id
         OR NEW.related_document_id IS DISTINCT FROM OLD.related_document_id
         OR NEW.source IS DISTINCT FROM OLD.source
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

REVOKE ALL ON FUNCTION public.enforce_stage17_provenance_integrity()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_stage17_audit_event()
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
BEGIN
  v_actor_role := CASE
    WHEN v_jwt_role = 'authenticated' THEN 'patient'
    ELSE 'system'
  END;

  IF TG_TABLE_NAME = 'patient_measurements' THEN
    v_entity_type := 'measurement';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'measurement_category', NEW.measurement_category,
        'measurement_type', NEW.measurement_type,
        'measurement_label', NEW.measurement_label,
        'numeric_value', NEW.numeric_value,
        'secondary_value', NEW.secondary_value,
        'unit', NEW.unit,
        'measured_at', NEW.measured_at,
        'reference_range_text', NEW.reference_range_text,
        'is_calculated', NEW.is_calculated,
        'related_encounter_id', NEW.related_encounter_id,
        'related_document_id', NEW.related_document_id
      );
      v_summary := 'Measurement recorded: ' || pg_catalog.left(COALESCE(NEW.measurement_label, NEW.measurement_type), 140);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'measurement_category', OLD.measurement_category,
        'measurement_type', OLD.measurement_type,
        'measurement_label', OLD.measurement_label,
        'numeric_value', OLD.numeric_value,
        'secondary_value', OLD.secondary_value,
        'unit', OLD.unit,
        'measured_at', OLD.measured_at,
        'reference_range_text', OLD.reference_range_text,
        'notes', OLD.notes,
        'related_encounter_id', OLD.related_encounter_id,
        'related_document_id', OLD.related_document_id
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'measurement_category', NEW.measurement_category,
        'measurement_type', NEW.measurement_type,
        'measurement_label', NEW.measurement_label,
        'numeric_value', NEW.numeric_value,
        'secondary_value', NEW.secondary_value,
        'unit', NEW.unit,
        'measured_at', NEW.measured_at,
        'reference_range_text', NEW.reference_range_text,
        'notes', NEW.notes,
        'related_encounter_id', NEW.related_encounter_id,
        'related_document_id', NEW.related_document_id
      );
      v_event_type := 'updated';
      v_summary := 'Measurement updated: ' || pg_catalog.left(COALESCE(NEW.measurement_label, NEW.measurement_type), 140);
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'measurement_type', OLD.measurement_type,
        'numeric_value', OLD.numeric_value,
        'secondary_value', OLD.secondary_value,
        'unit', OLD.unit,
        'measured_at', OLD.measured_at
      );
      v_summary := 'Measurement removed: ' || pg_catalog.left(COALESCE(OLD.measurement_label, OLD.measurement_type), 140);
    END IF;
  ELSIF TG_TABLE_NAME = 'patient_laboratory_results' THEN
    v_entity_type := 'laboratory_result';
    IF TG_OP = 'INSERT' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_event_type := 'created';
      v_new_source := NEW.source;
      v_new_verif := NEW.verification_status;
      v_new_values := pg_catalog.jsonb_build_object(
        'test_name', NEW.test_name,
        'test_category', NEW.test_category,
        'result_type', NEW.result_type,
        'numeric_value', NEW.numeric_value,
        'result_text', NEW.result_text,
        'qualitative_value', NEW.qualitative_value,
        'unit', NEW.unit,
        'reference_range_text', NEW.reference_range_text,
        'abnormal_flag', NEW.abnormal_flag,
        'test_date', NEW.test_date,
        'result_date', NEW.result_date,
        'performing_laboratory', NEW.performing_laboratory,
        'related_encounter_id', NEW.related_encounter_id,
        'related_document_id', NEW.related_document_id
      );
      v_summary := 'Laboratory result recorded: ' || pg_catalog.left(NEW.test_name, 140);
    ELSIF TG_OP = 'UPDATE' THEN
      v_patient_id := NEW.patient_id;
      v_entity_id := NEW.id;
      v_prev_source := OLD.source;
      v_new_source := NEW.source;
      v_prev_verif := OLD.verification_status;
      v_new_verif := NEW.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'test_name', OLD.test_name,
        'test_category', OLD.test_category,
        'result_type', OLD.result_type,
        'numeric_value', OLD.numeric_value,
        'result_text', OLD.result_text,
        'qualitative_value', OLD.qualitative_value,
        'unit', OLD.unit,
        'reference_range_text', OLD.reference_range_text,
        'abnormal_flag', OLD.abnormal_flag,
        'test_date', OLD.test_date,
        'result_date', OLD.result_date,
        'performing_laboratory', OLD.performing_laboratory,
        'related_encounter_id', OLD.related_encounter_id,
        'related_document_id', OLD.related_document_id
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'test_name', NEW.test_name,
        'test_category', NEW.test_category,
        'result_type', NEW.result_type,
        'numeric_value', NEW.numeric_value,
        'result_text', NEW.result_text,
        'qualitative_value', NEW.qualitative_value,
        'unit', NEW.unit,
        'reference_range_text', NEW.reference_range_text,
        'abnormal_flag', NEW.abnormal_flag,
        'test_date', NEW.test_date,
        'result_date', NEW.result_date,
        'performing_laboratory', NEW.performing_laboratory,
        'related_encounter_id', NEW.related_encounter_id,
        'related_document_id', NEW.related_document_id
      );
      v_event_type := 'updated';
      v_summary := 'Laboratory result updated: ' || pg_catalog.left(NEW.test_name, 140);
    ELSE
      v_patient_id := OLD.patient_id;
      v_entity_id := OLD.id;
      v_event_type := 'deleted';
      v_prev_source := OLD.source;
      v_prev_verif := OLD.verification_status;
      v_prev_values := pg_catalog.jsonb_build_object(
        'test_name', OLD.test_name,
        'numeric_value', OLD.numeric_value,
        'result_text', OLD.result_text,
        'unit', OLD.unit,
        'test_date', OLD.test_date
      );
      v_summary := 'Laboratory result removed: ' || pg_catalog.left(OLD.test_name, 140);
    END IF;
  END IF;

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

REVOKE ALL ON FUNCTION public.log_stage17_audit_event()
FROM PUBLIC, anon, authenticated;

-- Attach triggers to patient_measurements
DROP TRIGGER IF EXISTS trg_patient_measurements_immutable_patient ON public.patient_measurements;
CREATE TRIGGER trg_patient_measurements_immutable_patient
  BEFORE UPDATE ON public.patient_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_patient_measurements_set_updated_at ON public.patient_measurements;
CREATE TRIGGER trg_patient_measurements_set_updated_at
  BEFORE UPDATE ON public.patient_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_measurements_provenance ON public.patient_measurements;
CREATE TRIGGER trg_patient_measurements_provenance
  BEFORE INSERT OR UPDATE ON public.patient_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_stage17_provenance_integrity();

DROP TRIGGER IF EXISTS trg_patient_measurements_audit ON public.patient_measurements;
CREATE TRIGGER trg_patient_measurements_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.patient_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.log_stage17_audit_event();

-- Attach triggers to patient_laboratory_results
DROP TRIGGER IF EXISTS trg_patient_lab_immutable_patient ON public.patient_laboratory_results;
CREATE TRIGGER trg_patient_lab_immutable_patient
  BEFORE UPDATE ON public.patient_laboratory_results
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_patient_lab_set_updated_at ON public.patient_laboratory_results;
CREATE TRIGGER trg_patient_lab_set_updated_at
  BEFORE UPDATE ON public.patient_laboratory_results
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_lab_provenance ON public.patient_laboratory_results;
CREATE TRIGGER trg_patient_lab_provenance
  BEFORE INSERT OR UPDATE ON public.patient_laboratory_results
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_stage17_provenance_integrity();

DROP TRIGGER IF EXISTS trg_patient_lab_audit ON public.patient_laboratory_results;
CREATE TRIGGER trg_patient_lab_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.patient_laboratory_results
  FOR EACH ROW
  EXECUTE FUNCTION public.log_stage17_audit_event();
