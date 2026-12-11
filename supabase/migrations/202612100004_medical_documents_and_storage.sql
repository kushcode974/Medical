-- MedPass Migration 0004: Medical Documents Metadata & Private Storage Bucket
-- Creates public.medical_documents and private storage bucket 'medical-documents'
-- with strict per-patient RLS isolation and least-privilege table grants.

-- 1. Medical Documents Metadata Table
CREATE TABLE public.medical_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE,
  related_condition_id uuid REFERENCES public.medical_conditions(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text NOT NULL,
  original_filename text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  file_size bigint NOT NULL,
  document_date date,
  issuing_organization text,
  issuing_authority text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT medical_documents_title_len
    CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  CONSTRAINT medical_documents_category_valid
    CHECK (category IN (
      'laboratory_reports',
      'prescriptions',
      'consultation_reports',
      'imaging_reports',
      'hospital_records',
      'discharge_summaries',
      'surgical_records',
      'vaccination_records',
      'other'
    )),
  CONSTRAINT medical_documents_filename_len
    CHECK (char_length(btrim(original_filename)) BETWEEN 1 AND 255),
  CONSTRAINT medical_documents_storage_path_len
    CHECK (char_length(btrim(storage_path)) BETWEEN 5 AND 500),
  CONSTRAINT medical_documents_mime_valid
    CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT medical_documents_size_limit
    CHECK (file_size > 0 AND file_size <= 10485760),
  CONSTRAINT medical_documents_date_range
    CHECK (document_date IS NULL OR document_date >= DATE '1900-01-01'),
  CONSTRAINT medical_documents_org_len
    CHECK (issuing_organization IS NULL OR char_length(btrim(issuing_organization)) <= 160),
  CONSTRAINT medical_documents_authority_len
    CHECK (issuing_authority IS NULL OR char_length(btrim(issuing_authority)) <= 160),
  CONSTRAINT medical_documents_description_len
    CHECK (description IS NULL OR char_length(btrim(description)) <= 1000)
);

CREATE INDEX idx_medical_documents_patient_id
  ON public.medical_documents (patient_id);

CREATE INDEX idx_medical_documents_patient_created
  ON public.medical_documents (patient_id, created_at DESC);

CREATE INDEX idx_medical_documents_patient_category
  ON public.medical_documents (patient_id, category);

CREATE INDEX idx_medical_documents_related_condition
  ON public.medical_documents (related_condition_id)
  WHERE related_condition_id IS NOT NULL;

CREATE TRIGGER trg_medical_documents_updated_at
  BEFORE UPDATE ON public.medical_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_medical_documents_immutable_patient
  BEFORE UPDATE ON public.medical_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_child_record_reassignment();

-- Least-privilege table grants per MedPass Migration Standard
REVOKE ALL ON TABLE public.medical_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE
  ON TABLE public.medical_documents
  TO authenticated;
GRANT UPDATE (
  title,
  category,
  document_date,
  issuing_organization,
  issuing_authority,
  description,
  related_condition_id
)
  ON TABLE public.medical_documents
  TO authenticated;

ALTER TABLE public.medical_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "medical_documents_select_own"
  ON public.medical_documents
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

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
  );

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
  );

CREATE POLICY "medical_documents_delete_own"
  ON public.medical_documents
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.patient_profiles p
      WHERE p.id = medical_documents.patient_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- 2. Private Supabase Storage Bucket: medical-documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'medical-documents',
  'medical-documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
);

-- 3. Storage Object RLS Policies (folder prefix must equal verified auth.uid())
CREATE POLICY "medical_documents_storage_select_own"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

CREATE POLICY "medical_documents_storage_insert_own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

CREATE POLICY "medical_documents_storage_delete_own"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );
