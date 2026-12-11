-- MedPass Stage 10: Medication Lifecycle Management
-- Introduces patient-owned medication lifecycle records, condition/document links,
-- controlled lifecycle transition guards, and Stage 8 provenance & audit coverage.

BEGIN;

-- 1. Create patient_medications table
CREATE TABLE IF NOT EXISTS public.patient_medications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,

  -- Medication identity
  medication_name text NOT NULL,
  generic_name text,
  brand_name text,
  medication_category text NOT NULL DEFAULT 'other',
  medication_type text NOT NULL DEFAULT 'prescription',
  strength text,
  strength_unit text,
  dosage_amount text,
  dosage_unit text,
  route text,

  -- Administration information
  frequency text,
  instructions text,
  administration_notes text,
  start_date date,
  end_date date,
  adherence_notes text,

  -- Clinical context & associations
  related_condition_id uuid REFERENCES public.medical_conditions(id) ON DELETE SET NULL,
  related_document_id uuid REFERENCES public.medical_documents(id) ON DELETE SET NULL,
  indication text,
  prescribing_clinician text,
  prescribing_organization text,

  -- Medication lifecycle status
  status text NOT NULL DEFAULT 'active',
  discontinuation_reason text,

  -- Provenance and clinical verification
  source text NOT NULL DEFAULT 'patient_reported',
  verification_status text NOT NULL DEFAULT 'unverified',
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  verification_notes text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_medications_name_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(medication_name)) BETWEEN 2 AND 160),
  CONSTRAINT patient_medications_generic_name_len
    CHECK (
      generic_name IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(generic_name)) BETWEEN 1 AND 160
    ),
  CONSTRAINT patient_medications_brand_name_len
    CHECK (
      brand_name IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(brand_name)) BETWEEN 1 AND 160
    ),
  CONSTRAINT patient_medications_category_valid
    CHECK (
      medication_category IN (
        'cardiovascular',
        'endocrine_metabolic',
        'respiratory',
        'gastrointestinal',
        'neurological',
        'mental_health',
        'anti_infective',
        'pain_anti_inflammatory',
        'allergy_immunology',
        'hematology',
        'dermatological',
        'vitamins_supplements',
        'other'
      )
    ),
  CONSTRAINT patient_medications_type_valid
    CHECK (
      medication_type IN (
        'prescription',
        'over_the_counter',
        'supplement',
        'other'
      )
    ),
  CONSTRAINT patient_medications_strength_len
    CHECK (
      strength IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(strength)) BETWEEN 1 AND 40
    ),
  CONSTRAINT patient_medications_strength_unit_len
    CHECK (
      strength_unit IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(strength_unit)) BETWEEN 1 AND 40
    ),
  CONSTRAINT patient_medications_dosage_amount_len
    CHECK (
      dosage_amount IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(dosage_amount)) BETWEEN 1 AND 40
    ),
  CONSTRAINT patient_medications_dosage_unit_len
    CHECK (
      dosage_unit IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(dosage_unit)) BETWEEN 1 AND 40
    ),
  CONSTRAINT patient_medications_route_valid
    CHECK (
      route IS NULL
      OR route IN (
        'oral',
        'sublingual',
        'topical',
        'inhaled',
        'intravenous',
        'intramuscular',
        'subcutaneous',
        'ophthalmic',
        'otic',
        'nasal',
        'rectal',
        'transdermal',
        'other'
      )
    ),
  CONSTRAINT patient_medications_frequency_len
    CHECK (
      frequency IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(frequency)) BETWEEN 1 AND 120
    ),
  CONSTRAINT patient_medications_instructions_len
    CHECK (
      instructions IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(instructions)) <= 500
    ),
  CONSTRAINT patient_medications_admin_notes_len
    CHECK (
      administration_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(administration_notes)) <= 1000
    ),
  CONSTRAINT patient_medications_start_date_min
    CHECK (
      start_date IS NULL
      OR start_date >= DATE '1900-01-01'
    ),
  CONSTRAINT patient_medications_end_date_min
    CHECK (
      end_date IS NULL
      OR end_date >= DATE '1900-01-01'
    ),
  CONSTRAINT patient_medications_date_order
    CHECK (
      start_date IS NULL
      OR end_date IS NULL
      OR end_date >= start_date
    ),
  CONSTRAINT patient_medications_adherence_notes_len
    CHECK (
      adherence_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(adherence_notes)) <= 1000
    ),
  CONSTRAINT patient_medications_indication_len
    CHECK (
      indication IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(indication)) <= 240
    ),
  CONSTRAINT patient_medications_clinician_len
    CHECK (
      prescribing_clinician IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(prescribing_clinician)) <= 160
    ),
  CONSTRAINT patient_medications_org_len
    CHECK (
      prescribing_organization IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(prescribing_organization)) <= 160
    ),
  CONSTRAINT patient_medications_status_valid
    CHECK (
      status IN (
        'active',
        'prescribed',
        'on_hold',
        'completed',
        'discontinued',
        'modified'
      )
    ),
  CONSTRAINT patient_medications_discontinuation_reason_len
    CHECK (
      discontinuation_reason IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(discontinuation_reason)) <= 500
    ),
  CONSTRAINT patient_medications_source_valid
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
  CONSTRAINT patient_medications_verification_valid
    CHECK (
      verification_status IN (
        'unverified',
        'pending_review',
        'verified',
        'rejected',
        'requires_reconfirmation'
      )
    ),
  CONSTRAINT patient_medications_verification_notes_len
    CHECK (
      verification_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(verification_notes)) <= 1000
    )
);

