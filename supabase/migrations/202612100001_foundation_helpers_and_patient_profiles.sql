-- MedPass Migration 0001: Foundation Trigger Helpers & Patient Profiles
-- Establishes the core 1:1 separation between auth.users and public.patient_profiles,
-- enforces ownership via Row Level Security (RLS), and provisions profiles safely on signup.

-- 1. Shared trigger function to maintain updated_at timestamps automatically.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

-- 2. Shared trigger function to prevent reassigning ownership (user_id) on patient_profiles.
CREATE OR REPLACE FUNCTION public.prevent_patient_profile_ownership_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Cannot reassign patient profile ownership (user_id is immutable).'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Patient Profiles Table (logically distinct from auth.users)
CREATE TABLE IF NOT EXISTS public.patient_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_legal_name text,
  preferred_name text,
  date_of_birth date,
  biological_sex text,
  blood_group text,
  height_cm numeric(5, 2),
  weight_kg numeric(5, 2),
  measurements_recorded_at date,
  profile_photo_path text,
  onboarding_status text NOT NULL DEFAULT 'not_started',
  onboarding_completed boolean NOT NULL DEFAULT false,
  onboarding_completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT patient_profiles_full_legal_name_len
    CHECK (full_legal_name IS NULL OR char_length(btrim(full_legal_name)) BETWEEN 2 AND 150),
  CONSTRAINT patient_profiles_preferred_name_len
    CHECK (preferred_name IS NULL OR char_length(btrim(preferred_name)) BETWEEN 1 AND 100),
  CONSTRAINT patient_profiles_dob_range
    CHECK (date_of_birth IS NULL OR (date_of_birth >= DATE '1900-01-01' AND date_of_birth <= CURRENT_DATE)),
  CONSTRAINT patient_profiles_biological_sex_valid
    CHECK (biological_sex IS NULL OR biological_sex IN ('female', 'male', 'intersex', 'prefer_not_to_say', 'unknown')),
  CONSTRAINT patient_profiles_blood_group_valid
    CHECK (blood_group IS NULL OR blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown')),
  CONSTRAINT patient_profiles_height_cm_positive
    CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm <= 300)),
  CONSTRAINT patient_profiles_weight_kg_positive
    CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 700)),
  CONSTRAINT patient_profiles_onboarding_status_valid
    CHECK (onboarding_status IN ('not_started', 'in_progress', 'completed')),
  CONSTRAINT patient_profiles_onboarding_consistency
    CHECK (
      (onboarding_completed = false AND onboarding_status IN ('not_started', 'in_progress'))
      OR (onboarding_completed = true AND onboarding_status = 'completed')
    )
);

-- Index for fast user_id -> patient_profiles lookup (backing RLS & profile resolution)
CREATE INDEX IF NOT EXISTS idx_patient_profiles_user_id
  ON public.patient_profiles (user_id);

-- Triggers on patient_profiles
DROP TRIGGER IF EXISTS trg_patient_profiles_updated_at ON public.patient_profiles;
CREATE TRIGGER trg_patient_profiles_updated_at
  BEFORE UPDATE ON public.patient_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_profiles_immutable_owner ON public.patient_profiles;
CREATE TRIGGER trg_patient_profiles_immutable_owner
  BEFORE UPDATE ON public.patient_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_patient_profile_ownership_change();

-- 4. Least-privilege table grants & Row Level Security
-- Patient profiles cannot be self-deleted directly via Data API; deletion cascades only from auth.users.
REVOKE ALL ON TABLE public.patient_profiles FROM anon;
REVOKE DELETE ON TABLE public.patient_profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.patient_profiles TO authenticated;

ALTER TABLE public.patient_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "patient_profiles_select_own" ON public.patient_profiles;
CREATE POLICY "patient_profiles_select_own"
  ON public.patient_profiles
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "patient_profiles_insert_own" ON public.patient_profiles;
CREATE POLICY "patient_profiles_insert_own"
  ON public.patient_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "patient_profiles_update_own" ON public.patient_profiles;
CREATE POLICY "patient_profiles_update_own"
  ON public.patient_profiles
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "patient_profiles_delete_own" ON public.patient_profiles;

-- 5. Idempotent automatic profile provisioning when a new auth.users account is created.
-- Does not store auth credentials or collect full onboarding profile data.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.patient_profiles (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_create_patient_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_create_patient_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();
