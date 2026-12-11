# MedPass OCR-02 — Migration 0012 Security Review & Final Readiness Report

**Prepared SQL File:** `supabase/migrations/202612120012_document_intelligence_and_jobs.sql`  
**Status:** Finalized after independent review and validated locally. **NOT applied to remote Supabase (`cjolbaibnzrwwzccnmxn`).**

---

## 1. Repository & Migration Inspection Findings

Inspected local migrations `202612100001` through `202612110011`:
- **Next Available Migration Number:** `0012` (latest existing migration is `202612110011_medical_documents_vault_enhancement.sql`).
- **Provenance & Audit Functions Verified (`0006`–`0009`):**
  - `public.enforce_patient_provenance_integrity()` (`0008`) and `public.enforce_stage17_provenance_integrity()` (`0009`) inspect `COALESCE(NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''), NULLIF(auth.jwt() ->> 'role', ''), '')` and raise `42501` if `'authenticated'` attempts to assign `source` outside `('patient_reported', 'unknown')` or assign verified metadata.
  - `public.log_medical_record_audit_event()` (`0008`) and `public.log_stage17_audit_event()` (`0009`) set `v_actor_user_id := auth.uid()` and `v_actor_role := CASE WHEN v_jwt_role = 'authenticated' THEN 'patient' ELSE 'system' END`.
  - Migrations `0001`–`0011` and their triggers/RLS remain completely unmodified.

---

## 2. Finalized Security & Integrity Architecture

### 2.1 Stale Target & Document-Link Lifecycle Integrity
- Added `target_record_deleted_at timestamptz NULL` and `target_record_archived_at timestamptz NULL` on `public.document_extraction_candidates`, with updated consistency constraint `doc_candidates_review_target_consistency`.
- Added `public.sync_document_links_and_candidates_on_record_delete()` (`AFTER DELETE` triggers on `patient_laboratory_results`, `patient_measurements`, `patient_medications`, `medical_encounters`, `medical_conditions`, `patient_allergies`):
  - Removes orphaned `public.medical_document_links` rows for the deleted record.
  - Clears `target_record_id = NULL` and stamps `target_record_deleted_at = pg_catalog.now()` on matching `document_extraction_candidates` rows without deleting candidate history, uploaded documents, or `medical_record_audit_logs`.
- Added `public.sync_document_candidates_on_encounter_archive()` (`AFTER UPDATE OF status` on `medical_encounters` for `'archived'` / `'entered_in_error'`):
  - Stamps `target_record_archived_at` while keeping `target_record_id` and `medical_document_links` intact so archived medical history stays connected to source documents.

### 2.2 Document-Version Deletion Lifecycle (`ON DELETE NO ACTION`)
- `document_processing_jobs.document_version_id` uses `ON DELETE NO ACTION`, while `document_id` uses `ON DELETE CASCADE`.
- Direct deletion of a referenced `medical_document_versions` row fails (`23503`), preserving version-to-job immutability, while deleting a parent `medical_documents` row cascades cleanly to both child tables at statement end.

### 2.3 Internal Authorization (`set_config`) & Audit Identity
- `confirm_document_extraction_candidate` captures `v_user_id := auth.uid()` before any role change and never modifies `request.jwt.claim.sub` or `request.jwt.claims`.
- Temporarily sets transaction-local (`is_local = true`) `request.jwt.claim.role = 'medpass_ocr_confirm'` solely around the static clinical `INSERT` block, with explicit restoration both after completion and in `EXCEPTION WHEN OTHERS` (alongside subtransaction rollback on error), and explicit restoration **before** `UPDATE public.medical_documents` in the `document_metadata` branch and before `medical_document_links` insertion.
- **Audit identity outcome:** `medical_record_audit_logs.actor_user_id` records the patient's `auth.users.id`; `actor_role` records `'system'` for OCR clinical record creation and `'patient'` for `document_metadata` updates.
- **Unavoidable architectural scope limit documented transparently:** Because `0008`/`0009` triggers remain unmodified, direct raw SQL connections with `authenticated` privilege (outside Supabase PostgREST HTTP APIs) could technically execute `set_config` unless blocked at connection/pooler boundaries; PostgREST HTTP callers cannot.

