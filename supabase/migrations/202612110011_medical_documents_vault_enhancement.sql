-- ============================================================================
-- MedPass Migration 0011: Stage 20 — Medical Documents Vault Enhancement
-- ============================================================================
-- Prerequisites: Migrations 0001–0010 applied.
-- Forward-only, non-destructive migration adding:
--   1. Expanded medical document category CHECK constraint (preserving all existing categories)
--   2. Nullable lab & measurement foreign keys on public.medical_documents
--   3. public.medical_document_links (same-patient multi-record relationships without file copies)
--   4. public.medical_document_versions (append-only version tracking & history preserving originals)
-- ============================================================================

-- 1. Expand document categories while preserving every existing value
ALTER TABLE public.medical_documents
  DROP CONSTRAINT IF EXISTS medical_documents_category_valid;

ALTER TABLE public.medical_documents
  ADD CONSTRAINT medical_documents_category_valid
    CHECK (category IN (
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
    ));

-- 2. Add laboratory & measurement references to public.medical_documents
ALTER TABLE public.medical_documents
  ADD COLUMN IF NOT EXISTS related_lab_result_id uuid REFERENCES public.patient_laboratory_results(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS related_measurement_id uuid REFERENCES public.patient_measurements(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_medical_documents_related_lab
  ON public.medical_documents (related_lab_result_id)
  WHERE related_lab_result_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_medical_documents_related_measurement
  ON public.medical_documents (related_measurement_id)
  WHERE related_measurement_id IS NOT NULL;

GRANT UPDATE (
  related_lab_result_id,
  related_measurement_id
) ON TABLE public.medical_documents TO authenticated;

-- Update medical_documents RLS INSERT/UPDATE policies to enforce same-patient ownership on lab & measurement links too
DROP POLICY IF EXISTS "medical_documents_insert_own" ON public.medical_documents;
CREATE POLICY "medical_documents_insert_own"
  ON public.medical_documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND pg_catalog.split_part(medical_documents.storage_path, '/', 1) = (SELECT auth.uid())::text
    AND (
      medical_documents.related_condition_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.medical_conditions c
        WHERE c.id = medical_documents.related_condition_id
          AND c.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_allergy_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_allergies a
        WHERE a.id = medical_documents.related_allergy_id
          AND a.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_medication_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_medications m
        WHERE m.id = medical_documents.related_medication_id
          AND m.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.medical_encounters e
        WHERE e.id = medical_documents.related_encounter_id
          AND e.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_lab_result_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_laboratory_results l
        WHERE l.id = medical_documents.related_lab_result_id
          AND l.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_measurement_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_measurements ms
        WHERE ms.id = medical_documents.related_measurement_id
          AND ms.patient_id = medical_documents.patient_id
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
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND pg_catalog.split_part(medical_documents.storage_path, '/', 1) = (SELECT auth.uid())::text
    AND (
      medical_documents.related_condition_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.medical_conditions c
        WHERE c.id = medical_documents.related_condition_id
          AND c.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_allergy_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_allergies a
        WHERE a.id = medical_documents.related_allergy_id
          AND a.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_medication_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_medications m
        WHERE m.id = medical_documents.related_medication_id
          AND m.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_encounter_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.medical_encounters e
        WHERE e.id = medical_documents.related_encounter_id
          AND e.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_lab_result_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_laboratory_results l
        WHERE l.id = medical_documents.related_lab_result_id
          AND l.patient_id = medical_documents.patient_id
      )
    )
    AND (
      medical_documents.related_measurement_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.patient_measurements ms
        WHERE ms.id = medical_documents.related_measurement_id
          AND ms.patient_id = medical_documents.patient_id
      )
    )
  );

-- 3. Multi-Record Supporting Document Links (supports linking 1 file to multiple records without duplication)
CREATE TABLE IF NOT EXISTS public.medical_document_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  relationship_note text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT medical_document_links_target_valid
    CHECK (target_type IN (
      'encounter',
      'medication',
      'lab_result',
      'measurement',
      'condition',
      'allergy'
    )),
  CONSTRAINT medical_document_links_note_len
    CHECK (
      relationship_note IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(relationship_note)) <= 240
    ),
  CONSTRAINT uq_medical_document_links_target
    UNIQUE (document_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_medical_document_links_patient_doc
  ON public.medical_document_links (patient_id, document_id);

CREATE INDEX IF NOT EXISTS idx_medical_document_links_target
  ON public.medical_document_links (patient_id, target_type, target_id);

CREATE OR REPLACE FUNCTION public.validate_document_link_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc_patient uuid;
  v_owns_target boolean := false;
BEGIN
  SELECT d.patient_id INTO v_doc_patient
  FROM public.medical_documents d
  WHERE d.id = NEW.document_id;

  IF v_doc_patient IS NULL OR v_doc_patient IS DISTINCT FROM NEW.patient_id THEN
    RAISE EXCEPTION 'Document does not belong to patient %.', NEW.patient_id
      USING ERRCODE = '42501';
  END IF;

  IF NEW.target_type = 'encounter' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.medical_encounters x
      WHERE x.id = NEW.target_id AND x.patient_id = NEW.patient_id
    ) INTO v_owns_target;
  ELSIF NEW.target_type = 'medication' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.patient_medications x
      WHERE x.id = NEW.target_id AND x.patient_id = NEW.patient_id
    ) INTO v_owns_target;
  ELSIF NEW.target_type = 'lab_result' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.patient_laboratory_results x
      WHERE x.id = NEW.target_id AND x.patient_id = NEW.patient_id
    ) INTO v_owns_target;
  ELSIF NEW.target_type = 'measurement' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.patient_measurements x
      WHERE x.id = NEW.target_id AND x.patient_id = NEW.patient_id
    ) INTO v_owns_target;
  ELSIF NEW.target_type = 'condition' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.medical_conditions x
      WHERE x.id = NEW.target_id AND x.patient_id = NEW.patient_id
    ) INTO v_owns_target;
  ELSIF NEW.target_type = 'allergy' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.patient_allergies x
      WHERE x.id = NEW.target_id AND x.patient_id = NEW.patient_id
    ) INTO v_owns_target;
  END IF;

  IF NOT v_owns_target THEN
    RAISE EXCEPTION 'Linked medical record does not belong to patient %.', NEW.patient_id
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_document_link_integrity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_medical_document_links_integrity ON public.medical_document_links;
CREATE TRIGGER trg_medical_document_links_integrity
  BEFORE INSERT ON public.medical_document_links
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_document_link_integrity();

