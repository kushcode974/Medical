# MedPass — Database Architecture & Migration Guide (Stage 2)

## 1. Architectural Separation

MedPass enforces a strict three-tier boundary:

1. **Authentication Identity (`auth.users`)** — Managed exclusively by Supabase Auth (credentials, email confirmation, sessions, password recovery). Application tables never store passwords or duplicate auth credentials.
2. **Patient Identity (`public.patient_profiles`)** — Application-level patient record linked 1:1 to `auth.users(id)` via a `UNIQUE` foreign key (`user_id`).
3. **Patient-Owned Medical Records** — Child tables (`emergency_contacts`, `family_medical_history`, `medical_conditions`, and future Stage 5/6 medical tables) link to `public.patient_profiles(id)` via `patient_id` with `ON DELETE CASCADE`.

```mermaid
erDiagram
  AUTH_USERS ||--|| PATIENT_PROFILES : "1:1 user_id (ON DELETE CASCADE)"
  PATIENT_PROFILES ||--o{ EMERGENCY_CONTACTS : "1:N patient_id"
  PATIENT_PROFILES ||--o{ FAMILY_MEDICAL_HISTORY : "1:N patient_id"
  PATIENT_PROFILES ||--o{ MEDICAL_CONDITIONS : "1:N patient_id"
```

---

## 2. Stage 2 Tables Implemented

### `public.patient_profiles`
- **Primary Key:** `id uuid DEFAULT gen_random_uuid()`
- **Owner Foreign Key:** `user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE`
- **Columns:** `full_legal_name`, `preferred_name`, `date_of_birth`, `biological_sex`, `blood_group`, `height_cm`, `weight_kg`, `measurements_recorded_at`, `profile_photo_path`, `onboarding_status` (`not_started | in_progress | completed`), `onboarding_completed`, `onboarding_completed_at`, `created_at`, `updated_at`.
- **Automatic Provisioning:** Database trigger `on_auth_user_created_create_patient_profile` inserts `(user_id)` with `ON CONFLICT (user_id) DO NOTHING`. Server helper `ensurePatientProfile` also provisions idempotently for pre-existing accounts.

### `public.emergency_contacts`
- **Primary Key:** `id uuid DEFAULT gen_random_uuid()`
- **Parent Foreign Key:** `patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE`
- **Columns:** `contact_name`, `relationship`, `phone_number`, `is_secondary`, `created_at`, `updated_at`.

### `public.family_medical_history`
- **Primary Key:** `id uuid DEFAULT gen_random_uuid()`
- **Parent Foreign Key:** `patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE`
- **Columns:** `family_relationship`, `medical_condition`, `status` (`reported | unknown | undisclosed`), `notes`, `created_at`, `updated_at`.

### `public.medical_conditions`
- **Primary Key:** `id uuid DEFAULT gen_random_uuid()`
- **Parent Foreign Key:** `patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE`
- **Columns:** `condition_name`, `description`, `diagnosis_date`, `status` (`active | resolved | remission | monitoring | unknown`), `source` (`patient_reported | clinician_reported | imported_document | laboratory_report | hospital_record | external_system | system_generated | unknown`), `verification_status` (`unverified | pending_review | verified | rejected | requires_reconfirmation`), `verified_by`, `verified_at`, `verification_notes`, `created_at`, `updated_at`.

### `public.medical_documents` & Storage (`medical-documents`, Stage 6 + Stage 8)
- **Primary Key:** `id uuid DEFAULT gen_random_uuid()`
- **Parent Foreign Key:** `patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE`, optional `related_condition_id uuid REFERENCES public.medical_conditions(id) ON DELETE SET NULL`
- **Columns:** `title`, `category` (9 controlled categories), `original_filename`, `storage_path` (server-generated `<auth_uid>/<random_uuid>.<ext>`), `mime_type`, `file_size`, `document_date`, `issuing_organization`, `issuing_authority`, `description`, `source`, `verification_status`, `verified_by`, `verified_at`, `verification_notes`, `created_at`, `updated_at`.
- **Storage Bucket:** Private bucket `medical-documents` (`public = false`, 10 MB limit, PDF/JPEG/PNG/WEBP), RLS policies enforcing `(storage.foldername(name))[1] = (SELECT auth.uid())::text`.
- **Column-Level Update Grants:** `authenticated` UPDATE is restricted strictly to `title`, `category`, `document_date`, `issuing_organization`, `issuing_authority`, `description`, `related_condition_id`, and `source` (excluding `patient_id`, `storage_path`, file metadata, and verification metadata).

