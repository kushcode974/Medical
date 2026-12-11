"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Archive,
  ArrowRight,
  Calendar,
  ClipboardList,
  Clock,
  FileText,
  Filter,
  FlaskConical,
  Info,
  Pill,
  Search,
  ShieldAlert,
  Stethoscope,
  X,
} from "lucide-react";
import { queryTimelineAction } from "@/app/(portal)/portal/timeline/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  ProvenanceBadges,
  Select,
  Spinner,
} from "@/components/ui";
import { formatDateValue } from "@/lib/utils/format";
import {
  TIMELINE_CATEGORY_OPTIONS,
  TIMELINE_DATE_PRESET_OPTIONS,
  type TimelineCategoryFilter,
  type TimelineDatePreset,
  type TimelineFilterInput,
} from "@/lib/validations/timeline";
import type {
  TimelineEventCategory,
  TimelineRegistryData,
  UnifiedTimelineEvent,
} from "@/services/timeline.service";

interface UnifiedTimelineManagerProps {
  initialData: TimelineRegistryData;
}

const CATEGORY_META: Record<
  TimelineEventCategory,
  { label: string; icon: typeof Stethoscope }
> = {
  encounters: { label: "Encounter", icon: Stethoscope },
  medications: { label: "Medication", icon: Pill },
  conditions: { label: "Condition", icon: ClipboardList },
  allergies: { label: "Allergy", icon: ShieldAlert },
  measurements: { label: "Measurement", icon: Activity },
  laboratory: { label: "Lab Results", icon: FlaskConical },
  documents: { label: "Document", icon: FileText },
};

function groupTimelineEventsByDate(events: UnifiedTimelineEvent[]): {
  dateKey: string;
  heading: string;
  items: UnifiedTimelineEvent[];
}[] {
  const groups: {
    dateKey: string;
    heading: string;
    items: UnifiedTimelineEvent[];
  }[] = [];
  const indexByKey = new Map<string, number>();

  for (const evt of events) {
    const key = evt.occurredDate ?? "__undated__";
    const existingGroup =
      indexByKey.get(key) !== undefined ? groups[indexByKey.get(key)!] : undefined;
    if (existingGroup) {
      existingGroup.items.push(evt);
    } else {
      const heading = evt.occurredDate
        ? formatDateValue(evt.occurredDate) ?? evt.occurredDate
        : "Date Not Specified";
      indexByKey.set(key, groups.length);
      groups.push({ dateKey: key, heading, items: [evt] });
    }
  }

  return groups;
}

