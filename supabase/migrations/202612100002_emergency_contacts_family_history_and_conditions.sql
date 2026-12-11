-- MedPass Migration 0002: Core Relational Entities & Ownership RLS
-- Creates emergency_contacts, family_medical_history, and medical_conditions tables
-- linked to public.patient_profiles(id) with strict per-patient isolation.

-- 1. Shared trigger preventing reassignment of patient_id on child medical records.
CREATE OR REPLACE FUNCTION public.prevent_child_record_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
    RAISE EXCEPTION 'Cannot reassign medical record ownership (patient_id is immutable).'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- 2. Emergency Contacts
CREATE TABLE IF NOT EXISTS public.emergency_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  contact_name text NOT NULL,
  relationship text NOT NULL,
  phone_number text NOT NULL,
  is_secondary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT emergency_contacts_name_len
    CHECK (char_length(btrim(contact_name)) BETWEEN 2 AND 120),
  CONSTRAINT emergency_contacts_relationship_len
    CHECK (char_length(btrim(relationship)) BETWEEN 2 AND 80),
  CONSTRAINT emergency_contacts_phone_len
    CHECK (char_length(btrim(phone_number)) BETWEEN 5 AND 30)
);

CREATE INDEX IF NOT EXISTS idx_emergency_contacts_patient_id
  ON public.emergency_contacts (patient_id);

DROP TRIGGER IF EXISTS trg_emergency_contacts_updated_at ON public.emergency_contacts;
CREATE TRIGGER trg_emergency_contacts_updated_at
  BEFORE UPDATE ON public.emergency_contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_emergency_contacts_immutable_patient ON public.emergency_contacts;
CREATE TRIGGER trg_emergency_contacts_immutable_patient
  BEFORE UPDATE ON public.emergency_contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

REVOKE ALL ON TABLE public.emergency_contacts FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.emergency_contacts TO authenticated;
ALTER TABLE public.emergency_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "emergency_contacts_select_own" ON public.emergency_contacts;
CREATE POLICY "emergency_contacts_select_own"
  ON public.emergency_contacts
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = emergency_contacts.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "emergency_contacts_insert_own" ON public.emergency_contacts;
CREATE POLICY "emergency_contacts_insert_own"
  ON public.emergency_contacts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = emergency_contacts.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "emergency_contacts_update_own" ON public.emergency_contacts;
CREATE POLICY "emergency_contacts_update_own"
  ON public.emergency_contacts
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = emergency_contacts.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = emergency_contacts.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "emergency_contacts_delete_own" ON public.emergency_contacts;
CREATE POLICY "emergency_contacts_delete_own"
  ON public.emergency_contacts
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = emergency_contacts.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 3. Family Medical History
CREATE TABLE IF NOT EXISTS public.family_medical_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  family_relationship text NOT NULL,
  medical_condition text NOT NULL,
  status text NOT NULL DEFAULT 'reported',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT family_medical_history_relationship_len
    CHECK (char_length(btrim(family_relationship)) BETWEEN 2 AND 80),
  CONSTRAINT family_medical_history_condition_len
    CHECK (char_length(btrim(medical_condition)) BETWEEN 2 AND 150),
  CONSTRAINT family_medical_history_status_valid
    CHECK (status IN ('reported', 'unknown', 'undisclosed'))
);

CREATE INDEX IF NOT EXISTS idx_family_medical_history_patient_id
  ON public.family_medical_history (patient_id);

DROP TRIGGER IF EXISTS trg_family_medical_history_updated_at ON public.family_medical_history;
CREATE TRIGGER trg_family_medical_history_updated_at
  BEFORE UPDATE ON public.family_medical_history
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_family_medical_history_immutable_patient ON public.family_medical_history;
CREATE TRIGGER trg_family_medical_history_immutable_patient
  BEFORE UPDATE ON public.family_medical_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

REVOKE ALL ON TABLE public.family_medical_history FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.family_medical_history TO authenticated;
ALTER TABLE public.family_medical_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "family_medical_history_select_own" ON public.family_medical_history;
CREATE POLICY "family_medical_history_select_own"
  ON public.family_medical_history
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = family_medical_history.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "family_medical_history_insert_own" ON public.family_medical_history;
CREATE POLICY "family_medical_history_insert_own"
  ON public.family_medical_history
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = family_medical_history.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "family_medical_history_update_own" ON public.family_medical_history;
CREATE POLICY "family_medical_history_update_own"
  ON public.family_medical_history
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = family_medical_history.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = family_medical_history.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "family_medical_history_delete_own" ON public.family_medical_history;
CREATE POLICY "family_medical_history_delete_own"
  ON public.family_medical_history
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = family_medical_history.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 4. Medical Conditions
CREATE TABLE IF NOT EXISTS public.medical_conditions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  condition_name text NOT NULL,
  description text,
  diagnosis_date date,
  status text NOT NULL DEFAULT 'active',
  source text NOT NULL DEFAULT 'patient_reported',
  verification_status text NOT NULL DEFAULT 'unverified',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT medical_conditions_name_len
    CHECK (char_length(btrim(condition_name)) BETWEEN 2 AND 160),
  CONSTRAINT medical_conditions_diagnosis_date_range
    CHECK (diagnosis_date IS NULL OR (diagnosis_date >= DATE '1900-01-01' AND diagnosis_date <= CURRENT_DATE)),
  CONSTRAINT medical_conditions_status_valid
    CHECK (status IN ('active', 'resolved', 'remission', 'monitoring', 'unknown')),
  CONSTRAINT medical_conditions_source_valid
    CHECK (source IN ('patient_reported', 'clinician_verified', 'imported_document')),
  CONSTRAINT medical_conditions_verification_valid
    CHECK (verification_status IN ('unverified', 'pending_review', 'verified'))
);

CREATE INDEX IF NOT EXISTS idx_medical_conditions_patient_id
  ON public.medical_conditions (patient_id);

CREATE INDEX IF NOT EXISTS idx_medical_conditions_patient_status
  ON public.medical_conditions (patient_id, status);

DROP TRIGGER IF EXISTS trg_medical_conditions_updated_at ON public.medical_conditions;
CREATE TRIGGER trg_medical_conditions_updated_at
  BEFORE UPDATE ON public.medical_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_medical_conditions_immutable_patient ON public.medical_conditions;
CREATE TRIGGER trg_medical_conditions_immutable_patient
  BEFORE UPDATE ON public.medical_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

REVOKE ALL ON TABLE public.medical_conditions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.medical_conditions TO authenticated;
ALTER TABLE public.medical_conditions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "medical_conditions_select_own" ON public.medical_conditions;
CREATE POLICY "medical_conditions_select_own"
  ON public.medical_conditions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "medical_conditions_insert_own" ON public.medical_conditions;
CREATE POLICY "medical_conditions_insert_own"
  ON public.medical_conditions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "medical_conditions_update_own" ON public.medical_conditions;
CREATE POLICY "medical_conditions_update_own"
  ON public.medical_conditions
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "medical_conditions_delete_own" ON public.medical_conditions;
CREATE POLICY "medical_conditions_delete_own"
  ON public.medical_conditions
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_conditions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );
