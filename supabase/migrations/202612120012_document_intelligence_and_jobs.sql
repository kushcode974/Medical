-- ============================================================================
-- MedPass Migration 0012: OCR-02 Document Intelligence, Processing Jobs &
-- Patient-Confirmed Extraction Candidates
-- ============================================================================
-- Prerequisites: Migrations 0001-0011 applied.
-- Forward-only, non-destructive, patient-isolated, least-privilege schema.
--
-- Introduces:
--   1. public.document_processing_jobs       (server-managed OCR/extraction jobs)
--   2. public.document_extraction_candidates (staged patient-review candidates)
--   3. Integrity & state-machine triggers for both tables
--   4. Strict SELECT-only RLS & grants for authenticated patients
--   5. public.confirm_document_extraction_candidate(...) (SECURITY DEFINER)
--   6. public.dismiss_document_extraction_candidate(...) (SECURITY DEFINER)
--
-- Security Invariants:
--   - Does NOT drop, replace, or weaken enforce_patient_provenance_integrity(),
--     enforce_stage17_provenance_integrity(), or existing clinical RLS policies.
--   - OCR output never inserts directly into clinical tables.
--   - Patient confirmation is strictly distinct from clinician verification:
--     confirmed records always store source = 'imported_document' and
--     verification_status = 'unverified' (with NULL verified_by / verified_at).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. public.document_processing_jobs
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.document_processing_jobs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
  -- ON DELETE NO ACTION prevents standalone deletion of referenced versions while
  -- allowing parent medical_documents ON DELETE CASCADE to remove both atomically.
  document_version_id uuid NULL REFERENCES public.medical_document_versions(id) ON DELETE NO ACTION,
  file_sha256 text NOT NULL,
  provider text NOT NULL DEFAULT 'google_document_ai',
  pipeline_version text NOT NULL DEFAULT 'v1',
  status text NOT NULL DEFAULT 'queued',
  classified_category text NULL,
  classification_confidence numeric(4, 3) NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  last_error_code text NULL,
  last_error_message text NULL,
  idempotency_key text NOT NULL,
  started_at timestamptz NULL,
  completed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT doc_jobs_file_sha256_hex
    CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT doc_jobs_provider_valid
    CHECK (provider IN ('google_document_ai', 'paddleocr', 'pdf_text')),
  CONSTRAINT doc_jobs_pipeline_version_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(pipeline_version)) BETWEEN 1 AND 40),
  CONSTRAINT doc_jobs_status_valid
    CHECK (status IN ('queued', 'processing', 'succeeded', 'failed', 'needs_manual_entry')),
  CONSTRAINT doc_jobs_classified_category_valid
    CHECK (
      classified_category IS NULL
      OR classified_category IN (
        'laboratory_reports',
        'diagnostic_reports',
        'imaging_reports',
        'health_checkup_reports',
        'prescriptions',
        'consultation_reports',
        'hospital_records',
        'discharge_summaries',
        'surgical_records',
        'referral_letters',
        'vaccination_records',
        'allergy_documentation',
        'medical_history_documents',
        'other'
      )
    ),
  CONSTRAINT doc_jobs_classification_confidence_range
    CHECK (
      classification_confidence IS NULL
      OR (classification_confidence >= 0 AND classification_confidence <= 1)
    ),
  CONSTRAINT doc_jobs_attempt_bounds
    CHECK (
      max_attempts BETWEEN 1 AND 10
      AND attempt_count >= 0
      AND attempt_count <= max_attempts
    ),
  CONSTRAINT doc_jobs_error_code_len
    CHECK (
      last_error_code IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(last_error_code)) BETWEEN 1 AND 80
    ),
  CONSTRAINT doc_jobs_error_message_len
    CHECK (
      last_error_message IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(last_error_message)) <= 300
    ),
  CONSTRAINT doc_jobs_idempotency_key_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(idempotency_key)) BETWEEN 8 AND 180),
  CONSTRAINT uq_document_processing_jobs_idempotency_key
    UNIQUE (idempotency_key),
  CONSTRAINT doc_jobs_timestamps_order
    CHECK (
      completed_at IS NULL
      OR started_at IS NULL
      OR completed_at >= started_at
    ),
  CONSTRAINT doc_jobs_terminal_completion_consistency
    CHECK (
      (status IN ('queued', 'processing') AND completed_at IS NULL)
      OR (status IN ('succeeded', 'failed', 'needs_manual_entry') AND completed_at IS NOT NULL)
    )
);

