import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import type {
  Database,
  PatientProfileRow,
  PatientProfileUpdate,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

/**
 * Retrieves the patient profile strictly owned by the verified auth user ID.
 */
export async function getPatientProfileByUserId(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<PatientProfileRow>> {
  try {
    const { data, error } = await supabase
      .from("patient_profiles")
      .select("*")
      .eq("user_id", verifiedUserId)
      .maybeSingle();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    if (!data) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Patient profile has not been provisioned yet.",
        },
      };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

/**
 * Idempotently retrieves or provisions the 1:1 patient_profiles record for a verified user.
 * Never accepts user_id from untrusted client inputs; ownership comes from verified auth.
 */
export async function ensurePatientProfile(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<PatientProfileRow>> {
  const existing = await getPatientProfileByUserId(supabase, verifiedUserId);
  if (existing.ok || existing.error.code !== "missing_record") {
    return existing;
  }

  try {
    const { error: upsertError } = await supabase
      .from("patient_profiles")
      .upsert(
        { user_id: verifiedUserId },
        { onConflict: "user_id", ignoreDuplicates: true }
      );

    if (upsertError) {
      return { ok: false, error: mapDatabaseError(upsertError) };
    }

    return getPatientProfileByUserId(supabase, verifiedUserId);
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

/**
 * Updates mutable fields on the verified user's own patient profile.
 * Ownership keys (id, user_id) are stripped and blocked at both app and DB levels.
 */
export async function updatePatientProfile(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  patch: PatientProfileUpdate
): Promise<DbResult<PatientProfileRow>> {
  try {
    const safePatch: PatientProfileUpdate = { ...patch };
    delete (safePatch as Record<string, unknown>).id;
    delete (safePatch as Record<string, unknown>).user_id;
    delete (safePatch as Record<string, unknown>).created_at;

    const { data, error } = await supabase
      .from("patient_profiles")
      .update(safePatch)
      .eq("user_id", verifiedUserId)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