### `public.medical_record_audit_logs` (Stage 8)
- **Primary Key:** `id uuid DEFAULT gen_random_uuid()`
- **Parent Foreign Key:** `patient_id uuid NOT NULL REFERENCES public.patient_profiles(id) ON DELETE CASCADE`
- **Columns:** `entity_type` (extensible across current and future clinical modules), `entity_id`, `event_type` (`created | updated | status_changed | source_changed | verification_changed | deleted | archived`), `actor_user_id`, `actor_role`, `previous_source`, `new_source`, `previous_verification_status`, `new_verification_status`, `previous_values` (`jsonb`), `new_values` (`jsonb`), `change_summary`, `occurred_at`.
- **Append-Only Enforcement:** `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT SELECT TO authenticated;` with `SELECT`-only patient ownership RLS; populated exclusively by `SECURITY DEFINER` triggers (`log_medical_record_audit_event()`).

### Provenance Integrity Guards (Stage 8)
- `patient_profiles` (measurements), `family_medical_history`, `medical_conditions`, and `medical_documents` share `enforce_patient_provenance_integrity()`, which prevents `'authenticated'` patient sessions from assigning `'clinician_reported'` / `'system_generated'` sources or setting `'verified'` / `'rejected'` / `'requires_reconfirmation'` / verifier metadata, and automatically resets verification to `'unverified'` upon patient edits.

---

## 3. Planned Future Entities (Not Created in Stage 2)

The following Stage 5, Stage 6, and future tables will all follow the exact same `patient_id -> public.patient_profiles(id) ON DELETE CASCADE` ownership and RLS pattern:

- `allergies` (allergen, reaction, severity, source, verification_status)
- `medications` & `medication_history` (active regimen vs. historical/discontinued courses)
- `medical_encounters` & `medical_events` (clinician visits, hospitalizations, timeline anchors)
- `clinical_documents` (private Supabase Storage bucket object path, MIME type, size, optional link to encounter/lab)
- `vital_records` & `laboratory_results` (timestamped measurements with units and reference metadata)
- `surgeries`, `vaccinations`, `appointments`
- `audit_logs` (immutable server-written access/change audit trail for future compliance & emergency access)

---

## 4. Row Level Security & Data Isolation

- `REVOKE ALL ... FROM anon;` on all four tables.
- `GRANT SELECT, INSERT, UPDATE ... TO authenticated;` on `patient_profiles` (self-service `DELETE` is intentionally revoked so profile deletion occurs only via `auth.users` `ON DELETE CASCADE`).
- `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated;` on child tables (`emergency_contacts`, `family_medical_history`, `medical_conditions`).
- `ENABLE ROW LEVEL SECURITY` on every table:
  - `patient_profiles`: `SELECT`, `INSERT`, `UPDATE` require `(SELECT auth.uid()) = user_id` (with `WITH CHECK` on `UPDATE`).
  - Child tables: `SELECT`, `INSERT`, `UPDATE`, `DELETE` require an `EXISTS` match verifying `patient_profiles.id = <child>.patient_id AND patient_profiles.user_id = (SELECT auth.uid())`.
