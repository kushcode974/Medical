import { describe, expect, it } from "vitest";
import {
  computeTimelineDateRange,
  timelineFilterSchema,
} from "@/lib/validations/timeline";

describe("timelineFilterSchema & computeTimelineDateRange", () => {
  it("applies defaults and accepts valid categories, presets, and custom date ranges", () => {
    const defaults = timelineFilterSchema.safeParse({});
    expect(defaults.success).toBe(true);
    if (defaults.success) {
      expect(defaults.data.category).toBe("all");
      expect(defaults.data.datePreset).toBe("all");
      expect(defaults.data.includeArchived).toBe(false);
      expect(defaults.data.page).toBe(1);
      expect(defaults.data.pageSize).toBe(25);
    }

    const custom = timelineFilterSchema.safeParse({
      category: "encounters",
      datePreset: "custom",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      query: " cardiology ",
      includeArchived: true,
      page: 2,
      pageSize: 20,
    });
    expect(custom.success).toBe(true);
    if (custom.success) {
      expect(custom.data.query).toBe("cardiology");
      expect(custom.data.includeArchived).toBe(true);
    }
  });

  it("rejects inverted custom date ranges and invalid calendar formats", () => {
    const inverted = timelineFilterSchema.safeParse({
      datePreset: "custom",
      startDate: "2026-12-10",
      endDate: "2026-11-01",
    });
    expect(inverted.success).toBe(false);

    const badFormat = timelineFilterSchema.safeParse({
      datePreset: "custom",
      startDate: "10/12/2026",
    });
    expect(badFormat.success).toBe(false);
  });

  it("computes UTC calendar boundaries accurately for presets without timezone drift", () => {
    const ref = new Date("2026-12-11T16:00:00Z");

    expect(computeTimelineDateRange("all", undefined, undefined, ref)).toEqual({
      fromDate: null,
      toDate: null,
    });

    expect(
      computeTimelineDateRange("last_30_days", undefined, undefined, ref)
    ).toEqual({
      fromDate: "2026-11-11",
      toDate: "2026-12-11",
    });

    expect(
      computeTimelineDateRange("last_90_days", undefined, undefined, ref)
    ).toEqual({
      fromDate: "2026-09-12",
      toDate: "2026-12-11",
    });

    expect(
      computeTimelineDateRange("last_6_months", undefined, undefined, ref)
    ).toEqual({
      fromDate: "2026-06-11",
      toDate: "2026-12-11",
    });

    expect(
      computeTimelineDateRange("last_year", undefined, undefined, ref)
    ).toEqual({
      fromDate: "2025-12-11",
      toDate: "2026-12-11",
    });

    expect(
      computeTimelineDateRange("custom", "2026-03-01", "2026-04-15", ref)
    ).toEqual({
      fromDate: "2026-03-01",
      toDate: "2026-04-15",
    });
  });
});