-- Prevent duplicate processing jobs for the same document + version + pipeline_version
CREATE UNIQUE INDEX IF NOT EXISTS uq_doc_jobs_doc_pipeline_no_ver
  ON public.document_processing_jobs (document_id, pipeline_version)
  WHERE document_version_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_doc_jobs_doc_ver_pipeline
  ON public.document_processing_jobs (document_id, document_version_id, pipeline_version)
  WHERE document_version_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_doc_jobs_patient_created
  ON public.document_processing_jobs (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_doc_jobs_patient_doc_status
  ON public.document_processing_jobs (patient_id, document_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_doc_jobs_status_queue
  ON public.document_processing_jobs (status, created_at ASC)
  WHERE status IN ('queued', 'failed');

-- ============================================================================
-- 2. public.document_extraction_candidates
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.document_extraction_candidates (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.document_processing_jobs(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
  candidate_type text NOT NULL,
  extracted_payload jsonb NOT NULL,
  source_page_number integer NULL,
  source_bounding_box jsonb NULL,
  source_excerpt text NULL,
  extraction_confidence numeric(4, 3) NULL,
  uncertainty_reason text NULL,
  suggested_provenance_source text NOT NULL DEFAULT 'imported_document',
  review_status text NOT NULL DEFAULT 'pending_review',
  reviewed_at timestamptz NULL,
  target_table text NULL,
  target_record_id uuid NULL,
  target_record_deleted_at timestamptz NULL,
  target_record_archived_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT doc_candidates_type_valid
    CHECK (
      candidate_type IN (
        'lab_result',
        'measurement',
        'medication',
        'encounter',
        'condition',
        'allergy',
        'document_metadata'
      )
    ),
  CONSTRAINT doc_candidates_payload_object
    CHECK (
      pg_catalog.jsonb_typeof(extracted_payload) = 'object'
      AND extracted_payload <> '{}'::jsonb
    ),
  CONSTRAINT doc_candidates_page_range
    CHECK (
      source_page_number IS NULL
      OR (source_page_number >= 1 AND source_page_number <= 500)
    ),
  CONSTRAINT doc_candidates_bbox_valid
    CHECK (
      source_bounding_box IS NULL
      OR (
        pg_catalog.jsonb_typeof(source_bounding_box) = 'object'
        AND source_bounding_box ? 'x'
        AND source_bounding_box ? 'y'
        AND source_bounding_box ? 'width'
        AND source_bounding_box ? 'height'
        AND pg_catalog.jsonb_typeof(source_bounding_box -> 'x') = 'number'
        AND pg_catalog.jsonb_typeof(source_bounding_box -> 'y') = 'number'
        AND pg_catalog.jsonb_typeof(source_bounding_box -> 'width') = 'number'
        AND pg_catalog.jsonb_typeof(source_bounding_box -> 'height') = 'number'
        AND (source_bounding_box ->> 'x')::numeric >= 0
        AND (source_bounding_box ->> 'x')::numeric <= 1
        AND (source_bounding_box ->> 'y')::numeric >= 0
        AND (source_bounding_box ->> 'y')::numeric <= 1
        AND (source_bounding_box ->> 'width')::numeric > 0
        AND (source_bounding_box ->> 'width')::numeric <= 1
        AND (source_bounding_box ->> 'height')::numeric > 0
        AND (source_bounding_box ->> 'height')::numeric <= 1
      )
    ),
  CONSTRAINT doc_candidates_excerpt_len
    CHECK (
      source_excerpt IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(source_excerpt)) <= 500
    ),
  CONSTRAINT doc_candidates_confidence_range
    CHECK (
      extraction_confidence IS NULL
      OR (extraction_confidence >= 0 AND extraction_confidence <= 1)
    ),
  CONSTRAINT doc_candidates_uncertainty_len
    CHECK (
      uncertainty_reason IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(uncertainty_reason)) BETWEEN 1 AND 500
    ),
  CONSTRAINT doc_candidates_provenance_source_valid
    CHECK (
      suggested_provenance_source IN (
        'imported_document',
        'laboratory_report',
        'hospital_record'
      )
    ),
  CONSTRAINT doc_candidates_review_status_valid
    CHECK (
      review_status IN (
        'pending_review',
        'confirmed',
        'edited_and_confirmed',
        'rejected',
        'duplicate_skipped'
      )
    ),
  CONSTRAINT doc_candidates_target_table_valid
    CHECK (
      target_table IS NULL
      OR target_table IN (
        'patient_laboratory_results',
        'patient_measurements',
        'patient_medications',
        'medical_encounters',
        'medical_conditions',
        'patient_allergies',
        'medical_documents'
      )
    ),
  CONSTRAINT doc_candidates_review_target_consistency
    CHECK (
      (
        review_status = 'pending_review'
        AND reviewed_at IS NULL
        AND target_table IS NULL
        AND target_record_id IS NULL
        AND target_record_deleted_at IS NULL
        AND target_record_archived_at IS NULL
      )
      OR (
        review_status IN ('confirmed', 'edited_and_confirmed')
        AND reviewed_at IS NOT NULL
        AND target_table IS NOT NULL
        AND (
          (target_record_id IS NOT NULL AND target_record_deleted_at IS NULL)
          OR (target_record_id IS NULL AND target_record_deleted_at IS NOT NULL)
        )
      )
      OR (
        review_status IN ('rejected', 'duplicate_skipped')
        AND reviewed_at IS NOT NULL
        AND target_table IS NULL
        AND target_record_id IS NULL
        AND target_record_deleted_at IS NULL
        AND target_record_archived_at IS NULL
      )
    ),
  CONSTRAINT doc_candidates_type_target_table_match
    CHECK (
      target_table IS NULL
      OR (candidate_type = 'lab_result' AND target_table = 'patient_laboratory_results')
      OR (candidate_type = 'measurement' AND target_table = 'patient_measurements')
      OR (candidate_type = 'medication' AND target_table = 'patient_medications')
      OR (candidate_type = 'encounter' AND target_table = 'medical_encounters')
      OR (candidate_type = 'condition' AND target_table = 'medical_conditions')
      OR (candidate_type = 'allergy' AND target_table = 'patient_allergies')
      OR (candidate_type = 'document_metadata' AND target_table = 'medical_documents')
    )
);

CREATE INDEX IF NOT EXISTS idx_doc_candidates_patient_review
  ON public.document_extraction_candidates (patient_id, review_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_doc_candidates_job_review
  ON public.document_extraction_candidates (job_id, review_status);

CREATE INDEX IF NOT EXISTS idx_doc_candidates_patient_doc
  ON public.document_extraction_candidates (patient_id, document_id, created_at DESC);

-- Prevent duplicate confirmed clinical records pointing to the same job + target row
CREATE UNIQUE INDEX IF NOT EXISTS uq_doc_candidates_job_target_record
  ON public.document_extraction_candidates (job_id, target_table, target_record_id)
  WHERE target_record_id IS NOT NULL;

-- ============================================================================
-- 3. Integrity & Lifecycle Triggers
-- ============================================================================
CREATE OR REPLACE FUNCTION public.validate_document_processing_job_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc_patient uuid;
  v_ver_doc uuid;
  v_ver_patient uuid;
BEGIN
  SELECT d.patient_id
  INTO v_doc_patient
  FROM public.medical_documents d
  WHERE d.id = NEW.document_id;

  IF v_doc_patient IS NULL OR v_doc_patient IS DISTINCT FROM NEW.patient_id THEN
    RAISE EXCEPTION 'Processing job document % does not belong to patient %.', NEW.document_id, NEW.patient_id
      USING ERRCODE = '42501';
  END IF;

  IF NEW.document_version_id IS NOT NULL THEN
    SELECT v.document_id, v.patient_id
    INTO v_ver_doc, v_ver_patient
    FROM public.medical_document_versions v
    WHERE v.id = NEW.document_version_id;

    IF v_ver_doc IS NULL
       OR v_ver_doc IS DISTINCT FROM NEW.document_id
       OR v_ver_patient IS DISTINCT FROM NEW.patient_id THEN
      RAISE EXCEPTION 'Document version % does not match document % and patient %.', NEW.document_version_id, NEW.document_id, NEW.patient_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.document_id IS DISTINCT FROM OLD.document_id
       OR NEW.document_version_id IS DISTINCT FROM OLD.document_version_id
       OR NEW.pipeline_version IS DISTINCT FROM OLD.pipeline_version
       OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key THEN
      RAISE EXCEPTION 'Processing job document, version, pipeline version, and idempotency key are immutable.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.status = 'succeeded' AND NEW.status IS DISTINCT FROM 'succeeded' THEN
      RAISE EXCEPTION 'Completed processing jobs cannot transition out of succeeded status.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NOT (
        (OLD.status = 'queued' AND NEW.status IN ('processing', 'failed', 'needs_manual_entry'))
        OR (OLD.status = 'processing' AND NEW.status IN ('succeeded', 'failed', 'needs_manual_entry', 'queued'))
        OR (OLD.status = 'failed' AND NEW.status IN ('queued', 'processing', 'needs_manual_entry'))
        OR (OLD.status = 'needs_manual_entry' AND NEW.status IN ('queued'))
      ) THEN
        RAISE EXCEPTION 'Invalid document processing job transition from % to %.', OLD.status, NEW.status
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_document_processing_job_integrity() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_document_extraction_candidate_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job_patient uuid;
  v_job_doc uuid;
  v_doc_patient uuid;
  v_target_exists boolean := false;
BEGIN
  SELECT j.patient_id, j.document_id
  INTO v_job_patient, v_job_doc
  FROM public.document_processing_jobs j
  WHERE j.id = NEW.job_id;

  IF v_job_patient IS NULL
     OR v_job_patient IS DISTINCT FROM NEW.patient_id
     OR v_job_doc IS DISTINCT FROM NEW.document_id THEN
    RAISE EXCEPTION 'Extraction candidate job % is inconsistent with document % and patient %.', NEW.job_id, NEW.document_id, NEW.patient_id
      USING ERRCODE = '42501';
  END IF;

  SELECT d.patient_id
  INTO v_doc_patient
  FROM public.medical_documents d
  WHERE d.id = NEW.document_id;

  IF v_doc_patient IS NULL OR v_doc_patient IS DISTINCT FROM NEW.patient_id THEN
    RAISE EXCEPTION 'Extraction candidate document % does not belong to patient %.', NEW.document_id, NEW.patient_id
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.review_status IS DISTINCT FROM 'pending_review'
       OR NEW.reviewed_at IS NOT NULL
       OR NEW.target_table IS NOT NULL
       OR NEW.target_record_id IS NOT NULL
       OR NEW.target_record_deleted_at IS NOT NULL
       OR NEW.target_record_archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Extraction candidates must start in pending_review status without target clinical records.'
        USING ERRCODE = '22023';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.job_id IS DISTINCT FROM OLD.job_id
       OR NEW.document_id IS DISTINCT FROM OLD.document_id
       OR NEW.candidate_type IS DISTINCT FROM OLD.candidate_type THEN
      RAISE EXCEPTION 'Candidate job, document, and type references are immutable.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.review_status <> 'pending_review' THEN
      -- Preserve terminal immutability while permitting controlled lifecycle sync when
      -- the confirmed target clinical record is later deleted or archived.
      IF NEW.review_status IS DISTINCT FROM OLD.review_status
         OR NEW.target_table IS DISTINCT FROM OLD.target_table
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
        RAISE EXCEPTION 'Candidates in terminal review status (%) cannot change review status, target table, or review timestamp.', OLD.review_status
          USING ERRCODE = '22023';
      END IF;

      IF NEW.target_record_id IS DISTINCT FROM OLD.target_record_id THEN
        IF NOT (
          OLD.review_status IN ('confirmed', 'edited_and_confirmed')
          AND OLD.target_record_id IS NOT NULL
          AND NEW.target_record_id IS NULL
          AND NEW.target_record_deleted_at IS NOT NULL
        ) THEN
          RAISE EXCEPTION 'Confirmed candidate target_record_id cannot be altered except when cleared by target deletion sync.'
            USING ERRCODE = '22023';
        END IF;
      END IF;
    END IF;

    -- Enforce polymorphic referential + same-patient ownership integrity on target_record_id
    IF NEW.target_record_id IS NOT NULL THEN
      IF NEW.target_table = 'patient_laboratory_results' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.patient_laboratory_results x
          WHERE x.id = NEW.target_record_id AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      ELSIF NEW.target_table = 'patient_measurements' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.patient_measurements x
          WHERE x.id = NEW.target_record_id AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      ELSIF NEW.target_table = 'patient_medications' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.patient_medications x
          WHERE x.id = NEW.target_record_id AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      ELSIF NEW.target_table = 'medical_encounters' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.medical_encounters x
          WHERE x.id = NEW.target_record_id AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      ELSIF NEW.target_table = 'medical_conditions' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.medical_conditions x
          WHERE x.id = NEW.target_record_id AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      ELSIF NEW.target_table = 'patient_allergies' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.patient_allergies x
          WHERE x.id = NEW.target_record_id AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      ELSIF NEW.target_table = 'medical_documents' THEN
        SELECT EXISTS (
          SELECT 1 FROM public.medical_documents x
          WHERE x.id = NEW.target_record_id
            AND x.id = NEW.document_id
            AND x.patient_id = NEW.patient_id
        ) INTO v_target_exists;
      END IF;

      IF NOT v_target_exists THEN
        RAISE EXCEPTION 'Target record % in % does not exist for patient %.', NEW.target_record_id, NEW.target_table, NEW.patient_id
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_document_extraction_candidate_integrity() FROM PUBLIC, anon, authenticated;

-- Attach deterministic triggers on document_processing_jobs
DROP TRIGGER IF EXISTS trg_doc_jobs_immutable_patient ON public.document_processing_jobs;
CREATE TRIGGER trg_doc_jobs_immutable_patient
  BEFORE UPDATE ON public.document_processing_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_doc_jobs_integrity ON public.document_processing_jobs;
CREATE TRIGGER trg_doc_jobs_integrity
  BEFORE INSERT OR UPDATE ON public.document_processing_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_document_processing_job_integrity();

DROP TRIGGER IF EXISTS trg_doc_jobs_updated_at ON public.document_processing_jobs;
CREATE TRIGGER trg_doc_jobs_updated_at
  BEFORE UPDATE ON public.document_processing_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Attach deterministic triggers on document_extraction_candidates
DROP TRIGGER IF EXISTS trg_doc_candidates_immutable_patient ON public.document_extraction_candidates;
CREATE TRIGGER trg_doc_candidates_immutable_patient
  BEFORE UPDATE ON public.document_extraction_candidates
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

DROP TRIGGER IF EXISTS trg_doc_candidates_integrity ON public.document_extraction_candidates;
CREATE TRIGGER trg_doc_candidates_integrity
  BEFORE INSERT OR UPDATE ON public.document_extraction_candidates
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_document_extraction_candidate_integrity();

DROP TRIGGER IF EXISTS trg_doc_candidates_updated_at ON public.document_extraction_candidates;
CREATE TRIGGER trg_doc_candidates_updated_at
  BEFORE UPDATE ON public.document_extraction_candidates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Sync stale document links & extraction candidate target references when linked
-- clinical records are deleted or encounters are archived (preserves medical history & audits).
CREATE OR REPLACE FUNCTION public.sync_document_links_and_candidates_on_record_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_link_type text;
BEGIN
  IF TG_TABLE_NAME = 'patient_laboratory_results' THEN
    v_link_type := 'lab_result';
  ELSIF TG_TABLE_NAME = 'patient_measurements' THEN
    v_link_type := 'measurement';
  ELSIF TG_TABLE_NAME = 'patient_medications' THEN
    v_link_type := 'medication';
  ELSIF TG_TABLE_NAME = 'medical_encounters' THEN
    v_link_type := 'encounter';
  ELSIF TG_TABLE_NAME = 'medical_conditions' THEN
    v_link_type := 'condition';
  ELSIF TG_TABLE_NAME = 'patient_allergies' THEN
    v_link_type := 'allergy';
  ELSE
    RETURN OLD;
  END IF;

  DELETE FROM public.medical_document_links
  WHERE patient_id = OLD.patient_id
    AND target_type = v_link_type
    AND target_id = OLD.id;

  UPDATE public.document_extraction_candidates
  SET
    target_record_id = NULL,
    target_record_deleted_at = pg_catalog.now()
  WHERE patient_id = OLD.patient_id
    AND target_table = TG_TABLE_NAME
    AND target_record_id = OLD.id;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_document_links_and_candidates_on_record_delete()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_document_candidates_on_encounter_archive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('archived', 'entered_in_error')
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.document_extraction_candidates
    SET target_record_archived_at = COALESCE(target_record_archived_at, pg_catalog.now())
    WHERE patient_id = NEW.patient_id
      AND target_table = 'medical_encounters'
      AND target_record_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_document_candidates_on_encounter_archive()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_lab_results_sync_doc_refs_delete ON public.patient_laboratory_results;
CREATE TRIGGER trg_lab_results_sync_doc_refs_delete
  AFTER DELETE ON public.patient_laboratory_results
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_links_and_candidates_on_record_delete();

DROP TRIGGER IF EXISTS trg_measurements_sync_doc_refs_delete ON public.patient_measurements;
CREATE TRIGGER trg_measurements_sync_doc_refs_delete
  AFTER DELETE ON public.patient_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_links_and_candidates_on_record_delete();

DROP TRIGGER IF EXISTS trg_medications_sync_doc_refs_delete ON public.patient_medications;
CREATE TRIGGER trg_medications_sync_doc_refs_delete
  AFTER DELETE ON public.patient_medications
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_links_and_candidates_on_record_delete();

DROP TRIGGER IF EXISTS trg_encounters_sync_doc_refs_delete ON public.medical_encounters;
CREATE TRIGGER trg_encounters_sync_doc_refs_delete
  AFTER DELETE ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_links_and_candidates_on_record_delete();

DROP TRIGGER IF EXISTS trg_encounters_sync_doc_refs_archive ON public.medical_encounters;
CREATE TRIGGER trg_encounters_sync_doc_refs_archive
  AFTER UPDATE OF status ON public.medical_encounters
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_candidates_on_encounter_archive();

DROP TRIGGER IF EXISTS trg_conditions_sync_doc_refs_delete ON public.medical_conditions;
CREATE TRIGGER trg_conditions_sync_doc_refs_delete
  AFTER DELETE ON public.medical_conditions
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_links_and_candidates_on_record_delete();

DROP TRIGGER IF EXISTS trg_allergies_sync_doc_refs_delete ON public.patient_allergies;
CREATE TRIGGER trg_allergies_sync_doc_refs_delete
  AFTER DELETE ON public.patient_allergies
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_links_and_candidates_on_record_delete();

-- ============================================================================
-- 4. Least-Privilege Grants & Strict RLS (SELECT-Only for Authenticated)
-- ============================================================================
-- Authenticated patients cannot INSERT, UPDATE, or DELETE jobs or candidates
-- directly via Data API. Jobs/candidates are written exclusively server-side;
-- patient review mutations occur solely through the scoped RPCs below.
REVOKE ALL ON TABLE public.document_processing_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.document_processing_jobs TO authenticated;
ALTER TABLE public.document_processing_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "document_processing_jobs_select_own" ON public.document_processing_jobs;
CREATE POLICY "document_processing_jobs_select_own"
  ON public.document_processing_jobs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = document_processing_jobs.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_documents d
      WHERE d.id = document_processing_jobs.document_id
        AND d.patient_id = document_processing_jobs.patient_id
    )
  );