export function UnifiedTimelineManager({
  initialData,
}: UnifiedTimelineManagerProps) {
  const requestIdRef = useRef(0);
  const searchTimerRef = useRef<number | null>(null);

  const [data, setData] = useState<TimelineRegistryData>(initialData);
  const [category, setCategory] = useState<TimelineCategoryFilter>(
    initialData.appliedFilter.category
  );
  const [datePreset, setDatePreset] = useState<TimelineDatePreset>(
    initialData.appliedFilter.datePreset
  );
  const [startDate, setStartDate] = useState<string>(
    initialData.appliedFilter.startDate ?? ""
  );
  const [endDate, setEndDate] = useState<string>(
    initialData.appliedFilter.endDate ?? ""
  );
  const [searchInput, setSearchInput] = useState<string>(
    initialData.appliedFilter.query
  );
  const [debouncedQuery, setDebouncedQuery] = useState<string>(
    initialData.appliedFilter.query
  );
  const [includeArchived, setIncludeArchived] = useState<boolean>(
    initialData.appliedFilter.includeArchived
  );

  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const customRangeInvalid =
    datePreset === "custom" &&
    Boolean(startDate) &&
    Boolean(endDate) &&
    startDate > endDate;

  async function runFilterQuery(
    nextFilter: Partial<TimelineFilterInput>,
    mode: "replace" | "load_more"
  ) {
    if (
      nextFilter.datePreset === "custom" &&
      nextFilter.startDate &&
      nextFilter.endDate &&
      nextFilter.startDate > nextFilter.endDate
    ) {
      setErrorMessage("End date must be on or after the start date.");
      return;
    }

    const requestId = ++requestIdRef.current;
    if (mode === "load_more") {
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
    }
    setErrorMessage(null);

    try {
      const result = await queryTimelineAction({
        ...nextFilter,
        pageSize: initialData.pageSize,
      });

      if (requestId !== requestIdRef.current) {
        return;
      }

      if (!result.ok) {
        setErrorMessage(result.error.message);
        return;
      }

      setData(result.data);
    } catch {
      if (requestId === requestIdRef.current) {
        setErrorMessage("Unable to update medical timeline right now.");
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    }
  }

  function applyAndFetchFilters(overrides: {
    category?: TimelineCategoryFilter;
    datePreset?: TimelineDatePreset;
    startDate?: string;
    endDate?: string;
    query?: string;
    includeArchived?: boolean;
  }) {
    const nextCategory = overrides.category ?? category;
    const nextPreset = overrides.datePreset ?? datePreset;
    const nextStart = overrides.startDate ?? startDate;
    const nextEnd = overrides.endDate ?? endDate;
    const nextQuery = overrides.query ?? debouncedQuery;
    const nextIncludeArchived = overrides.includeArchived ?? includeArchived;

    if (
      nextPreset === "custom" &&
      nextStart &&
      nextEnd &&
      nextStart > nextEnd
    ) {
      return;
    }

    void runFilterQuery(
      {
        category: nextCategory,
        datePreset: nextPreset,
        startDate: nextPreset === "custom" ? nextStart : undefined,
        endDate: nextPreset === "custom" ? nextEnd : undefined,
        query: nextQuery,
        includeArchived: nextIncludeArchived,
        page: 1,
      },
      "replace"
    );
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      const trimmed = value.trim();
      setDebouncedQuery(trimmed);
      applyAndFetchFilters({ query: trimmed });
    }, 220);
  }

  const groupedEvents = useMemo(
    () => groupTimelineEventsByDate(data.events),
    [data.events]
  );

  function resetAllFilters() {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    setCategory("all");
    setDatePreset("all");
    setStartDate("");
    setEndDate("");
    setSearchInput("");
    setDebouncedQuery("");
    setIncludeArchived(false);
    setErrorMessage(null);
    void runFilterQuery(
      {
        category: "all",
        datePreset: "all",
        startDate: undefined,
        endDate: undefined,
        query: "",
        includeArchived: false,
        page: 1,
      },
      "replace"
    );
  }

  const hasActiveFilters =
    category !== "all" ||
    datePreset !== "all" ||
    debouncedQuery.length > 0 ||
    includeArchived;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PortalPageHeader
        icon={<Clock className="h-6 w-6" />}
        badges={
          <Badge variant="info" icon={<Clock className="h-3.5 w-3.5" />}>
            Longitudinal Health Record
          </Badge>
        }
        title="Unified Medical Timeline"
        description="One chronological view across your encounters, medications, conditions, allergies, profile measurements, and medical documents—each linked directly back to its original MedPass record."
        actions={
          <Link
            href="/portal/health-passport"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3.5 py-2 text-[13px] font-medium text-primary hover:bg-light-blue hover:border-blue-accent hover:text-brand transition-colors shadow-[0_1px_2px_rgba(0,31,42,0.05)]"
          >
            <span>Open Health Passport</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      />

      {/* Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Matching Timeline Events
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.totalMatchingCount}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              Showing {data.events.length} chronological{" "}
              {data.events.length === 1 ? "entry" : "entries"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Visits & Clinical Events
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.categoryCounts.encounters + data.categoryCounts.conditions}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              {data.categoryCounts.encounters} encounters •{" "}
              {data.categoryCounts.conditions} condition events
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Medications & Allergies
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.categoryCounts.medications + data.categoryCounts.allergies}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              {data.categoryCounts.medications} medication •{" "}
              {data.categoryCounts.allergies} allergy events
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Documents & Measurements
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.categoryCounts.documents + data.categoryCounts.measurements}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              {data.categoryCounts.documents} document •{" "}
              {data.categoryCounts.measurements} measurement{" "}
              {data.categoryCounts.measurements === 1 ? "entry" : "entries"}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Module Coverage & Read-Only Provenance Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-blue-accent bg-light-blue px-4 py-3 text-[13px] text-primary">
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-brand"
          aria-hidden="true"
        />
        <p>
          Timeline entries are read-only reflections of your original MedPass
          records. To edit a diagnosis, medication, encounter, or file, open its
          original module from any event below. Profile body measurements are
          integrated; longitudinal vitals and structured laboratory analyte
          records will populate automatically when their modules are added.
        </p>
      </div>

      {/* Category Pills, Search & Date Filters */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-brand" aria-hidden="true" />
              <CardTitle className="text-[16px]">
                Filter & Search Timeline
              </CardTitle>
            </div>

            {isLoading ? (
              <span className="inline-flex items-center gap-1.5 text-[13px] text-brand">
                <Spinner size="sm" label="Updating medical timeline" />
                <span>Updating timeline...</span>
              </span>
            ) : null}
          </div>
          <CardDescription>
            Combine module category filters, date ranges, and keyword search.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Category Filter Chips */}
          <div
            role="tablist"
            aria-label="Timeline event category filter"
            className="flex flex-wrap gap-2"
          >
            {TIMELINE_CATEGORY_OPTIONS.map((opt) => {
              const count = data.categoryCounts[opt.value];
              const isSelected = category === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setCategory(opt.value);
                    applyAndFetchFilters({ category: opt.value });
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? "border-brand bg-brand text-white"
                      : "border-border bg-surface text-secondary hover:border-brand/50 hover:text-primary"
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-subtle text-muted"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search & Date Preset Controls */}
          <div className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search title, condition, medication, allergy, document, facility..."
                aria-label="Search medical timeline"
                className="pl-9 pr-9"
              />
              {searchInput ? (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => {
                    if (searchTimerRef.current !== null) {
                      window.clearTimeout(searchTimerRef.current);
                    }
                    setSearchInput("");
                    setDebouncedQuery("");
                    applyAndFetchFilters({ query: "" });
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:bg-subtle hover:text-primary cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="md:col-span-3">
              <label htmlFor="timeline-date-preset" className="sr-only">
                Date range filter
              </label>
              <Select
                id="timeline-date-preset"
                value={datePreset}
                onChange={(e) => {
                  const nextPreset = e.target.value as TimelineDatePreset;
                  setDatePreset(nextPreset);
                  applyAndFetchFilters({ datePreset: nextPreset });
                }}
              >
                {TIMELINE_DATE_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-3 flex items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-secondary">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
                  checked={includeArchived}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeArchived(checked);
                    applyAndFetchFilters({ includeArchived: checked });
                  }}
                />
                <span>
                  Include archived / error ({data.archivedOrErrorCount})
                </span>
              </label>
            </div>
          </div>

          {datePreset === "custom" ? (
            <div className="grid gap-3 rounded-lg border border-border-subtle bg-subtle/45 p-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="timeline-start-date"
                  className="block text-[12px] font-medium text-secondary mb-1"
                >
                  From Date
                </label>
                <Input
                  id="timeline-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    applyAndFetchFilters({ startDate: nextStart });
                  }}
                />
              </div>
              <div>
                <label
                  htmlFor="timeline-end-date"
                  className="block text-[12px] font-medium text-secondary mb-1"
                >
                  To Date
                </label>
                <Input
                  id="timeline-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    setEndDate(nextEnd);
                    applyAndFetchFilters({ endDate: nextEnd });
                  }}
                />
              </div>
            </div>
          ) : null}

          {customRangeInvalid ? (
            <Alert variant="error" title="Invalid custom date range">
              End date must be on or after start date.
            </Alert>
          ) : null}

          {errorMessage ? (
            <Alert variant="error" title="Timeline update failed">
              {errorMessage}
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {/* Date-Grouped Chronological Event Feed */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Chronological Events</CardTitle>
            <CardDescription>
              Newest events first. Undated records remain separated without
              invented clinical dates.
            </CardDescription>
          </div>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
            >
              Reset All Filters
            </Button>
          ) : null}
        </CardHeader>

        <CardContent>
          {groupedEvents.length > 0 ? (
            <div className="space-y-6">
              {groupedEvents.map((group) => (
                <section
                  key={group.dateKey}
                  aria-label={`Events on ${group.heading}`}
                  className="space-y-3"
                >
                  <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
                    <Calendar
                      className="h-4 w-4 text-brand"
                      aria-hidden="true"
                    />
                    <h2 className="text-[14px] font-semibold text-primary">
                      {group.heading}
                    </h2>
                    <Badge variant="neutral">
                      {group.items.length}{" "}
                      {group.items.length === 1 ? "event" : "events"}
                    </Badge>
                  </div>

                  <ul className="space-y-3">
                    {group.items.map((evt) => {
                      const catMeta = CATEGORY_META[evt.category];
                      const CatIcon = catMeta.icon;
                      return (
                        <li
                          key={evt.id}
                          className={`rounded-xl border p-4 transition-colors ${
                            evt.isArchived || evt.isEnteredInError
                              ? "border-border-subtle bg-subtle/60 opacity-85"
                              : "border-border-subtle bg-surface hover:border-border"
                          }`}
                        >
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
                                <CatIcon
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              </div>

                              <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="info">{catMeta.label}</Badge>
                                  <Badge variant="neutral">
                                    {evt.eventTypeLabel}
                                  </Badge>
                                  {evt.statusBadge ? (
                                    <Badge variant={evt.statusBadge.variant}>
                                      {evt.statusBadge.label}
                                    </Badge>
                                  ) : null}
                                  {evt.secondaryBadge ? (
                                    <Badge variant={evt.secondaryBadge.variant}>
                                      {evt.secondaryBadge.label}
                                    </Badge>
                                  ) : null}
                                  {evt.isArchived ? (
                                    <Badge
                                      variant="neutral"
                                      icon={
                                        <Archive
                                          className="h-3 w-3"
                                          aria-hidden="true"
                                        />
                                      }
                                    >
                                      Archived
                                    </Badge>
                                  ) : null}
                                  {evt.isEnteredInError ? (
                                    <Badge variant="error">
                                      Entered in Error
                                    </Badge>
                                  ) : null}
                                </div>

                                <h3 className="text-[15px] font-semibold text-primary break-words">
                                  {evt.title}
                                </h3>

                                {evt.summary ? (
                                  <p className="text-[13px] text-secondary break-words">
                                    {evt.summary}
                                  </p>
                                ) : null}

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-muted">
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <Clock
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    {evt.occurredAt
                                      ? formatDateValue(evt.occurredAt, true)
                                      : "Date not recorded"}{" "}
                                    ({evt.dateKindLabel})
                                  </span>
                                  {evt.sequenceNumber !== null ? (
                                    <span className="tabular-nums">
                                      Seq #{evt.sequenceNumber}
                                    </span>
                                  ) : null}
                                </div>

                                <ProvenanceBadges
                                  source={evt.recordSource}
                                  verificationStatus={evt.verificationStatus}
                                />
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 sm:pl-2">
                              <Link
                                href={evt.navigationHref}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-subtle/60 px-3 py-1.5 text-[13px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                              >
                                <span>{evt.navigationLabel}</span>
                                <ArrowRight
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </Link>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}

              {data.hasMore ? (
                <div className="flex flex-col items-center gap-2 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    loading={isLoadingMore}
                    loadingText="Loading older events..."
                    onClick={() =>
                      void runFilterQuery(
                        {
                          category,
                          datePreset,
                          startDate:
                            datePreset === "custom" ? startDate : undefined,
                          endDate:
                            datePreset === "custom" ? endDate : undefined,
                          query: debouncedQuery,
                          includeArchived,
                          page: data.page + 1,
                        },
                        "load_more"
                      )
                    }
                  >
                    Load Older Events ({data.totalMatchingCount - data.events.length}{" "}
                    remaining)
                  </Button>
                </div>
              ) : null}
            </div>
          ) : category === "laboratory" && !data.moduleCoverage.structuredLaboratory ? (
            <EmptyState
              icon={<FlaskConical className="h-6 w-6" aria-hidden="true" />}
              title="Structured laboratory records not yet available"
              description={
                data.moduleCoverage.labCategoryDocumentsCount > 0
                  ? `Dedicated laboratory analyte records will arrive in a future update. You currently have ${data.moduleCoverage.labCategoryDocumentsCount} uploaded lab or blood-test document(s) in Medical Documents.`
                  : "Dedicated structured laboratory analyte records (test name, value, reference range, abnormal indicator) will be integrated in a future update."
              }
              action={
                data.moduleCoverage.labCategoryDocumentsCount > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setCategory("documents");
                      setSearchInput("lab");
                      setDebouncedQuery("lab");
                      applyAndFetchFilters({
                        category: "documents",
                        query: "lab",
                      });
                    }}
                  >
                    View Lab & Blood-Test Documents
                  </Button>
                ) : (
                  <Link
                    href="/portal/documents"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-[13px] font-medium text-brand hover:bg-subtle transition-colors"
                  >
                    Open Medical Documents
                  </Link>
                )
              }
            />
          ) : (
            <EmptyState
              icon={<Clock className="h-6 w-6" aria-hidden="true" />}
              title={
                data.totalRecordedCount === 0
                  ? "No medical timeline activity recorded yet"
                  : "No timeline events match your filters"
              }
              description={
                data.totalRecordedCount === 0
                  ? "Add an encounter, condition, allergy, medication, or medical document to start building your chronological timeline."
                  : "Try expanding your date range, resetting filters, or enabling archived records."
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={resetAllFilters}
                  >
                    Reset Filters
                  </Button>
                ) : (
                  <Link
                    href="/portal/encounters"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-[13px] font-medium text-white hover:bg-brand-hover transition-colors"
                  >
                    Record First Encounter
                  </Link>
                )
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
