-- ============================================================================
-- MedPass Migration 0013: OCR-06A Scoped OCR Worker Table Grants
-- ============================================================================
-- Prerequisites: Migration 0012 (202612120012_document_intelligence_and_jobs)
-- applied.
--
-- Problem addressed:
--   Default PostgreSQL ACLs on tables owned by postgres in schema public grant
--   only Dxtm (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) to service_role,
--   without SELECT, INSERT, or UPDATE privileges.
--
-- Scope:
--   - Grants strictly minimal worker privileges on the two OCR staging tables:
--       * public.document_processing_jobs       -> SELECT, INSERT, UPDATE
--       * public.document_extraction_candidates -> SELECT, INSERT
--   - Grants zero privileges on clinical tables, patient_profiles,
--     medical_documents, medical_document_links, or medical_record_audit_logs.
--   - Does NOT modify RLS policies, triggers, functions, or migrations 0001-0012.
-- ============================================================================

BEGIN;

GRANT SELECT, INSERT, UPDATE
  ON TABLE public.document_processing_jobs
  TO service_role;

GRANT SELECT, INSERT
  ON TABLE public.document_extraction_candidates
  TO service_role;

COMMIT;
