export type DbErrorCode =
  | "not_configured"
  | "connection_error"
  | "schema_not_migrated"
  | "missing_record"
  | "unauthorized"
  | "duplicate_record"
  | "constraint_violation"
  | "unknown_error";

export interface DbError {
  code: DbErrorCode;
  message: string;
}

export type DbResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DbError };

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

/**
 * Translates PostgreSQL/PostgREST errors into safe, actionable application errors
 * without exposing raw SQL, table schemas, or sensitive data.
 */
export function mapDatabaseError(err: unknown): DbError {
  if (!err || typeof err !== "object") {
    return {
      code: "unknown_error",
      message: "An unexpected database error occurred.",
    };
  }

  const pgErr = err as PostgrestLikeError;
  const code = pgErr.code ?? "";
  const message = (pgErr.message ?? "").toLowerCase();

  if (
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("econnrefused") ||
    message.includes("enotfound") ||
    message.includes("timeout")
  ) {
    return {
      code: "connection_error",
      message:
        "Unable to connect to the database service right now. Please try again shortly.",
    };
  }

  if (code === "42P01" || code === "PGRST205") {
    return {
      code: "schema_not_migrated",
      message:
        "Required database tables have not been initialized yet. Apply the pending SQL migration in Supabase to continue.",
    };
  }

  if (code === "42501" || message.includes("row-level security")) {
    return {
      code: "unauthorized",
      message: "You do not have permission to access or modify this record.",
    };
  }

  if (code === "23505") {
    return {
      code: "duplicate_record",
      message: "A record with this unique identifier already exists.",
    };
  }

  if (code === "23502" || code === "23503" || code === "23514" || code === "22P02") {
    return {
      code: "constraint_violation",
      message:
        "The submitted information does not meet database integrity requirements.",
    };
  }

  if (code === "PGRST116") {
    return {
      code: "missing_record",
      message: "The requested record was not found.",
    };
  }

  return {
    code: "unknown_error",
    message: "Unable to complete the database operation right now.",
  };
}
