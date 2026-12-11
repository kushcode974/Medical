import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_0012_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/202612120012_document_intelligence_and_jobs.sql"
);
const MIGRATION_0008_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/202612110008_medical_encounter_records_foundation.sql"
);
const MIGRATION_0009_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/202612110009_measurements_and_laboratory_history.sql"
);

const sql = fs.readFileSync(MIGRATION_0012_PATH, "utf8");
const sqlWithoutComments = sql
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

const sql0008 = fs.readFileSync(MIGRATION_0008_PATH, "utf8");
const sql0009 = fs.readFileSync(MIGRATION_0009_PATH, "utf8");

describe("Migration 0012 static SQL & security invariants", () => {
  it("contains valid transaction boundaries, clean SQL, and leaves existing provenance triggers untouched", () => {
    expect(sql).toMatch(/^\s*--[\s\S]*\bBEGIN;/m);
    expect(sql).toMatch(/\bCOMMIT;\s*$/);
    expect(sql).not.toMatch(/&(amp|lt|gt|quot);/);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+FUNCTION\b/i);
    expect(sql).not.toMatch(
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.enforce_patient_provenance_integrity/i
    );
    expect(sql).not.toMatch(
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.enforce_stage17_provenance_integrity/i
    );

    expect(sql0008).toContain(
      "IF NEW.source IS NULL\n       OR NEW.source NOT IN ('patient_reported', 'unknown') THEN"
    );
    expect(sql0009).toContain(
      "IF NEW.source IS NULL OR NEW.source NOT IN ('patient_reported', 'unknown') THEN"
    );
  });

  it("resolves document-version deletion consistently without conflicting with immutability", () => {
    expect(sqlWithoutComments).toMatch(
      /document_id\s+uuid\s+NOT\s+NULL\s+REFERENCES\s+public\.medical_documents\(id\)\s+ON\s+DELETE\s+CASCADE/i
    );
    expect(sqlWithoutComments).toMatch(
      /document_version_id\s+uuid\s+NULL\s+REFERENCES\s+public\.medical_document_versions\(id\)\s+ON\s+DELETE\s+NO\s+ACTION/i
    );
    expect(sqlWithoutComments).not.toMatch(
      /document_version_id\s+uuid\s+NULL\s+REFERENCES\s+public\.medical_document_versions\(id\)\s+ON\s+DELETE\s+SET\s+NULL/i
    );
    expect(sqlWithoutComments).toContain(
      "OR NEW.document_version_id IS DISTINCT FROM OLD.document_version_id"
    );
  });

  it("cleans up stale target_record_id and document links on record deletion or encounter archival without unsafe cascades", () => {
    expect(sqlWithoutComments).toContain("target_record_deleted_at timestamptz NULL");
    expect(sqlWithoutComments).toContain("target_record_archived_at timestamptz NULL");
    expect(sqlWithoutComments).toContain(
      "public.sync_document_links_and_candidates_on_record_delete()"
    );
    expect(sqlWithoutComments).toContain(
      "public.sync_document_candidates_on_encounter_archive()"
    );

    for (const trgName of [
      "trg_lab_results_sync_doc_refs_delete",
      "trg_measurements_sync_doc_refs_delete",
      "trg_medications_sync_doc_refs_delete",
      "trg_encounters_sync_doc_refs_delete",
      "trg_encounters_sync_doc_refs_archive",
      "trg_conditions_sync_doc_refs_delete",
      "trg_allergies_sync_doc_refs_delete",
    ]) {
      expect(sqlWithoutComments).toContain(trgName);
    }

    // Must not cascade-delete documents or audit logs when clinical records are deleted
    expect(sqlWithoutComments).not.toMatch(
      /DELETE\s+FROM\s+public\.medical_documents\b/i
    );
    expect(sqlWithoutComments).not.toMatch(
      /DELETE\s+FROM\s+public\.medical_record_audit_logs\b/i
    );
    expect(sqlWithoutComments).not.toMatch(
      /DELETE\s+FROM\s+public\.document_extraction_candidates\b/i
    );
  });

  it("creates document_processing_jobs and document_extraction_candidates with strict constraints", () => {
    expect(sqlWithoutComments).toContain(
      "CREATE TABLE IF NOT EXISTS public.document_processing_jobs"
    );
    expect(sqlWithoutComments).toContain(
      "CREATE TABLE IF NOT EXISTS public.document_extraction_candidates"
    );

    expect(sqlWithoutComments).toContain(
      "uq_document_processing_jobs_idempotency_key"
    );
    expect(sqlWithoutComments).toContain("uq_doc_jobs_doc_pipeline_no_ver");
    expect(sqlWithoutComments).toContain("uq_doc_jobs_doc_ver_pipeline");
    expect(sqlWithoutComments).toContain("doc_jobs_file_sha256_hex");
    expect(sqlWithoutComments).toContain(
      "doc_jobs_terminal_completion_consistency"
    );

    expect(sqlWithoutComments).toContain("doc_candidates_excerpt_len");
    expect(sqlWithoutComments).toContain("doc_candidates_bbox_valid");
    expect(sqlWithoutComments).toContain("doc_candidates_confidence_range");
    expect(sqlWithoutComments).toContain(
      "doc_candidates_review_target_consistency"
    );
    expect(sqlWithoutComments).toContain("doc_candidates_type_target_table_match");
    expect(sqlWithoutComments).toContain("uq_doc_candidates_job_target_record");
  });

  it("enforces SELECT-only least-privilege grants and patient RLS on both tables", () => {
    expect(sqlWithoutComments).toContain(
      "REVOKE ALL ON TABLE public.document_processing_jobs FROM PUBLIC, anon, authenticated;"
    );
    expect(sqlWithoutComments).toContain(
      "GRANT SELECT ON TABLE public.document_processing_jobs TO authenticated;"
    );
    expect(sqlWithoutComments).toContain(
      "ALTER TABLE public.document_processing_jobs ENABLE ROW LEVEL SECURITY;"
    );

    expect(sqlWithoutComments).toContain(
      "REVOKE ALL ON TABLE public.document_extraction_candidates FROM PUBLIC, anon, authenticated;"
    );
    expect(sqlWithoutComments).toContain(
      "GRANT SELECT ON TABLE public.document_extraction_candidates TO authenticated;"
    );
    expect(sqlWithoutComments).toContain(
      "ALTER TABLE public.document_extraction_candidates ENABLE ROW LEVEL SECURITY;"
    );

    expect(sqlWithoutComments).not.toMatch(
      /GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)\s+ON\s+TABLE\s+public\.document_processing_jobs\s+TO\s+(?:authenticated|anon|PUBLIC)/i
    );
    expect(sqlWithoutComments).not.toMatch(
      /GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)\s+ON\s+TABLE\s+public\.document_extraction_candidates\s+TO\s+(?:authenticated|anon|PUBLIC)/i
    );
  });

  it("hardens all SECURITY DEFINER functions with explicit empty search_path and least-privilege execution", () => {
    const definerCount = (
      sqlWithoutComments.match(/\bSECURITY DEFINER\b/g) ?? []
    ).length;
    const emptySearchPathCount = (
      sqlWithoutComments.match(/\bSET search_path = ''/g) ?? []
    ).length;
    expect(definerCount).toBe(6);
    expect(emptySearchPathCount).toBe(6);

    for (const internalFn of [
      "validate_document_processing_job_integrity()",
      "validate_document_extraction_candidate_integrity()",
      "sync_document_links_and_candidates_on_record_delete()",
      "sync_document_candidates_on_encounter_archive()",
    ]) {
      expect(sqlWithoutComments).toMatch(
        new RegExp(
          `REVOKE ALL ON FUNCTION public\\.${internalFn.replace("()", "\\(\\)")}\\s+FROM PUBLIC, anon, authenticated;`,
          "i"
        )
      );
    }

    expect(sqlWithoutComments).toContain(
      "REVOKE ALL ON FUNCTION public.confirm_document_extraction_candidate(uuid, jsonb) FROM PUBLIC, anon;"
    );
    expect(sqlWithoutComments).toContain(
      "GRANT EXECUTE ON FUNCTION public.confirm_document_extraction_candidate(uuid, jsonb) TO authenticated;"
    );
    expect(sqlWithoutComments).toContain(
      "REVOKE ALL ON FUNCTION public.dismiss_document_extraction_candidate(uuid, text) FROM PUBLIC, anon;"
    );
    expect(sqlWithoutComments).toContain(
      "GRANT EXECUTE ON FUNCTION public.dismiss_document_extraction_candidate(uuid, text) TO authenticated;"
    );

    expect(sqlWithoutComments).not.toMatch(
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.[a-z0-9_]*set_?(?:role|claim|guc|config)/i
    );
  });

  it("preserves auth.uid(), safely scopes and restores JWT role override on success & rollback, and blocks direct spoofing", () => {
    expect(sqlWithoutComments).toContain("v_user_id uuid := auth.uid();");
    expect(sqlWithoutComments).not.toContain("request.jwt.claim.sub");

    expect(sqlWithoutComments).toContain(
      "PERFORM pg_catalog.set_config('request.jwt.claim.role', 'medpass_ocr_confirm', true);"
    );
    const restoreMatches =
      sqlWithoutComments.match(
        /PERFORM pg_catalog\.set_config\('request\.jwt\.claim\.role', COALESCE\(v_prev_jwt_role, ''\), true\);/g
      ) ?? [];
    expect(restoreMatches.length).toBeGreaterThanOrEqual(3);
    expect(sqlWithoutComments).toContain("EXCEPTION\n    WHEN OTHERS THEN");
  });

  it("enforces comprehensive clinical payload validation for all 7 extraction types without inventing missing values", () => {
    // Finite numeric guard (blocks NaN / Infinity) & YYYY-MM-DD strict checks
    expect(sqlWithoutComments).toContain(
      "^[+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)$"
    );
    expect(sqlWithoutComments).toContain("^[0-9]{4}-[0-9]{2}-[0-9]{2}$");

    // Lab & Measurement validation
    expect(sqlWithoutComments).toContain("Unsupported laboratory test category");
    expect(sqlWithoutComments).toContain("Unsupported laboratory abnormal_flag");
    expect(sqlWithoutComments).toContain(
      "Invalid unit % for measurement type %."
    );
    expect(sqlWithoutComments).toContain(
      "Blood pressure requires systolic numeric_value > diastolic secondary_value."
    );

    // Medication pairing & safety
    expect(sqlWithoutComments).toContain("Unsupported medication category");
    expect(sqlWithoutComments).toContain("Unsupported medication route");
    expect(sqlWithoutComments).toContain(
      "Medication strength_unit requires strength value."
    );
    expect(sqlWithoutComments).toContain(
      "Medication dosage_amount and dosage_unit must be provided together."
    );
    expect(sqlWithoutComments).toContain(
      "Imported from prescription/document (unverified; confirmation is not proof of active intake)"
    );
    expect(sqlWithoutComments).toContain("ELSE 'prescribed'");

    // Encounter, Condition, Allergy, Metadata checks
    expect(sqlWithoutComments).toContain("Unsupported encounter type");
    expect(sqlWithoutComments).toContain("Unsupported condition category");
    expect(sqlWithoutComments).toContain("ELSE 'under_investigation'");
    expect(sqlWithoutComments).toContain("Unsupported allergen category");
    expect(sqlWithoutComments).toContain("ELSE 'suspected_allergy'");
    expect(sqlWithoutComments).toContain("Unsupported document category");
  });

  it("protects patient-entered document metadata, versions, and storage paths from silent OCR overwrites", () => {
    expect(sqlWithoutComments).toContain("IF p_edited_payload IS NULL THEN");
    expect(sqlWithoutComments).toContain("v_next_doc_title := v_doc.title;");
    expect(sqlWithoutComments).toContain("WHEN v_doc.category = 'other'");
    expect(sqlWithoutComments).toContain("COALESCE(v_doc.document_date, v_doc_date)");
    expect(sqlWithoutComments).not.toMatch(
      /UPDATE\s+public\.medical_document_versions\b/i
    );
    expect(sqlWithoutComments).not.toMatch(
      /UPDATE\s+public\.medical_documents[\s\S]{0,400}\bstorage_path\s*=/i
    );
  });

  it("enforces polymorphic target referential + patient ownership checks and concurrent/repeated confirmation guards", () => {
    for (const tableName of [
      "patient_laboratory_results",
      "patient_measurements",
      "patient_medications",
      "medical_encounters",
      "medical_conditions",
      "patient_allergies",
      "medical_documents",
    ]) {
      expect(sqlWithoutComments).toContain(`NEW.target_table = '${tableName}'`);
    }

    expect(sqlWithoutComments).toContain(
      "Referenced encounter does not belong to authenticated patient."
    );
    expect(sqlWithoutComments).toContain(
      "Referenced medical condition does not belong to authenticated patient."
    );
    expect(sqlWithoutComments).toContain("FOR UPDATE;");
    expect(sqlWithoutComments).toContain(
      "v_cand.review_status IS DISTINCT FROM 'pending_review'"
    );
    expect(sqlWithoutComments).toContain("'imported_document'");
    expect(sqlWithoutComments).toContain("'unverified'");
  });
});
