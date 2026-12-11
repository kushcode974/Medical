import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbError } from "@/lib/db/errors";
import {
  formatAuditActorRole,
  formatAuditEntityType,
  formatAuditEventType,
  formatRecordSource,
  formatVerificationStatus,
} from "@/lib/utils/format";
import { normalizeVerificationStatus } from "@/lib/provenance/provenance";
import { getPatientProfileByUserId } from "@/services/patient-profile.service";
import type {
  AuditActorRole,
  AuditEntityType,
  AuditEventType,
  Database,
  MedicalRecordAuditLogRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface PatientAuditHistoryItem {
  entityType: AuditEntityType;
  entityLabel: string;
  eventType: AuditEventType;
  eventLabel: string;
  actorRole: AuditActorRole;
  actorRoleLabel: string;
  previousSourceLabel: string | null;
  newSourceLabel: string | null;
  previousVerificationLabel: string | null;
  newVerificationLabel: string | null;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  changeSummary: string;
  occurredAt: string;
}

export interface AuditServiceError {
  code: "authentication_failure" | "patient_profile_not_found" | "database_error";
  message: string;
  causeCode?: DbError["code"];
}

export type AuditServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AuditServiceError };

const SAFE_AUDIT_SELECT_COLUMNS =
  "entity_type, event_type, actor_role, previous_source, new_source, previous_verification_status, new_verification_status, previous_values, new_values, change_summary, occurred_at";

type SelectedAuditRow = Pick<
  MedicalRecordAuditLogRow,
  | "entity_type"
  | "event_type"
  | "actor_role"
  | "previous_source"
  | "new_source"
  | "previous_verification_status"
  | "new_verification_status"
  | "previous_values"
  | "new_values"
  | "change_summary"
  | "occurred_at"
>;

/**
 * Strips internal database identifiers (id, patient_id, entity_id, actor_user_id)
 * before returning audit trail items to patient-facing UI components.
 */
export function toSafeAuditHistoryItem(
  row: SelectedAuditRow
): PatientAuditHistoryItem {
  return {
    entityType: row.entity_type,
    entityLabel: formatAuditEntityType(row.entity_type),
    eventType: row.event_type,
    eventLabel: formatAuditEventType(row.event_type),
    actorRole: row.actor_role,
    actorRoleLabel: formatAuditActorRole(row.actor_role),
    previousSourceLabel: row.previous_source
      ? formatRecordSource(row.previous_source)
      : null,
    newSourceLabel: row.new_source ? formatRecordSource(row.new_source) : null,
    previousVerificationLabel: row.previous_verification_status
      ? formatVerificationStatus(
          normalizeVerificationStatus(row.previous_verification_status)
        )
      : null,
    newVerificationLabel: row.new_verification_status
      ? formatVerificationStatus(
          normalizeVerificationStatus(row.new_verification_status)
        )
      : null,
    previousValues: row.previous_values ?? null,
    newValues: row.new_values ?? null,
    changeSummary: row.change_summary,
    occurredAt: row.occurred_at,
  };
}

/**
 * Retrieves append-only patient-owned record change & provenance audit events
 * strictly scoped to the verified authenticated patient profile.
 */
export async function listPatientAuditHistory(
  supabase: TypedSupabaseClient,
  options?: {
    entityType?: AuditEntityType;
    entityId?: string;
    limit?: number;
    expectedUserId?: string;
  }
): Promise<AuditServiceResult<PatientAuditHistoryItem[]>> {
  const limit = Math.min(50, Math.max(1, options?.limit ?? 20));

  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !user.email_confirmed_at) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "You must be signed in with a verified account to view record history.",
        },
      };
    }

    if (options?.expectedUserId && user.id !== options.expectedUserId) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "Authenticated session does not match the active patient account.",
        },
      };
    }

    const profileResult = await getPatientProfileByUserId(supabase, user.id);
    if (!profileResult.ok) {
      if (profileResult.error.code === "missing_record") {
        return {
          ok: false,
          error: {
            code: "patient_profile_not_found",
            message: "Patient profile has not been initialized yet.",
            causeCode: profileResult.error.code,
          },
        };
      }
      return {
        ok: false,
        error: {
          code: "database_error",
          message: profileResult.error.message,
          causeCode: profileResult.error.code,
        },
      };
    }

    let query = supabase
      .from("medical_record_audit_logs")
      .select(SAFE_AUDIT_SELECT_COLUMNS)
      .eq("patient_id", profileResult.data.id)
      .order("occurred_at", { ascending: false })
      .limit(limit);

    if (options?.entityType) {
      query = query.eq("entity_type", options.entityType);
    }

    if (options?.entityId) {
      query = query.eq("entity_id", options.entityId);
    }

    const { data, error } = await query;

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "database_error",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    const items = (data ?? []).map((row) =>
      toSafeAuditHistoryItem(row as SelectedAuditRow)
    );

    return { ok: true, data: items };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "database_error",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}