CREATE INDEX IF NOT EXISTS idx_patient_medications_patient_id
  ON public.patient_medications (patient_id);

CREATE INDEX IF NOT EXISTS idx_patient_medications_patient_status
  ON public.patient_medications (patient_id, status);

CREATE INDEX IF NOT EXISTS idx_patient_medications_patient_category
  ON public.patient_medications (patient_id, medication_category);

CREATE INDEX IF NOT EXISTS idx_patient_medications_patient_condition
  ON public.patient_medications (patient_id, related_condition_id)
  WHERE related_condition_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_patient_medications_patient_document
  ON public.patient_medications (patient_id, related_document_id)
  WHERE related_document_id IS NOT NULL;

-- 2. Enable RLS and lock down least-privilege grants on patient_medications
ALTER TABLE public.patient_medications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.patient_medications FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, DELETE
ON TABLE public.patient_medications
TO authenticated;

GRANT UPDATE (
  medication_name,
  generic_name,
  brand_name,
  medication_category,
  medication_type,
  strength,
  strength_unit,
  dosage_amount,
  dosage_unit,
  route,
  frequency,
  instructions,
  administration_notes,
  start_date,
  end_date,
  adherence_notes,
  related_condition_id,
  related_document_id,
  indication,
  prescribing_clinician,
  prescribing_organization,
  status,
  discontinuation_reason,
  source
)
ON TABLE public.patient_medications
TO authenticated;

DROP POLICY IF EXISTS patient_medications_select_own ON public.patient_medications;
CREATE POLICY patient_medications_select_own
  ON public.patient_medications
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS patient_medications_insert_own ON public.patient_medications;
CREATE POLICY patient_medications_insert_own
  ON public.patient_medications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      related_condition_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_conditions c
        WHERE c.id = patient_medications.related_condition_id
          AND c.patient_id = patient_medications.patient_id
      )
    )
    AND (
      related_document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_documents d
        WHERE d.id = patient_medications.related_document_id
          AND d.patient_id = patient_medications.patient_id
      )
    )
  );

DROP POLICY IF EXISTS patient_medications_update_own ON public.patient_medications;
CREATE POLICY patient_medications_update_own
  ON public.patient_medications
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND (
      related_condition_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_conditions c
        WHERE c.id = patient_medications.related_condition_id
          AND c.patient_id = patient_medications.patient_id
      )
    )
    AND (
      related_document_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.medical_documents d
        WHERE d.id = patient_medications.related_document_id
          AND d.patient_id = patient_medications.patient_id
      )
    )
  );