REVOKE ALL ON TABLE public.medical_document_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.medical_document_links TO authenticated;
ALTER TABLE public.medical_document_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "medical_document_links_select_own"
  ON public.medical_document_links
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_document_links.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "medical_document_links_insert_own"
  ON public.medical_document_links
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_document_links.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "medical_document_links_delete_own"
  ON public.medical_document_links
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_document_links.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 4. Append-Only Document Version Tracking (preserves original files cleanly)
CREATE TABLE IF NOT EXISTS public.medical_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  storage_path text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL,
  uploaded_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  version_notes text,
  is_latest boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT medical_document_versions_num_pos
    CHECK (version_number >= 1),
  CONSTRAINT medical_document_versions_mime_valid
    CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT medical_document_versions_size_limit
    CHECK (file_size > 0 AND file_size <= 10485760),
  CONSTRAINT medical_document_versions_path_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(storage_path)) BETWEEN 5 AND 500),
  CONSTRAINT medical_document_versions_filename_len
    CHECK (pg_catalog.char_length(pg_catalog.btrim(original_filename)) BETWEEN 1 AND 255),
  CONSTRAINT medical_document_versions_notes_len
    CHECK (
      version_notes IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(version_notes)) <= 500
    ),
  CONSTRAINT uq_medical_document_version_number
    UNIQUE (document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_medical_document_versions_doc
  ON public.medical_document_versions (patient_id, document_id, version_number DESC);

-- Backfill initial version v1 for every pre-existing document row safely
INSERT INTO public.medical_document_versions (
  patient_id,
  document_id,
  version_number,
  storage_path,
  original_filename,
  mime_type,
  file_size,
  uploaded_by_user_id,
  version_notes,
  is_latest,
  created_at
)
SELECT
  d.patient_id,
  d.id,
  1,
  d.storage_path,
  d.original_filename,
  d.mime_type,
  d.file_size,
  p.user_id,
  'Initial uploaded version',
  true,
  d.created_at
FROM public.medical_documents d
JOIN public.patient_profiles p ON p.id = d.patient_id
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.maintain_document_version_sequence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc_patient uuid;
  v_doc_title text;
  v_doc_source text;
  v_doc_verif text;
  v_next_ver integer;
BEGIN
  SELECT d.patient_id, d.title, d.source, d.verification_status
  INTO v_doc_patient, v_doc_title, v_doc_source, v_doc_verif
  FROM public.medical_documents d
  WHERE d.id = NEW.document_id;

  IF v_doc_patient IS NULL OR v_doc_patient IS DISTINCT FROM NEW.patient_id THEN
    RAISE EXCEPTION 'Document version does not belong to patient %.', NEW.patient_id
      USING ERRCODE = '42501';
  END IF;

  -- Serialize concurrent version uploads for the same document
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(NEW.document_id::text));

  SELECT COALESCE(pg_catalog.max(v.version_number), 0) + 1
  INTO v_next_ver
  FROM public.medical_document_versions v
  WHERE v.document_id = NEW.document_id;

  UPDATE public.medical_document_versions
  SET is_latest = false
  WHERE document_id = NEW.document_id
    AND is_latest = true;

  NEW.version_number := v_next_ver;
  NEW.is_latest := true;
  NEW.uploaded_by_user_id := COALESCE(NEW.uploaded_by_user_id, auth.uid());

  IF v_next_ver > 1 THEN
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
      new_values,
      change_summary
    )
    VALUES (
      NEW.patient_id,
      'medical_document',
      NEW.document_id,
      'updated',
      NEW.uploaded_by_user_id,
      'patient',
      v_doc_source,
      v_doc_source,
      v_doc_verif,
      v_doc_verif,
      pg_catalog.jsonb_build_object(
        'version_number', v_next_ver,
        'original_filename', NEW.original_filename
      ),
      'Uploaded version ' || v_next_ver || ' for document: ' || pg_catalog.left(v_doc_title, 120)
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.maintain_document_version_sequence() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_medical_document_versions_seq ON public.medical_document_versions;
CREATE TRIGGER trg_medical_document_versions_seq
  BEFORE INSERT ON public.medical_document_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.maintain_document_version_sequence();

-- Versions are append-only for authenticated users (immutable once stored; never silently overwritten)
REVOKE ALL ON TABLE public.medical_document_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.medical_document_versions TO authenticated;
ALTER TABLE public.medical_document_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "medical_document_versions_select_own"
  ON public.medical_document_versions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_document_versions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "medical_document_versions_insert_own"
  ON public.medical_document_versions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.patient_profiles p
      WHERE p.id = medical_document_versions.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
    AND pg_catalog.split_part(medical_document_versions.storage_path, '/', 1) = (SELECT auth.uid())::text
  );