- **Function Hardening:** All trigger functions use `SET search_path = ''`, and `REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;`.
- **Future Migration Privilege Standard:** Every future patient-data table migration must explicitly revoke unnecessary default privileges from `PUBLIC`, `anon`, and `authenticated` (e.g., `REVOKE ALL ON TABLE public.<table_name> FROM PUBLIC, anon, authenticated;`) before granting only the intended application permissions (`SELECT`, `INSERT`, `UPDATE`, and `DELETE` where applicable).
- **Immutable Ownership Triggers:**
  - `prevent_patient_profile_ownership_change` blocks any `UPDATE` attempting to change `patient_profiles.user_id`.
  - `prevent_child_record_reassignment` blocks any `UPDATE` attempting to reassign `patient_id` to another patient.

---

## 5. Migration Workflow & Safe Development Reset

All schema changes live in sequential SQL files under `supabase/migrations/`:
1. `202612100001_foundation_helpers_and_patient_profiles.sql`
2. `202612100002_emergency_contacts_family_history_and_conditions.sql`
3. `202612100003_revoke_unnecessary_patient_table_privileges.sql`
4. `202612100004_medical_documents_and_storage.sql`
5. `202612100005_patient_data_provenance_foundation.sql`
6. `202612110006_medical_conditions_and_allergy_registry.sql` (Medical Conditions Registry extensions, `patient_profiles` explicit allergy declaration + timestamp trigger, least-privilege `patient_allergies` registry, `medical_documents.related_allergy_id` FK & ownership RLS, strengthened `patient_reported`/`unknown`-only patient source guard, expanded Stage 8 audit snapshots)
7. `202612110007_medication_lifecycle_management.sql` (`patient_medications` longitudinal medication lifecycle table with 24-column least-privilege UPDATE grants, condition & document links, controlled lifecycle transition trigger `validate_medication_lifecycle_transition()`, `medical_documents.related_medication_id` FK & ownership RLS, and Stage 8 provenance/audit trigger integration)

### Applying Migrations (Hosted Supabase)
1. Install Supabase CLI (`npm install -g supabase` or official binary) and link your project:
   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```
   *(Alternatively, run the SQL files in numerical order inside the Supabase Dashboard SQL Editor for a dev project, keeping `supabase/migrations/` as the source of truth.)*

### Local Development Database (Docker + Supabase CLI)
```bash
supabase start
supabase db reset
```
- `supabase db reset` drops and recreates the local database from `supabase/migrations/` and runs `supabase/seed.sql` (which contains no real patient data). Never run reset commands against staging or production.

---

## 6. Two-Account RLS Isolation Testing Checklist

Once connected to a Supabase project (hosted dev or local `supabase start`):
1. Create **Test Patient A** (`patient-a@example.test`) and **Test Patient B** (`patient-b@example.test`) via `/register` and confirm both emails.
2. Sign in as Patient A and open `/portal` → confirm one `patient_profiles` row is created/loaded and persists after browser refresh.
3. Verify duplicate profile prevention by attempting a second insert for Patient A's `user_id` → PostgreSQL rejects with `23505` (`patient_profiles_user_id_key`).
4. While authenticated as Patient A, attempt `SELECT`, `INSERT` (using Patient B's `patient_id`), `UPDATE`, and `DELETE` against Patient B's `patient_profiles`, `emergency_contacts`, `family_medical_history`, or `medical_conditions` rows → verify `0` rows returned/affected or `42501` RLS rejection.
5. Attempt constraint violations (e.g., `height_cm = -10`, invalid `blood_group = 'Z+'`, `date_of_birth = '1800-01-01'`) → verify `23514` check constraint rejection.

---

## 7. Security, Backup & Governance Notes

- **Environment Separation:** Use separate Supabase projects for Development and Production; never reuse production credentials locally.
- **Backups:** Enable Supabase automated daily backups and Point-in-Time Recovery (PITR) on production before storing real patient data.
- **Compliance Boundary:** Implementing RLS, least privilege, and migrations provides strong technical isolation, but does **not** by itself establish HIPAA/GDPR legal compliance or clinical certification. A signed BAA and formal compliance audit are required before clinical production use.