DROP POLICY IF EXISTS patient_medications_delete_own ON public.patient_medications;
CREATE POLICY patient_medications_delete_own
  ON public.patient_medications
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = patient_medications.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 3. Add medication association support to medical_documents
ALTER TABLE public.medical_documents
  ADD COLUMN IF NOT EXISTS related_medication_id uuid REFERENCES public.patient_medications(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_medical_documents_patient_medication
  ON public.medical_documents (patient_id, related_medication_id)
  WHERE related_medication_id IS NOT NULL;

GRANT UPDATE (related_medication_id)
ON TABLE public.medical_documents
TO authenticated;

DROP POLICY IF EXISTS medical_documents_insert_own ON public.medical_documents;
CREATE POLICY medical_documents_insert_own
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
  );

DROP POLICY IF EXISTS medical_documents_update_own ON public.medical_documents;
CREATE POLICY medical_documents_update_own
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
  );

-- 4. Lifecycle transition guard function for patient_medications
CREATE OR REPLACE FUNCTION public.validate_medication_lifecycle_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'prescribed' AND NEW.status IN ('active', 'modified', 'on_hold', 'discontinued', 'completed') THEN
    RETURN NEW;
  ELSIF OLD.status = 'active' AND NEW.status IN ('modified', 'on_hold', 'discontinued', 'completed') THEN
    RETURN NEW;
  ELSIF OLD.status = 'modified' AND NEW.status IN ('active', 'on_hold', 'discontinued', 'completed') THEN
    RETURN NEW;
  ELSIF OLD.status = 'on_hold' AND NEW.status IN ('active', 'modified', 'discontinued', 'completed') THEN
    RETURN NEW;
  ELSIF OLD.status IN ('completed', 'discontinued') THEN
    RAISE EXCEPTION 'Medication records with status % cannot transition to %. Create a new medication entry instead.', OLD.status, NEW.status
      USING ERRCODE = '23514';
  END IF;

  RAISE EXCEPTION 'Invalid medication lifecycle transition from % to %.', OLD.status, NEW.status
    USING ERRCODE = '23514';
END;
$$;

REVOKE ALL ON FUNCTION public.validate_medication_lifecycle_transition()
FROM PUBLIC, anon, authenticated;

-- 5. Update provenance enforcement trigger function to cover patient_medications & medical_documents.related_medication_id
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

  -- Child clinical entities: medical_conditions, patient_allergies, patient_medications, family_medical_history, medical_documents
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

REVOKE ALL ON FUNCTION public.enforce_patient_provenance_integrity()
FROM PUBLIC, anon, authenticated;

-- 6. Update audit trigger function to log patient_medications and medical_documents.related_medication_id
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
        'related_medication_id', NEW.related_medication_id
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
        'related_medication_id', OLD.related_medication_id
      );
      v_new_values := pg_catalog.jsonb_build_object(
        'title', NEW.title,
        'category', NEW.category,
        'document_date', NEW.document_date,
        'issuing_organization', NEW.issuing_organization,
        'related_condition_id', NEW.related_condition_id,
        'related_allergy_id', NEW.related_allergy_id,
        'related_medication_id', NEW.related_medication_id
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
            AND NEW.related_medication_id IS NOT DISTINCT FROM OLD.related_medication_id THEN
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
        'related_medication_id', OLD.related_medication_id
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

REVOKE ALL ON FUNCTION public.log_medical_record_audit_event()
FROM PUBLIC, anon, authenticated;

-- 7. Attach triggers on public.patient_medications
DROP TRIGGER IF EXISTS trg_patient_medications_immutable_patient ON public.patient_medications;
CREATE TRIGGER trg_patient_medications_immutable_patient
  BEFORE UPDATE ON public.patient_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_patient_medications_lifecycle_guard ON public.patient_medications;
CREATE TRIGGER trg_patient_medications_lifecycle_guard
  BEFORE UPDATE ON public.patient_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_medication_lifecycle_transition();

DROP TRIGGER IF EXISTS trg_patient_medications_provenance_guard ON public.patient_medications;
CREATE TRIGGER trg_patient_medications_provenance_guard
  BEFORE INSERT OR UPDATE ON public.patient_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_patient_provenance_integrity();

DROP TRIGGER IF EXISTS trg_patient_medications_updated_at ON public.patient_medications;
CREATE TRIGGER trg_patient_medications_updated_at
  BEFORE UPDATE ON public.patient_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_medications_audit ON public.patient_medications;
CREATE TRIGGER trg_patient_medications_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.patient_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.log_medical_record_audit_event();

COMMIT;
