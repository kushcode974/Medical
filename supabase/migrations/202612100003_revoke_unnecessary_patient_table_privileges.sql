-- MedPass Migration 0003: Revoke Unnecessary Table Privileges on Patient Tables
-- Removes inherited pg_default_acl privileges (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN)
-- from PUBLIC, anon, and authenticated on the four Stage 2 patient-data tables
-- while preserving intended CRUD permissions and all RLS policies.

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.patient_profiles
  FROM PUBLIC, anon, authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.emergency_contacts
  FROM PUBLIC, anon, authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.family_medical_history
  FROM PUBLIC, anon, authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.medical_conditions
  FROM PUBLIC, anon, authenticated;
