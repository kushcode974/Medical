import { describe, expect, it } from "vitest";
import { conditionStatusBadgeVariant, formatDateValue } from "@/lib/utils/format";

describe("formatDateValue bare-date timezone safety", () => {
  it("preserves exact calendar date for bare YYYY-MM-DD SQL DATE strings across timezones", () => {
    expect(formatDateValue("2026-10-05")).toBe("Oct 5, 2026");
    expect(formatDateValue("2026-10-05", true)).toBe("Oct 5, 2026");
    expect(formatDateValue("1995-04-12")).toBe("Apr 12, 1995");
    expect(formatDateValue("1900-01-01")).toBe("Jan 1, 1900");
    expect(formatDateValue("2024-02-29")).toBe("Feb 29, 2024");
  });

  it("rejects invalid calendar dates and empty values", () => {
    expect(formatDateValue("2026-02-30")).toBeNull();
    expect(formatDateValue("2025-02-29")).toBeNull();
    expect(formatDateValue("not-a-date")).toBeNull();
    expect(formatDateValue("")).toBeNull();
    expect(formatDateValue(null)).toBeNull();
  });

  it("preserves timestamp formatting for ISO timestamptz values", () => {
    const dateOnlyTs = formatDateValue("2026-12-10T18:30:00Z", false);
    const withTimeTs = formatDateValue("2026-12-10T18:30:00Z", true);

    expect(dateOnlyTs).toBeTruthy();
    expect(withTimeTs).toBeTruthy();
    expect(withTimeTs).not.toBe(dateOnlyTs);
  });
});

describe("conditionStatusBadgeVariant", () => {
  it("maps condition statuses cleanly in server/client shared helper", () => {
    expect(conditionStatusBadgeVariant("active")).toBe("caution");
    expect(conditionStatusBadgeVariant("resolved")).toBe("verified");
    expect(conditionStatusBadgeVariant("monitoring")).toBe("info");
    expect(conditionStatusBadgeVariant("remission")).toBe("info");
    expect(conditionStatusBadgeVariant("unknown")).toBe("neutral");
  });
});
