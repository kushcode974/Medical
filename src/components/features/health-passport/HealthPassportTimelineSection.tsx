"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Calendar, History } from "lucide-react";
import { loadMoreHealthPassportTimelineAction } from "@/app/(portal)/portal/health-passport/actions";
import {
  Alert,
  Badge,
  Button,
  buttonStyles,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from "@/components/ui";
import {
  allergyDeclarationBadgeVariant,
  allergySeverityBadgeVariant,
  allergyStatusBadgeVariant,
  conditionStatusBadgeVariant,
  formatAllergyDeclarationStatus,
  formatAllergySeverity,
  formatAllergyStatus,
  formatConditionStatus,
  formatDateValue,
  formatMedicationStatus,
  formatVerificationStatus,
  medicationStatusBadgeVariant,
  verificationStatusBadgeVariant,
} from "@/lib/utils/format";
import {
  sortHealthPassportTimelineEntries,
  type HealthPassportTimelineEntry,
  type HealthPassportTimelinePagination,
  type TimelineDateKind,
} from "@/services/health-passport.service";

function timelineDateBadge(kind: TimelineDateKind): {
  label: string;
  variant: "info" | "verified" | "neutral";
} {
  switch (kind) {
    case "clinical_event_date":
      return { label: "Clinical Date", variant: "verified" };
    case "document_issue_date":
      return { label: "Document Date", variant: "info" };
    case "measurement_date":
      return { label: "Profile Entry Date", variant: "neutral" };
    case "upload_date":
      return { label: "Upload Date", variant: "neutral" };
    case "record_created_date":
      return { label: "Recorded Date (no onset date)", variant: "neutral" };
    case "record_updated_date":
      return { label: "Update / Status Date", variant: "neutral" };
  }
}

interface HealthPassportTimelineSectionProps {
  initialEntries: HealthPassportTimelineEntry[];
  initialPagination: HealthPassportTimelinePagination;
}

export function HealthPassportTimelineSection({
  initialEntries,
  initialPagination,
}: HealthPassportTimelineSectionProps) {
  const isFetchingRef = useRef(false);

  const [olderEntries, setOlderEntries] = useState<
    HealthPassportTimelineEntry[]
  >([]);
  const [loadedDocumentCount, setLoadedDocumentCount] = useState<number>(
    initialPagination.loadedDocumentCount
  );
  const [totalDocumentCount, setTotalDocumentCount] = useState<number>(
    initialPagination.totalDocumentCount
  );
  const [hasMore, setHasMore] = useState<boolean>(initialPagination.hasMore);
  const [nextPage, setNextPage] = useState<number | null>(
    initialPagination.nextPage
  );
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [loadError, setLoadError] = useState<{
    message: string;
    isAuthExpired: boolean;
  } | null>(null);

  const mergedTimeline = useMemo(() => {
    const byId = new Map<string, HealthPassportTimelineEntry>();
    for (const item of initialEntries) {
      byId.set(item.id, item);
    }
    for (const item of olderEntries) {
      byId.set(item.id, item);
    }
    return sortHealthPassportTimelineEntries(Array.from(byId.values()));
  }, [initialEntries, olderEntries]);

  async function handleLoadOlder() {
    if (isFetchingRef.current || isLoadingOlder || !hasMore || !nextPage) {
      return;
    }

    isFetchingRef.current = true;
    setIsLoadingOlder(true);
    setLoadError(null);

    try {
      const result = await loadMoreHealthPassportTimelineAction(nextPage);
      if (!result.ok) {
        setLoadError({
          message: result.error.message,
          isAuthExpired: result.error.code === "authentication_failure",
        });
        return;
      }

      setOlderEntries((prev) => [...prev, ...result.data.entries]);
      setLoadedDocumentCount(result.data.loadedThroughCount);
      setTotalDocumentCount(result.data.totalDocumentCount);
      setHasMore(result.data.hasMore);
      setNextPage(result.data.nextPage);
    } catch {
      setLoadError({
        message: "Unable to load older document timeline entries right now.",
        isAuthExpired: false,
      });
    } finally {
      isFetchingRef.current = false;
      setIsLoadingOlder(false);
    }
  }

  const remainingDocuments = Math.max(
    0,
    totalDocumentCount - loadedDocumentCount
  );

  return (
    <section aria-labelledby="passport-timeline-heading">
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
              <Calendar className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <CardTitle id="passport-timeline-heading">
                9. Medical History Timeline
              </CardTitle>
              <CardDescription>
                Chronological record of dated health events, encounters, profile
                updates, and document uploads stored in MedPass. Event dates are
                separated from upload and record creation dates.
              </CardDescription>
            </div>
          </div>

          <Link
            href="/portal/timeline"
            className={buttonStyles({
              variant: "secondary",
              size: "sm",
              className: "shrink-0 self-start sm:self-auto",
            })}
          >
            <span>Open Unified Timeline</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </CardHeader>

        <CardContent className="space-y-4">
          {mergedTimeline.length > 0 ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[13px] text-secondary">
                <p>
                  Only dates explicitly stored in your records are shown.
                  Undated diagnoses remain labeled as record creation dates, and
                  historical condition status transitions are not fabricated.
                </p>
              </div>

              {totalDocumentCount > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/45 px-3.5 py-2.5 text-[13px] text-secondary">
                  <span>
                    {hasMore ? (
                      <>
                        Showing timeline entries for the{" "}
                        <strong>{loadedDocumentCount}</strong> most recently
                        uploaded documents out of{" "}
                        <strong>{totalDocumentCount}</strong> total documents.
                      </>
                    ) : (
                      <>
                        All <strong>{totalDocumentCount}</strong> uploaded{" "}
                        {totalDocumentCount === 1 ? "document" : "documents"}{" "}
                        {totalDocumentCount === 1 ? "is" : "are"} included in
                        this timeline.
                      </>
                    )}
                  </span>

                  {hasMore && nextPage ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={isLoadingOlder}
                      loadingText="Loading older..."
                      disabled={isLoadingOlder}
                      onClick={() => void handleLoadOlder()}
                    >
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Load Older Documents ({remainingDocuments} remaining)
                      </span>
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {loadError ? (
                <Alert variant="error" title="Unable to load older timeline records">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{loadError.message}</span>
                    {loadError.isAuthExpired ? (
                      <Link
                        href="/login?next=%2Fportal%2Fhealth-passport"
                        className={buttonStyles({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        Sign in again
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleLoadOlder()}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                </Alert>
              ) : null}

              <ol className="relative border-l border-border-strong ml-2.5 pl-6 space-y-5">
                {mergedTimeline.map((entry) => {
                  const badge = timelineDateBadge(entry.dateKind);
                  const includeTime =
                    entry.dateKind === "upload_date" ||
                    entry.dateKind === "record_created_date" ||
                    entry.dateKind === "record_updated_date";

                  return (
                    <li key={entry.id} className="relative">
                      <span
                        className="absolute -left-[30px] top-1.5 h-3 w-3 rounded-full border-2 border-surface bg-brand"
                        aria-hidden="true"
                      />

                      <div className="rounded-lg border border-border-subtle bg-subtle/40 p-4 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-primary tabular-nums">
                              {formatDateValue(
                                entry.dateLabel,
                                includeTime
                              ) ?? entry.sortDate}
                            </span>
                            <Badge variant={badge.variant}>
                              {badge.label}
                            </Badge>
                          </div>

                          <span className="text-[12px] font-medium text-muted">
                            Source: {entry.sourceLabel}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <h3 className="text-[15px] font-semibold text-primary">
                            {entry.title}
                          </h3>
                          {entry.detail ? (
                            <p className="text-[13px] text-secondary">
                              {entry.detail}
                            </p>
                          ) : null}
                        </div>

                        {entry.conditionStatus ||
                        entry.allergyStatus ||
                        entry.allergySeverity ||
                        entry.allergyDeclarationStatus ||
                        entry.medicationStatus ||
                        entry.verificationStatus ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {entry.conditionStatus ? (
                              <Badge
                                variant={conditionStatusBadgeVariant(
                                  entry.conditionStatus
                                )}
                              >
                                {formatConditionStatus(entry.conditionStatus)}
                              </Badge>
                            ) : null}
                            {entry.allergySeverity ? (
                              <Badge
                                variant={allergySeverityBadgeVariant(
                                  entry.allergySeverity
                                )}
                              >
                                Severity:{" "}
                                {formatAllergySeverity(entry.allergySeverity)}
                              </Badge>
                            ) : null}
                            {entry.allergyStatus ? (
                              <Badge
                                variant={allergyStatusBadgeVariant(
                                  entry.allergyStatus
                                )}
                              >
                                {formatAllergyStatus(entry.allergyStatus)}
                              </Badge>
                            ) : null}
                            {entry.allergyDeclarationStatus ? (
                              <Badge
                                variant={allergyDeclarationBadgeVariant(
                                  entry.allergyDeclarationStatus
                                )}
                              >
                                Declaration:{" "}
                                {formatAllergyDeclarationStatus(
                                  entry.allergyDeclarationStatus
                                )}
                              </Badge>
                            ) : null}
                            {entry.medicationStatus ? (
                              <Badge
                                variant={medicationStatusBadgeVariant(
                                  entry.medicationStatus
                                )}
                              >
                                {formatMedicationStatus(entry.medicationStatus)}
                              </Badge>
                            ) : null}
                            {entry.verificationStatus ? (
                              <Badge
                                variant={verificationStatusBadgeVariant(
                                  entry.verificationStatus
                                )}
                              >
                                Verification:{" "}
                                {formatVerificationStatus(
                                  entry.verificationStatus
                                )}
                              </Badge>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {hasMore && nextPage ? (
                <div className="flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isLoadingOlder}
                    loadingText="Loading older documents..."
                    disabled={isLoadingOlder}
                    onClick={() => void handleLoadOlder()}
                  >
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Load Older Documents ({remainingDocuments} remaining)
                    </span>
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState
              icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
              title="No dated timeline entries yet"
              description="Timeline events appear automatically once you record medical conditions, physical measurements, or upload dated documents."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link
                    href="/portal/medical-history"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Go to Health History
                  </Link>
                  <Link
                    href="/portal/documents"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Go to Documents
                  </Link>
                </div>
              }
            />
          )}
        </CardContent>
      </Card>
    </section>
  );
}
