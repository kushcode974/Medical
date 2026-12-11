import { describe, expect, it } from "vitest";
import { mapDatabaseError } from "@/lib/db/errors";

describe("mapDatabaseError", () => {
  it("maps schema missing, RLS unauthorized, duplicate, and constraint codes safely", () => {
    expect(mapDatabaseError({ code: "42P01", message: "relation does not exist" }).code).toBe(
      "schema_not_migrated"
    );
    expect(mapDatabaseError({ code: "PGRST205", message: "table not found" }).code).toBe(
      "schema_not_migrated"
    );
    expect(mapDatabaseError({ code: "42501", message: "new row violates row-level security" }).code).toBe(
      "unauthorized"
    );
    expect(mapDatabaseError({ code: "23505", message: "duplicate key" }).code).toBe(
      "duplicate_record"
    );
    expect(mapDatabaseError({ code: "23514", message: "check constraint" }).code).toBe(
      "constraint_violation"
    );
    expect(mapDatabaseError({ code: "23503", message: "foreign key" }).code).toBe(
      "constraint_violation"
    );
    expect(mapDatabaseError({ code: "PGRST116", message: "0 rows" }).code).toBe(
      "missing_record"
    );
  });

  it("maps network fetch failures to connection_error without leaking raw messages", () => {
    const err = mapDatabaseError(new Error("TypeError: fetch failed ECONNREFUSED"));
    expect(err.code).toBe("connection_error");
    expect(err.message).not.toContain("ECONNREFUSED");
  });
});
