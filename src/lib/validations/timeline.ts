import { z } from "zod";

export const TIMELINE_CATEGORIES = [
  "all",
  "encounters",
  "medications",
  "conditions",
  "allergies",
  "measurements",
  "laboratory",
  "documents",
] as const;

export type TimelineCategoryFilter = (typeof TIMELINE_CATEGORIES)[number];

export const TIMELINE_CATEGORY_OPTIONS: {
  value: TimelineCategoryFilter;
  label: string;
}[] = [
  { value: "all", label: "All Events" },
  { value: "encounters", label: "Encounters" },
  { value: "medications", label: "Medications" },
  { value: "conditions", label: "Conditions" },
  { value: "allergies", label: "Allergies" },
  { value: "measurements", label: "Measurements" },
  { value: "laboratory", label: "Laboratory Results" },
  { value: "documents", label: "Documents" },
];

export const TIMELINE_DATE_PRESETS = [
  "all",
  "last_30_days",
  "last_90_days",
  "last_6_months",
  "last_year",
  "custom",
] as const;

export type TimelineDatePreset = (typeof TIMELINE_DATE_PRESETS)[number];

export const TIMELINE_DATE_PRESET_OPTIONS: {
  value: TimelineDatePreset;
  label: string;
}[] = [
  { value: "all", label: "All Time" },
  { value: "last_30_days", label: "Last 30 Days" },
  { value: "last_90_days", label: "Last 90 Days" },
  { value: "last_6_months", label: "Last 6 Months" },
  { value: "last_year", label: "Last Year" },
  { value: "custom", label: "Custom Date Range" },
];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const optionalIsoDateSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => (!value || value.length === 0 ? undefined : value))
  .refine(
    (value) => value === undefined || ISO_DATE_REGEX.test(value),
    "Please enter a valid date in YYYY-MM-DD format."
  );

export const timelineFilterSchema = z
  .object({
    category: z.enum(TIMELINE_CATEGORIES).default("all"),
    datePreset: z.enum(TIMELINE_DATE_PRESETS).default("all"),
    startDate: optionalIsoDateSchema,
    endDate: optionalIsoDateSchema,
    query: z
      .string()
      .trim()
      .max(120, "Search query must be 120 characters or fewer.")
      .default(""),
    includeArchived: z.boolean().default(false),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(25),
  })
  .superRefine((data, ctx) => {
    if (
      data.datePreset === "custom" &&
      data.startDate &&
      data.endDate &&
      data.startDate > data.endDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date must be on or after start date.",
      });
    }
  });

export type TimelineFilterInput = z.infer<typeof timelineFilterSchema>;

function toUtcIsoDate(year: number, monthIndex: number, day: number): string {
  const dt = new Date(Date.UTC(year, monthIndex, day));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes inclusive YYYY-MM-DD calendar boundaries in UTC so SQL DATE values
 * never shift by local browser/server timezone offsets.
 */
export function computeTimelineDateRange(
  preset: TimelineDatePreset,
  customStart?: string,
  customEnd?: string,
  referenceDate: Date = new Date()
): { fromDate: string | null; toDate: string | null } {
  if (preset === "all") {
    return { fromDate: null, toDate: null };
  }

  if (preset === "custom") {
    return {
      fromDate: customStart ?? null,
      toDate: customEnd ?? null,
    };
  }

  const refYear = referenceDate.getUTCFullYear();
  const refMonth = referenceDate.getUTCMonth();
  const refDay = referenceDate.getUTCDate();
  const toDate = toUtcIsoDate(refYear, refMonth, refDay);

  if (preset === "last_30_days") {
    return {
      fromDate: toUtcIsoDate(refYear, refMonth, refDay - 30),
      toDate,
    };
  }

  if (preset === "last_90_days") {
    return {
      fromDate: toUtcIsoDate(refYear, refMonth, refDay - 90),
      toDate,
    };
  }

  if (preset === "last_6_months") {
    return {
      fromDate: toUtcIsoDate(refYear, refMonth - 6, refDay),
      toDate,
    };
  }

  // last_year
  return {
    fromDate: toUtcIsoDate(refYear - 1, refMonth, refDay),
    toDate,
  };
}