REVOKE ALL ON TABLE public.document_extraction_candidates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.document_extraction_candidates TO authenticated;
ALTER TABLE public.document_extraction_candidates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "document_extraction_candidates_select_own" ON public.document_extraction_candidates;
CREATE POLICY "document_extraction_candidates_select_own"
  ON public.document_extraction_candidates
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = document_extraction_candidates.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.medical_documents d
      WHERE d.id = document_extraction_candidates.document_id
        AND d.patient_id = document_extraction_candidates.patient_id
    )
  );

-- ============================================================================
-- 5. Narrowly Scoped Confirmation & Dismissal SECURITY DEFINER Functions
-- ============================================================================
CREATE OR REPLACE FUNCTION public.confirm_document_extraction_candidate(
  p_candidate_id uuid,
  p_edited_payload jsonb DEFAULT NULL
)
RETURNS TABLE (
  candidate_id uuid,
  review_status text,
  target_table text,
  target_record_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_patient_id uuid;
  v_cand public.document_extraction_candidates%ROWTYPE;
  v_doc public.medical_documents%ROWTYPE;
  v_job_id uuid;
  v_payload jsonb;
  v_next_review_status text;
  v_target_table text;
  v_link_target_type text;
  v_target_record_id uuid;
  v_source_details text;
  v_prev_jwt_role text;
  v_rel_encounter_id uuid;
  v_rel_condition_id uuid;
  v_test_date date;
  v_measured_at timestamptz;
  v_encounter_date date;
  v_doc_date date;
  v_next_doc_title text;
  v_next_doc_category text;
  v_next_doc_date date;
  v_next_doc_org text;
  v_next_doc_auth text;
  v_next_doc_desc text;
  v_rel_note text := 'Confirmed from document extraction';
  v_num_text text;
  v_num_val numeric;
  v_sec_val numeric;
  v_ref_low numeric;
  v_ref_high numeric;
  v_result_type text;
  v_lab_cat text;
  v_meas_type text;
  v_meas_cat text;
  v_meas_unit text;
  v_med_cat text;
  v_med_type text;
  v_med_route text;
  v_med_status text;
  v_med_start_date date;
  v_med_end_date date;
  v_enc_type text;
  v_enc_status text;
  v_enc_end_date date;
  v_adm_date date;
  v_dis_date date;
  v_fu_date date;
  v_cond_cat text;
  v_cond_status text;
  v_cond_sev text;
  v_diag_date date;
  v_allergy_cat text;
  v_allergy_type text;
  v_allergy_sev text;
  v_allergy_status text;
  v_first_rx_date date;
  v_last_rx_date date;
  v_res_date date;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated session required to confirm extracted records.'
      USING ERRCODE = '42501';
  END IF;

  IF p_candidate_id IS NULL THEN
    RAISE EXCEPTION 'Candidate identifier is required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.id
  INTO v_patient_id
  FROM public.patient_profiles p
  WHERE p.user_id = v_user_id;

  IF v_patient_id IS NULL THEN
    RAISE EXCEPTION 'Patient profile not found for authenticated user.'
      USING ERRCODE = '42501';
  END IF;

  -- Lock candidate row exclusively to serialize concurrent confirmation calls
  SELECT c.*
  INTO v_cand
  FROM public.document_extraction_candidates c
  WHERE c.id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND OR v_cand.patient_id IS DISTINCT FROM v_patient_id THEN
    RAISE EXCEPTION 'Extraction candidate not found or not owned by authenticated patient.'
      USING ERRCODE = '42501';
  END IF;

  -- Verify source document and job ownership consistency
  SELECT d.*
  INTO v_doc
  FROM public.medical_documents d
  WHERE d.id = v_cand.document_id
    AND d.patient_id = v_patient_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source medical document not found or not owned by authenticated patient.'
      USING ERRCODE = '42501';
  END IF;

  SELECT j.id
  INTO v_job_id
  FROM public.document_processing_jobs j
  WHERE j.id = v_cand.job_id
    AND j.patient_id = v_patient_id
    AND j.document_id = v_doc.id;

  IF v_job_id IS NULL THEN
    RAISE EXCEPTION 'Processing job does not match document and patient.'
      USING ERRCODE = '42501';
  END IF;

  -- Reject already-reviewed, rejected, skipped, or already-linked candidates
  IF v_cand.review_status IS DISTINCT FROM 'pending_review'
     OR v_cand.target_record_id IS NOT NULL THEN
    RAISE EXCEPTION 'Extraction candidate (%) has already been processed with status %.', v_cand.id, v_cand.review_status
      USING ERRCODE = '22023';
  END IF;

  -- Require explicit review edits if OCR flagged extraction uncertainty
  IF v_cand.uncertainty_reason IS NOT NULL AND p_edited_payload IS NULL THEN
    RAISE EXCEPTION 'Uncertain extracted records require explicit patient review edits before confirmation.'
      USING ERRCODE = '22023';
  END IF;

  IF p_edited_payload IS NOT NULL THEN
    IF pg_catalog.jsonb_typeof(p_edited_payload) <> 'object'
       OR p_edited_payload = '{}'::jsonb THEN
      RAISE EXCEPTION 'Edited payload must be a non-empty JSON object.'
        USING ERRCODE = '22023';
    END IF;
    v_payload := p_edited_payload;
    v_next_review_status := 'edited_and_confirmed';
  ELSE
    v_payload := v_cand.extracted_payload;
    v_next_review_status := 'confirmed';
  END IF;

  v_source_details := 'Confirmed from document: ' || pg_catalog.left(v_doc.title, 180);

  -- Validate optional cross-record link references inside caller's patient scope
  IF NULLIF(pg_catalog.btrim(v_payload ->> 'related_encounter_id'), '') IS NOT NULL THEN
    IF pg_catalog.btrim(v_payload ->> 'related_encounter_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Invalid related encounter identifier format.' USING ERRCODE = '22023';
    END IF;
    v_rel_encounter_id := pg_catalog.btrim(v_payload ->> 'related_encounter_id')::uuid;
    IF NOT EXISTS (
      SELECT 1
      FROM public.medical_encounters e
      WHERE e.id = v_rel_encounter_id
        AND e.patient_id = v_patient_id
    ) THEN
      RAISE EXCEPTION 'Referenced encounter does not belong to authenticated patient.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NULLIF(pg_catalog.btrim(v_payload ->> 'related_condition_id'), '') IS NOT NULL THEN
    IF pg_catalog.btrim(v_payload ->> 'related_condition_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Invalid related condition identifier format.' USING ERRCODE = '22023';
    END IF;
    v_rel_condition_id := pg_catalog.btrim(v_payload ->> 'related_condition_id')::uuid;
    IF NOT EXISTS (
      SELECT 1
      FROM public.medical_conditions mc
      WHERE mc.id = v_rel_condition_id
        AND mc.patient_id = v_patient_id
    ) THEN
      RAISE EXCEPTION 'Referenced medical condition does not belong to authenticated patient.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Temporarily mark transaction-local JWT role as internal OCR confirmation so
  -- unmodified provenance triggers permit source = 'imported_document' while
  -- keeping auth.uid() = v_user_id intact and still forbidding verified status.
  v_prev_jwt_role := pg_catalog.current_setting('request.jwt.claim.role', true);

  BEGIN
    PERFORM pg_catalog.set_config('request.jwt.claim.role', 'medpass_ocr_confirm', true);

    IF v_cand.candidate_type = 'lab_result' THEN
      v_target_table := 'patient_laboratory_results';
      v_link_target_type := 'lab_result';

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'test_name'), '') IS NULL
         OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'test_name')) NOT BETWEEN 2 AND 160 THEN
        RAISE EXCEPTION 'Laboratory test name must be between 2 and 160 characters.' USING ERRCODE = '22023';
      END IF;

      v_lab_cat := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'test_category'), ''), 'other');
      IF v_lab_cat NOT IN (
        'hematology', 'biochemistry', 'lipid_panel', 'metabolic_endocrine',
        'liver_function', 'renal_function', 'thyroid', 'urinalysis',
        'microbiology', 'immunology', 'coagulation', 'other'
      ) THEN
        RAISE EXCEPTION 'Unsupported laboratory test category: %.', v_lab_cat USING ERRCODE = '22023';
      END IF;

      v_result_type := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'result_type'), ''), 'numeric');
      IF v_result_type NOT IN ('numeric', 'text', 'qualitative') THEN
        RAISE EXCEPTION 'Unsupported laboratory result type: %.', v_result_type USING ERRCODE = '22023';
      END IF;

      v_num_text := NULLIF(pg_catalog.btrim(v_payload ->> 'numeric_value'), '');
      IF v_num_text IS NOT NULL THEN
        IF v_num_text !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
          RAISE EXCEPTION 'Laboratory numeric value must be a finite decimal number.' USING ERRCODE = '22023';
        END IF;
        v_num_val := v_num_text::numeric;
      ELSE
        v_num_val := NULL;
      END IF;

      IF v_result_type = 'numeric' AND v_num_val IS NULL THEN
        RAISE EXCEPTION 'Numeric laboratory results require a finite numeric value.' USING ERRCODE = '22023';
      END IF;

      IF v_result_type IN ('text', 'qualitative')
         AND (
           NULLIF(pg_catalog.btrim(v_payload ->> 'result_text'), '') IS NULL
           OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'result_text')) > 500
         ) THEN
        RAISE EXCEPTION 'Text and qualitative laboratory results require result_text (1..500 chars).' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'qualitative_value'), '') IS NOT NULL
         AND pg_catalog.btrim(v_payload ->> 'qualitative_value') NOT IN (
           'positive', 'negative', 'reactive', 'non_reactive', 'detected',
           'not_detected', 'indeterminate', 'normal', 'abnormal', 'other'
         ) THEN
        RAISE EXCEPTION 'Unsupported qualitative lab value.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'unit'), '') IS NOT NULL
         AND pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'unit')) > 40 THEN
        RAISE EXCEPTION 'Laboratory unit exceeds 40 characters.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'reference_range_low'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'reference_range_low') !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
          RAISE EXCEPTION 'Invalid laboratory reference_range_low value.' USING ERRCODE = '22023';
        END IF;
        v_ref_low := pg_catalog.btrim(v_payload ->> 'reference_range_low')::numeric;
      ELSE
        v_ref_low := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'reference_range_high'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'reference_range_high') !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
          RAISE EXCEPTION 'Invalid laboratory reference_range_high value.' USING ERRCODE = '22023';
        END IF;
        v_ref_high := pg_catalog.btrim(v_payload ->> 'reference_range_high')::numeric;
      ELSE
        v_ref_high := NULL;
      END IF;

      IF v_ref_low IS NOT NULL AND v_ref_high IS NOT NULL AND v_ref_high < v_ref_low THEN
        RAISE EXCEPTION 'Laboratory reference_range_high must be >= reference_range_low.' USING ERRCODE = '22023';
      END IF;

      IF COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'abnormal_flag'), ''), 'not_specified') NOT IN (
        'not_specified', 'normal', 'low', 'high', 'critical_low', 'critical_high', 'abnormal'
      ) THEN
        RAISE EXCEPTION 'Unsupported laboratory abnormal_flag.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'test_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'test_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Laboratory test_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_test_date := pg_catalog.btrim(v_payload ->> 'test_date')::date;
      ELSE
        v_test_date := v_doc.document_date;
      END IF;
      IF v_test_date IS NULL OR v_test_date < DATE '1900-01-01' OR v_test_date > pg_catalog.current_date THEN
        RAISE EXCEPTION 'Laboratory test date must be between 1900-01-01 and today.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'result_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'result_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Laboratory result_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_res_date := pg_catalog.btrim(v_payload ->> 'result_date')::date;
        IF v_res_date < DATE '1900-01-01' OR v_res_date > pg_catalog.current_date OR v_res_date < v_test_date THEN
          RAISE EXCEPTION 'Laboratory result date must be between test date and today.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_res_date := NULL;
      END IF;

      INSERT INTO public.patient_laboratory_results (
        patient_id,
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
        source_details,
        verification_status,
        verified_by,
        verified_at,
        verification_notes
      )
      VALUES (
        v_patient_id,
        pg_catalog.btrim(v_payload ->> 'test_name'),
        v_lab_cat,
        v_result_type,
        v_num_val,
        NULLIF(pg_catalog.btrim(v_payload ->> 'result_text'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'qualitative_value'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'unit'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'reference_range_text'), ''),
        v_ref_low,
        v_ref_high,
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'abnormal_flag'), ''), 'not_specified'),
        NULLIF(pg_catalog.btrim(v_payload ->> 'specimen_type'), ''),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'performing_laboratory'), ''), v_doc.issuing_organization),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'ordering_clinician'), ''), v_doc.issuing_authority),
        v_test_date,
        v_res_date,
        NULLIF(pg_catalog.btrim(v_payload ->> 'clinical_notes'), ''),
        v_rel_encounter_id,
        v_doc.id,
        'imported_document',
        v_source_details,
        'unverified',
        NULL,
        NULL,
        NULL
      )
      RETURNING id INTO v_target_record_id;

    ELSIF v_cand.candidate_type = 'measurement' THEN
      v_target_table := 'patient_measurements';
      v_link_target_type := 'measurement';

      v_meas_type := NULLIF(pg_catalog.btrim(v_payload ->> 'measurement_type'), '');
      v_meas_cat := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'measurement_category'), ''), 'vital_signs');
      v_meas_unit := NULLIF(pg_catalog.btrim(v_payload ->> 'unit'), '');
      v_num_text := NULLIF(pg_catalog.btrim(v_payload ->> 'numeric_value'), '');

      IF v_meas_type IS NULL
         OR v_meas_type NOT IN (
           'blood_pressure', 'heart_rate', 'body_temperature', 'respiratory_rate',
           'oxygen_saturation', 'height', 'weight', 'bmi', 'waist_circumference',
           'blood_glucose', 'other'
         ) THEN
        RAISE EXCEPTION 'Unsupported measurement type.' USING ERRCODE = '22023';
      END IF;

      IF v_meas_cat NOT IN ('vital_signs', 'body_measurement', 'other') THEN
        RAISE EXCEPTION 'Unsupported measurement category: %.', v_meas_cat USING ERRCODE = '22023';
      END IF;

      IF v_meas_type = 'other'
         AND (
           NULLIF(pg_catalog.btrim(v_payload ->> 'measurement_label'), '') IS NULL
           OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'measurement_label')) NOT BETWEEN 2 AND 120
         ) THEN
        RAISE EXCEPTION 'Custom measurements require a label between 2 and 120 characters.' USING ERRCODE = '22023';
      END IF;

      IF v_num_text IS NULL OR v_num_text !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
        RAISE EXCEPTION 'Measurement numeric_value must be a valid finite decimal number.' USING ERRCODE = '22023';
      END IF;
      v_num_val := v_num_text::numeric;
      IF v_num_val <= 0 OR v_num_val > 10000 THEN
        RAISE EXCEPTION 'Measurement numeric_value must be > 0 and <= 10000.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'secondary_value'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'secondary_value') !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
          RAISE EXCEPTION 'Measurement secondary_value must be a finite decimal number.' USING ERRCODE = '22023';
        END IF;
        v_sec_val := pg_catalog.btrim(v_payload ->> 'secondary_value')::numeric;
        IF v_sec_val <= 0 OR v_sec_val > 10000 THEN
          RAISE EXCEPTION 'Measurement secondary_value must be > 0 and <= 10000.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_sec_val := NULL;
      END IF;

      IF v_meas_type = 'blood_pressure' AND (v_sec_val IS NULL OR v_num_val <= v_sec_val) THEN
        RAISE EXCEPTION 'Blood pressure requires systolic numeric_value > diastolic secondary_value.' USING ERRCODE = '22023';
      END IF;

      IF v_meas_unit IS NULL OR pg_catalog.char_length(v_meas_unit) > 32 THEN
        RAISE EXCEPTION 'Measurement unit is required (1..32 chars).' USING ERRCODE = '22023';
      END IF;

      IF (v_meas_type = 'blood_pressure' AND v_meas_unit <> 'mmHg')
         OR (v_meas_type = 'heart_rate' AND v_meas_unit <> 'bpm')
         OR (v_meas_type = 'body_temperature' AND v_meas_unit NOT IN ('°C', '°F'))
         OR (v_meas_type = 'respiratory_rate' AND v_meas_unit <> 'breaths/min')
         OR (v_meas_type = 'oxygen_saturation' AND v_meas_unit <> '%')
         OR (v_meas_type = 'height' AND v_meas_unit NOT IN ('cm', 'm', 'in', 'ft'))
         OR (v_meas_type = 'weight' AND v_meas_unit NOT IN ('kg', 'lb'))
         OR (v_meas_type = 'bmi' AND v_meas_unit <> 'kg/m²')
         OR (v_meas_type = 'waist_circumference' AND v_meas_unit NOT IN ('cm', 'in'))
         OR (v_meas_type = 'blood_glucose' AND v_meas_unit NOT IN ('mg/dL', 'mmol/L')) THEN
        RAISE EXCEPTION 'Invalid unit % for measurement type %.', v_meas_unit, v_meas_type USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'reference_range_low'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'reference_range_low') !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
          RAISE EXCEPTION 'Invalid measurement reference_range_low.' USING ERRCODE = '22023';
        END IF;
        v_ref_low := pg_catalog.btrim(v_payload ->> 'reference_range_low')::numeric;
      ELSE
        v_ref_low := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'reference_range_high'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'reference_range_high') !~ '^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$' THEN
          RAISE EXCEPTION 'Invalid measurement reference_range_high.' USING ERRCODE = '22023';
        END IF;
        v_ref_high := pg_catalog.btrim(v_payload ->> 'reference_range_high')::numeric;
      ELSE
        v_ref_high := NULL;
      END IF;

      IF v_ref_low IS NOT NULL AND v_ref_high IS NOT NULL AND v_ref_high < v_ref_low THEN
        RAISE EXCEPTION 'Measurement reference_range_high must be >= reference_range_low.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'measured_at'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'measured_at') !~* '^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:[T ][0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:Z|[+-][0-9]{2}:?[0-9]{2})?)?$' THEN
          RAISE EXCEPTION 'Measurement measured_at must be a valid ISO date or timestamp.' USING ERRCODE = '22023';
        END IF;
        v_measured_at := pg_catalog.btrim(v_payload ->> 'measured_at')::timestamptz;
      ELSE
        v_measured_at := v_doc.document_date::timestamptz;
      END IF;
      IF v_measured_at IS NULL
         OR v_measured_at < TIMESTAMPTZ '1900-01-01T00:00:00Z'
         OR v_measured_at > (pg_catalog.now() + INTERVAL '1 day') THEN
        RAISE EXCEPTION 'Measurement timestamp must be between 1900-01-01 and today.' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.patient_measurements (
        patient_id,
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
        source_details,
        verification_status,
        verified_by,
        verified_at,
        verification_notes
      )
      VALUES (
        v_patient_id,
        v_meas_cat,
        v_meas_type,
        NULLIF(pg_catalog.btrim(v_payload ->> 'measurement_label'), ''),
        v_num_val,
        v_sec_val,
        v_meas_unit,
        v_measured_at,
        NULLIF(pg_catalog.btrim(v_payload ->> 'reference_range_text'), ''),
        v_ref_low,
        v_ref_high,
        false,
        NULLIF(pg_catalog.btrim(v_payload ->> 'notes'), ''),
        v_rel_encounter_id,
        v_doc.id,
        'imported_document',
        v_source_details,
        'unverified',
        NULL,
        NULL,
        NULL
      )
      RETURNING id INTO v_target_record_id;

    ELSIF v_cand.candidate_type = 'medication' THEN
      v_target_table := 'patient_medications';
      v_link_target_type := 'medication';
      v_rel_note := 'Imported from prescription/document (unverified; confirmation is not proof of active intake)';

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'medication_name'), '') IS NULL
         OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'medication_name')) NOT BETWEEN 2 AND 160 THEN
        RAISE EXCEPTION 'Medication name must be between 2 and 160 characters.' USING ERRCODE = '22023';
      END IF;

      v_med_cat := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'medication_category'), ''), 'other');
      IF v_med_cat NOT IN (
        'cardiovascular', 'endocrine_metabolic', 'respiratory', 'gastrointestinal',
        'neurological', 'mental_health', 'anti_infective', 'pain_anti_inflammatory',
        'allergy_immunology', 'hematology', 'dermatological', 'vitamins_supplements', 'other'
      ) THEN
        RAISE EXCEPTION 'Unsupported medication category: %.', v_med_cat USING ERRCODE = '22023';
      END IF;

      v_med_type := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'medication_type'), ''), 'prescription');
      IF v_med_type NOT IN ('prescription', 'over_the_counter', 'supplement', 'other') THEN
        RAISE EXCEPTION 'Unsupported medication type: %.', v_med_type USING ERRCODE = '22023';
      END IF;

      v_med_route := NULLIF(pg_catalog.btrim(v_payload ->> 'route'), '');
      IF v_med_route IS NOT NULL AND v_med_route NOT IN (
        'oral', 'sublingual', 'topical', 'inhaled', 'intravenous', 'intramuscular',
        'subcutaneous', 'ophthalmic', 'otic', 'nasal', 'rectal', 'transdermal', 'other'
      ) THEN
        RAISE EXCEPTION 'Unsupported medication route: %.', v_med_route USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'strength'), '') IS NOT NULL
         AND pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'strength')) > 40 THEN
        RAISE EXCEPTION 'Medication strength exceeds 40 characters.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'strength_unit'), '') IS NOT NULL THEN
        IF NULLIF(pg_catalog.btrim(v_payload ->> 'strength'), '') IS NULL THEN
          RAISE EXCEPTION 'Medication strength_unit requires strength value.' USING ERRCODE = '22023';
        END IF;
        IF pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'strength_unit')) > 40 THEN
          RAISE EXCEPTION 'Medication strength_unit exceeds 40 characters.' USING ERRCODE = '22023';
        END IF;
      END IF;

      IF (NULLIF(pg_catalog.btrim(v_payload ->> 'dosage_amount'), '') IS NULL)
         IS DISTINCT FROM (NULLIF(pg_catalog.btrim(v_payload ->> 'dosage_unit'), '') IS NULL) THEN
        RAISE EXCEPTION 'Medication dosage_amount and dosage_unit must be provided together.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'dosage_amount'), '') IS NOT NULL
         AND (
           pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'dosage_amount')) > 40
           OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'dosage_unit')) > 40
         ) THEN
        RAISE EXCEPTION 'Medication dosage_amount and dosage_unit must be <= 40 characters.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'frequency'), '') IS NOT NULL
         AND pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'frequency')) > 120 THEN
        RAISE EXCEPTION 'Medication frequency exceeds 120 characters.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'instructions'), '') IS NOT NULL
         AND pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'instructions')) > 500 THEN
        RAISE EXCEPTION 'Medication instructions exceed 500 characters.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'start_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'start_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Medication start_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_med_start_date := pg_catalog.btrim(v_payload ->> 'start_date')::date;
        IF v_med_start_date < DATE '1900-01-01' OR v_med_start_date > (pg_catalog.current_date + 30) THEN
          RAISE EXCEPTION 'Medication start_date is out of valid range.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_med_start_date := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'end_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'end_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Medication end_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_med_end_date := pg_catalog.btrim(v_payload ->> 'end_date')::date;
        IF v_med_end_date < DATE '1900-01-01'
           OR (v_med_start_date IS NOT NULL AND v_med_end_date < v_med_start_date) THEN
          RAISE EXCEPTION 'Medication end_date must be >= 1900-01-01 and >= start_date.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_med_end_date := NULL;
      END IF;

      -- Imported prescriptions never default to active consumption; unedited confirmations
      -- strictly record status = 'prescribed' with source = 'imported_document' and 'unverified'.
      v_med_status := CASE
        WHEN p_edited_payload IS NOT NULL
             AND NULLIF(pg_catalog.btrim(v_payload ->> 'status'), '') IS NOT NULL
          THEN pg_catalog.btrim(v_payload ->> 'status')
        ELSE 'prescribed'
      END;
      IF v_med_status NOT IN ('active', 'prescribed', 'on_hold', 'completed', 'discontinued', 'modified') THEN
        RAISE EXCEPTION 'Unsupported medication status: %.', v_med_status USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.patient_medications (
        patient_id,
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
        related_condition_id,
        related_document_id,
        indication,
        prescribing_clinician,
        prescribing_organization,
        status,
        source,
        verification_status,
        verified_by,
        verified_at,
        verification_notes
      )
      VALUES (
        v_patient_id,
        pg_catalog.btrim(v_payload ->> 'medication_name'),
        NULLIF(pg_catalog.btrim(v_payload ->> 'generic_name'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'brand_name'), ''),
        v_med_cat,
        v_med_type,
        NULLIF(pg_catalog.btrim(v_payload ->> 'strength'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'strength_unit'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'dosage_amount'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'dosage_unit'), ''),
        v_med_route,
        NULLIF(pg_catalog.btrim(v_payload ->> 'frequency'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'instructions'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'administration_notes'), ''),
        v_med_start_date,
        v_med_end_date,
        v_rel_condition_id,
        v_doc.id,
        NULLIF(pg_catalog.btrim(v_payload ->> 'indication'), ''),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'prescribing_clinician'), ''), v_doc.issuing_authority),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'prescribing_organization'), ''), v_doc.issuing_organization),
        v_med_status,
        'imported_document',
        'unverified',
        NULL,
        NULL,
        NULL
      )
      RETURNING id INTO v_target_record_id;

    ELSIF v_cand.candidate_type = 'encounter' THEN
      v_target_table := 'medical_encounters';
      v_link_target_type := 'encounter';

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'title'), '') IS NULL
         OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'title')) NOT BETWEEN 2 AND 160 THEN
        RAISE EXCEPTION 'Visit title must be between 2 and 160 characters.' USING ERRCODE = '22023';
      END IF;

      v_enc_type := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'encounter_type'), ''), 'clinic_consultation');
      IF v_enc_type NOT IN (
        'hospital_admission', 'hospital_discharge', 'clinic_consultation', 'doctor_visit',
        'emergency_visit', 'diagnostic_investigation', 'laboratory_visit', 'follow_up',
        'surgical_procedure', 'telehealth_visit', 'patient_reported_event', 'other'
      ) THEN
        RAISE EXCEPTION 'Unsupported encounter type: %.', v_enc_type USING ERRCODE = '22023';
      END IF;

      v_enc_status := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'status'), ''), 'completed');
      IF v_enc_status NOT IN ('planned', 'in_progress', 'completed', 'cancelled') THEN
        RAISE EXCEPTION 'Unsupported initial encounter confirmation status: %.', v_enc_status USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'encounter_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'encounter_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Encounter date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_encounter_date := pg_catalog.btrim(v_payload ->> 'encounter_date')::date;
      ELSE
        v_encounter_date := v_doc.document_date;
      END IF;
      IF v_encounter_date IS NULL
         OR v_encounter_date < DATE '1900-01-01'
         OR (v_enc_status <> 'planned' AND v_encounter_date > pg_catalog.current_date) THEN
        RAISE EXCEPTION 'Encounter date is missing or outside allowed range.' USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'encounter_end_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'encounter_end_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'encounter_end_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_enc_end_date := pg_catalog.btrim(v_payload ->> 'encounter_end_date')::date;
      ELSE
        v_enc_end_date := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'admission_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'admission_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'admission_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_adm_date := pg_catalog.btrim(v_payload ->> 'admission_date')::date;
      ELSE
        v_adm_date := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'discharge_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'discharge_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'discharge_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_dis_date := pg_catalog.btrim(v_payload ->> 'discharge_date')::date;
      ELSE
        v_dis_date := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'follow_up_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'follow_up_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'follow_up_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_fu_date := pg_catalog.btrim(v_payload ->> 'follow_up_date')::date;
      ELSE
        v_fu_date := NULL;
      END IF;

      IF (v_enc_end_date IS NOT NULL AND (v_enc_end_date < DATE '1900-01-01' OR v_enc_end_date < v_encounter_date))
         OR (v_adm_date IS NOT NULL AND v_adm_date < DATE '1900-01-01')
         OR (v_dis_date IS NOT NULL AND v_dis_date < DATE '1900-01-01')
         OR (v_adm_date IS NOT NULL AND v_dis_date IS NOT NULL AND v_dis_date < v_adm_date)
         OR (v_dis_date IS NOT NULL AND v_encounter_date > v_dis_date)
         OR (v_enc_end_date IS NOT NULL AND v_adm_date IS NOT NULL AND v_enc_end_date < v_adm_date)
         OR (v_enc_end_date IS NOT NULL AND v_dis_date IS NOT NULL AND v_enc_end_date < v_dis_date)
         OR (v_fu_date IS NOT NULL AND (v_fu_date < DATE '1900-01-01' OR v_fu_date < v_encounter_date)) THEN
        RAISE EXCEPTION 'Encounter dates violate minimum bounds or chronological consistency.' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.medical_encounters (
        patient_id,
        encounter_type,
        title,
        encounter_date,
        encounter_end_date,
        admission_date,
        discharge_date,
        status,
        facility_name,
        department,
        clinician_name,
        clinician_specialty,
        reason_for_visit,
        chief_complaint,
        symptoms,
        clinical_summary,
        treatment_summary,
        outcome_notes,
        follow_up_instructions,
        follow_up_date,
        patient_notes,
        source,
        source_details,
        verification_status,
        verified_by,
        verified_at,
        verification_notes
      )
      VALUES (
        v_patient_id,
        v_enc_type,
        pg_catalog.btrim(v_payload ->> 'title'),
        v_encounter_date,
        v_enc_end_date,
        v_adm_date,
        v_dis_date,
        v_enc_status,
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'facility_name'), ''), v_doc.issuing_organization),
        NULLIF(pg_catalog.btrim(v_payload ->> 'department'), ''),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'clinician_name'), ''), v_doc.issuing_authority),
        NULLIF(pg_catalog.btrim(v_payload ->> 'clinician_specialty'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'reason_for_visit'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'chief_complaint'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'symptoms'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'clinical_summary'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'treatment_summary'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'outcome_notes'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'follow_up_instructions'), ''),
        v_fu_date,
        NULLIF(pg_catalog.btrim(v_payload ->> 'patient_notes'), ''),
        'imported_document',
        v_source_details,
        'unverified',
        NULL,
        NULL,
        NULL
      )
      RETURNING id INTO v_target_record_id;

    ELSIF v_cand.candidate_type = 'condition' THEN
      v_target_table := 'medical_conditions';
      v_link_target_type := 'condition';

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'condition_name'), '') IS NULL
         OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'condition_name')) NOT BETWEEN 2 AND 160 THEN
        RAISE EXCEPTION 'Condition name must be between 2 and 160 characters.' USING ERRCODE = '22023';
      END IF;

      v_cond_cat := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'category'), ''), 'other');
      IF v_cond_cat NOT IN (
        'cardiovascular', 'respiratory', 'endocrine_metabolic', 'neurological',
        'gastrointestinal', 'musculoskeletal', 'dermatological', 'hematologic',
        'immunologic', 'renal_urologic', 'infectious', 'mental_health',
        'reproductive', 'oncology', 'ophthalmologic_ent', 'genetic_congenital', 'other'
      ) THEN
        RAISE EXCEPTION 'Unsupported condition category: %.', v_cond_cat USING ERRCODE = '22023';
      END IF;

      v_cond_status := CASE
        WHEN p_edited_payload IS NOT NULL
             AND NULLIF(pg_catalog.btrim(v_payload ->> 'status'), '') IS NOT NULL
          THEN pg_catalog.btrim(v_payload ->> 'status')
        ELSE 'under_investigation'
      END;
      IF v_cond_status NOT IN (
        'active', 'resolved', 'remission', 'historical', 'under_investigation', 'monitoring', 'unknown'
      ) THEN
        RAISE EXCEPTION 'Unsupported condition status: %.', v_cond_status USING ERRCODE = '22023';
      END IF;

      v_cond_sev := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'severity'), ''), 'unknown');
      IF v_cond_sev NOT IN ('mild', 'moderate', 'severe', 'critical', 'unknown') THEN
        RAISE EXCEPTION 'Unsupported condition severity: %.', v_cond_sev USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'diagnosis_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'diagnosis_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Condition diagnosis_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_diag_date := pg_catalog.btrim(v_payload ->> 'diagnosis_date')::date;
        IF v_diag_date < DATE '1900-01-01' OR v_diag_date > pg_catalog.current_date THEN
          RAISE EXCEPTION 'Condition diagnosis_date must be between 1900-01-01 and today.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_diag_date := NULL;
      END IF;

      INSERT INTO public.medical_conditions (
        patient_id,
        condition_name,
        description,
        medical_code,
        category,
        diagnosis_date,
        status,
        severity,
        symptoms,
        diagnosing_clinician,
        healthcare_organization,
        treatment_notes,
        source,
        verification_status,
        verified_by,
        verified_at,
        verification_notes
      )
      VALUES (
        v_patient_id,
        pg_catalog.btrim(v_payload ->> 'condition_name'),
        NULLIF(pg_catalog.btrim(v_payload ->> 'description'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'medical_code'), ''),
        v_cond_cat,
        v_diag_date,
        v_cond_status,
        v_cond_sev,
        NULLIF(pg_catalog.btrim(v_payload ->> 'symptoms'), ''),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'diagnosing_clinician'), ''), v_doc.issuing_authority),
        COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'healthcare_organization'), ''), v_doc.issuing_organization),
        NULLIF(pg_catalog.btrim(v_payload ->> 'treatment_notes'), ''),
        'imported_document',
        'unverified',
        NULL,
        NULL,
        NULL
      )
      RETURNING id INTO v_target_record_id;

    ELSIF v_cand.candidate_type = 'allergy' THEN
      v_target_table := 'patient_allergies';
      v_link_target_type := 'allergy';

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'allergen_name'), '') IS NULL
         OR pg_catalog.char_length(pg_catalog.btrim(v_payload ->> 'allergen_name')) NOT BETWEEN 2 AND 160 THEN
        RAISE EXCEPTION 'Allergen name must be between 2 and 160 characters.' USING ERRCODE = '22023';
      END IF;

      v_allergy_cat := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'allergen_category'), ''), 'unknown');
      IF v_allergy_cat NOT IN (
        'medication', 'food', 'environmental', 'insect_venom', 'latex', 'contrast_media', 'other', 'unknown'
      ) THEN
        RAISE EXCEPTION 'Unsupported allergen category: %.', v_allergy_cat USING ERRCODE = '22023';
      END IF;

      -- Unedited OCR allergy mentions must remain suspected_allergy until explicitly confirmed by patient edit
      v_allergy_type := CASE
        WHEN p_edited_payload IS NOT NULL
             AND NULLIF(pg_catalog.btrim(v_payload ->> 'reaction_type'), '') IS NOT NULL
          THEN pg_catalog.btrim(v_payload ->> 'reaction_type')
        ELSE 'suspected_allergy'
      END;
      IF v_allergy_type NOT IN (
        'suspected_allergy', 'confirmed_allergy', 'intolerance', 'adverse_drug_reaction', 'other_adverse_reaction'
      ) THEN
        RAISE EXCEPTION 'Unsupported allergy reaction_type: %.', v_allergy_type USING ERRCODE = '22023';
      END IF;

      v_allergy_sev := COALESCE(NULLIF(pg_catalog.btrim(v_payload ->> 'severity'), ''), 'unknown');
      IF v_allergy_sev NOT IN ('mild', 'moderate', 'severe', 'life_threatening', 'unknown') THEN
        RAISE EXCEPTION 'Unsupported allergy severity: %.', v_allergy_sev USING ERRCODE = '22023';
      END IF;

      v_allergy_status := CASE
        WHEN p_edited_payload IS NOT NULL
             AND NULLIF(pg_catalog.btrim(v_payload ->> 'status'), '') IS NOT NULL
          THEN pg_catalog.btrim(v_payload ->> 'status')
        ELSE 'under_investigation'
      END;
      IF v_allergy_status NOT IN ('active', 'historical', 'resolved', 'under_investigation') THEN
        RAISE EXCEPTION 'Unsupported allergy status: %.', v_allergy_status USING ERRCODE = '22023';
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'first_reaction_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'first_reaction_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Allergy first_reaction_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_first_rx_date := pg_catalog.btrim(v_payload ->> 'first_reaction_date')::date;
        IF v_first_rx_date < DATE '1900-01-01' OR v_first_rx_date > pg_catalog.current_date THEN
          RAISE EXCEPTION 'Allergy first_reaction_date must be between 1900-01-01 and today.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_first_rx_date := NULL;
      END IF;

      IF NULLIF(pg_catalog.btrim(v_payload ->> 'last_reaction_date'), '') IS NOT NULL THEN
        IF pg_catalog.btrim(v_payload ->> 'last_reaction_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Allergy last_reaction_date must use YYYY-MM-DD format.' USING ERRCODE = '22023';
        END IF;
        v_last_rx_date := pg_catalog.btrim(v_payload ->> 'last_reaction_date')::date;
        IF v_last_rx_date < DATE '1900-01-01'
           OR v_last_rx_date > pg_catalog.current_date
           OR (v_first_rx_date IS NOT NULL AND v_last_rx_date < v_first_rx_date) THEN
          RAISE EXCEPTION 'Allergy last_reaction_date is invalid or earlier than first_reaction_date.' USING ERRCODE = '22023';
        END IF;
      ELSE
        v_last_rx_date := NULL;
      END IF;

      INSERT INTO public.patient_allergies (
        patient_id,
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
        source,
        verification_status,
        verified_by,
        verified_at,
        verification_notes
      )
      VALUES (
        v_patient_id,
        pg_catalog.btrim(v_payload ->> 'allergen_name'),
        v_allergy_cat,
        v_allergy_type,
        NULLIF(pg_catalog.btrim(v_payload ->> 'symptoms'), ''),
        v_allergy_sev,
        v_first_rx_date,
        v_last_rx_date,
        v_allergy_status,
        NULLIF(pg_catalog.btrim(v_payload ->> 'known_trigger'), ''),
        NULLIF(pg_catalog.btrim(v_payload ->> 'notes'), ''),
        'imported_document',
        'unverified',
        NULL,
        NULL,
        NULL
      )
      RETURNING id INTO v_target_record_id;

    ELSIF v_cand.candidate_type = 'document_metadata' THEN
      -- Preserve caller JWT role so normal medical_documents triggers & patient audit role apply.
      PERFORM pg_catalog.set_config('request.jwt.claim.role', COALESCE(v_prev_jwt_role, ''), true);

      v_target_table := 'medical_documents';
      v_link_target_type := NULL;
      v_target_record_id := v_doc.id;
      v_doc_date := NULLIF(pg_catalog.btrim(v_payload ->> 'document_date'), '')::date;

      IF v_doc_date IS NOT NULL
         AND (v_doc_date < DATE '1900-01-01' OR v_doc_date > pg_catalog.current_date) THEN
        RAISE EXCEPTION 'Document date must be between 1900-01-01 and today.'
          USING ERRCODE = '22023';
      END IF;

      -- Protect existing patient-entered metadata: unedited confirmation only backfills
      -- missing/blank fields (or 'other' category) and never silently overwrites non-empty fields.
      IF p_edited_payload IS NULL THEN
        v_next_doc_title := v_doc.title;
        v_next_doc_category := CASE
          WHEN v_doc.category = 'other'
               AND NULLIF(pg_catalog.btrim(v_payload ->> 'category'), '') IS NOT NULL
            THEN pg_catalog.btrim(v_payload ->> 'category')
          ELSE v_doc.category
        END;
        v_next_doc_date := COALESCE(v_doc.document_date, v_doc_date);
        v_next_doc_org := COALESCE(
          NULLIF(pg_catalog.btrim(v_doc.issuing_organization), ''),
          NULLIF(pg_catalog.btrim(v_payload ->> 'issuing_organization'), '')
        );
        v_next_doc_auth := COALESCE(
          NULLIF(pg_catalog.btrim(v_doc.issuing_authority), ''),
          NULLIF(pg_catalog.btrim(v_payload ->> 'issuing_authority'), '')
        );
        v_next_doc_desc := COALESCE(
          NULLIF(pg_catalog.btrim(v_doc.description), ''),
          NULLIF(pg_catalog.btrim(v_payload ->> 'description'), '')
        );
      ELSE
        v_next_doc_title := COALESCE(
          NULLIF(pg_catalog.btrim(v_payload ->> 'title'), ''),
          v_doc.title
        );
        v_next_doc_category := COALESCE(
          NULLIF(pg_catalog.btrim(v_payload ->> 'category'), ''),
          v_doc.category
        );
        v_next_doc_date := COALESCE(v_doc_date, v_doc.document_date);
        v_next_doc_org := COALESCE(
          NULLIF(pg_catalog.btrim(v_payload ->> 'issuing_organization'), ''),
          v_doc.issuing_organization
        );
        v_next_doc_auth := COALESCE(
          NULLIF(pg_catalog.btrim(v_payload ->> 'issuing_authority'), ''),
          v_doc.issuing_authority
        );
        v_next_doc_desc := COALESCE(
          NULLIF(pg_catalog.btrim(v_payload ->> 'description'), ''),
          v_doc.description
        );
      END IF;

      IF pg_catalog.char_length(pg_catalog.btrim(v_next_doc_title)) NOT BETWEEN 2 AND 160 THEN
        RAISE EXCEPTION 'Document title must be between 2 and 160 characters.'
          USING ERRCODE = '22023';
      END IF;

      IF v_next_doc_category NOT IN (
        'laboratory_reports', 'diagnostic_reports', 'imaging_reports', 'health_checkup_reports',
        'prescriptions', 'consultation_reports', 'hospital_records', 'discharge_summaries',
        'surgical_records', 'referral_letters', 'vaccination_records', 'allergy_documentation',
        'medical_history_documents', 'other'
      ) THEN
        RAISE EXCEPTION 'Unsupported document category: %.', v_next_doc_category
          USING ERRCODE = '22023';
      END IF;

      IF v_next_doc_org IS NOT NULL AND pg_catalog.char_length(v_next_doc_org) > 160 THEN
        RAISE EXCEPTION 'Issuing organization exceeds 160 characters.'
          USING ERRCODE = '22023';
      END IF;

      IF v_next_doc_auth IS NOT NULL AND pg_catalog.char_length(v_next_doc_auth) > 160 THEN
        RAISE EXCEPTION 'Issuing authority exceeds 160 characters.'
          USING ERRCODE = '22023';
      END IF;

      IF v_next_doc_desc IS NOT NULL AND pg_catalog.char_length(v_next_doc_desc) > 1000 THEN
        RAISE EXCEPTION 'Document description exceeds 1000 characters.'
          USING ERRCODE = '22023';
      END IF;

      IF v_next_doc_title IS DISTINCT FROM v_doc.title
         OR v_next_doc_category IS DISTINCT FROM v_doc.category
         OR v_next_doc_date IS DISTINCT FROM v_doc.document_date
         OR v_next_doc_org IS DISTINCT FROM v_doc.issuing_organization
         OR v_next_doc_auth IS DISTINCT FROM v_doc.issuing_authority
         OR v_next_doc_desc IS DISTINCT FROM v_doc.description THEN
        UPDATE public.medical_documents
        SET
          title = v_next_doc_title,
          category = v_next_doc_category,
          document_date = v_next_doc_date,
          issuing_organization = v_next_doc_org,
          issuing_authority = v_next_doc_auth,
          description = v_next_doc_desc
        WHERE id = v_doc.id
          AND patient_id = v_patient_id;
      END IF;

    ELSE
      RAISE EXCEPTION 'Unsupported candidate type: %.', v_cand.candidate_type
        USING ERRCODE = '22023';
    END IF;

    PERFORM pg_catalog.set_config('request.jwt.claim.role', COALESCE(v_prev_jwt_role, ''), true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('request.jwt.claim.role', COALESCE(v_prev_jwt_role, ''), true);
      RAISE;
  END;

  IF v_link_target_type IS NOT NULL THEN
    INSERT INTO public.medical_document_links (
      patient_id,
      document_id,
      target_type,
      target_id,
      relationship_note
    )
    VALUES (
      v_patient_id,
      v_doc.id,
      v_link_target_type,
      v_target_record_id,
      v_rel_note
    )
    ON CONFLICT (document_id, target_type, target_id) DO NOTHING;
  END IF;

  UPDATE public.document_extraction_candidates
  SET
    review_status = v_next_review_status,
    reviewed_at = pg_catalog.now(),
    target_table = v_target_table,
    target_record_id = v_target_record_id,
    extracted_payload = v_payload
  WHERE id = v_cand.id
    AND patient_id = v_patient_id;

  RETURN QUERY
  SELECT
    v_cand.id,
    v_next_review_status,
    v_target_table,
    v_target_record_id;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_document_extraction_candidate(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_document_extraction_candidate(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.dismiss_document_extraction_candidate(
  p_candidate_id uuid,
  p_review_status text DEFAULT 'rejected'
)
RETURNS TABLE (
  candidate_id uuid,
  review_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_patient_id uuid;
  v_cand public.document_extraction_candidates%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated session required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_candidate_id IS NULL THEN
    RAISE EXCEPTION 'Candidate identifier is required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_review_status NOT IN ('rejected', 'duplicate_skipped') THEN
    RAISE EXCEPTION 'Invalid dismissal status: %.', p_review_status
      USING ERRCODE = '22023';
  END IF;

  SELECT p.id
  INTO v_patient_id
  FROM public.patient_profiles p
  WHERE p.user_id = v_user_id;

  IF v_patient_id IS NULL THEN
    RAISE EXCEPTION 'Patient profile not found.'
      USING ERRCODE = '42501';
  END IF;

  SELECT c.*
  INTO v_cand
  FROM public.document_extraction_candidates c
  WHERE c.id = p_candidate_id
  FOR UPDATE;

  IF NOT FOUND OR v_cand.patient_id IS DISTINCT FROM v_patient_id THEN
    RAISE EXCEPTION 'Extraction candidate not found or not owned by authenticated patient.'
      USING ERRCODE = '42501';
  END IF;

  IF v_cand.review_status IS DISTINCT FROM 'pending_review' THEN
    RAISE EXCEPTION 'Candidate (%) is already in terminal status %.', v_cand.id, v_cand.review_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.document_extraction_candidates
  SET
    review_status = p_review_status,
    reviewed_at = pg_catalog.now()
  WHERE id = v_cand.id
    AND patient_id = v_patient_id;

  RETURN QUERY
  SELECT v_cand.id, p_review_status;
END;
$$;

REVOKE ALL ON FUNCTION public.dismiss_document_extraction_candidate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_document_extraction_candidate(uuid, text) TO authenticated;

COMMIT;