### 2.4 Comprehensive Clinical Payload Validation (All 7 Extraction Types)
Inside `confirm_document_extraction_candidate`:
- **Strict Format Guards:** Rejects `NaN`/`Infinity`/malformed numerics via `^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$`, enforces `YYYY-MM-DD` and ISO timestamp formats before casting, and rejects malformed UUID cross-links before ownership checks.
- **Per-Type Validation:**
  - `lab_result`: `test_name` (`2..160`), 12 categories, 3 result types (`numeric`/`text`/`qualitative`), finite values, 10 qualitative values, `unit` (`<= 40`), `reference_range_high >= low`, 7 abnormal flags, non-future `test_date`/`result_date` (`>= 1900-01-01`).
  - `measurement`: 11 types, 3 categories, mandatory `measurement_label` for `other`, `(0, 10000]` finite values, BP systolic > diastolic pair, per-type unit allowlists (`mmHg`, `bpm`, `°C`/`°F`, `breaths/min`, `%`, `cm`/`m`/`in`/`ft`, `kg`/`lb`, `kg/m²`, `mg/dL`/`mmol/L`), `measured_at` bounded `[1900-01-01, now + 1 day]`.
  - `medication`: `medication_name` (`2..160`), 13 categories, 4 types, 13 routes, `strength_unit` requires `strength`, `dosage_amount` & `dosage_unit` must pair together, lengths enforced (`<= 40` / `<= 120` / `<= 500`), valid `start_date`/`end_date`.
  - `encounter`: `title` (`2..160`), 12 types, initial statuses (`planned`, `in_progress`, `completed`, `cancelled`), date bounds & chronological ordering (`end >= start`, `discharge >= admission`, `follow_up >= start`).
  - `condition`: `condition_name` (`2..160`), 17 categories, 7 statuses, 5 severities, bounded non-future `diagnosis_date`; unedited confirmation forces `status = 'under_investigation'`.
  - `allergy`: `allergen_name` (`2..160`), 8 categories, 5 reaction types, 5 severities, 4 statuses, bounded ordered dates; unedited confirmation forces `reaction_type = 'suspected_allergy'` and `status = 'under_investigation'`; never alters `allergy_declaration_status`.
  - `document_metadata`: validates all 14 categories, title/org/authority/description lengths, and non-future `document_date`; unedited confirmations preserve non-empty patient-entered metadata; skips no-op updates.

### 2.5 Medication Safety & Provenance Guarantees
- Imported prescriptions default to `status = 'prescribed'` when unedited (never `'active'`), always store `source = 'imported_document'` and `verification_status = 'unverified'` (`verified_by = NULL`, `verified_at = NULL`, `verification_notes = NULL`), and link via `medical_document_links` with an explicit notice that confirmation is not proof of active intake or clinical verification.
- Uncertain records (`uncertainty_reason IS NOT NULL`) cannot be confirmed without explicit `p_edited_payload` review edits.

---

## 3. Verification Boundaries (Local Environment vs Remote Runtime)

- **Local Toolchain Check:** Checked for `psql`, `supabase`, and `docker` locally — none are installed in this workspace environment, so live PostgreSQL execution could not run locally.
- **Static Checks Executed Locally (`src/lib/db/migration-0012.test.ts`):** Verify SQL transaction boundaries, absence of HTML escape corruption, non-modification of `0001`–`0011`, `ON DELETE NO ACTION` + `ON DELETE CASCADE`, deletion/archival sync triggers on all 6 target tables, `SELECT`-only grants & RLS, all 6 `SECURITY DEFINER` functions with `SET search_path = ''` and `REVOKE ALL`, JWT restoration in normal & `EXCEPTION` handlers, 7-type validation checks, and medication/allergy safety rules.
- **Unavoidable Runtime Verification Pending Separate Remote Approval:** Executing the SQL against live PostgreSQL `15+` / Supabase to test actual lock contention under concurrent RPC calls, `ON DELETE NO ACTION` multi-table cascade timing, PostgREST JWT claim propagation into `log_medical_record_audit_event()`, and trigger `AFTER DELETE` cleanup execution.
