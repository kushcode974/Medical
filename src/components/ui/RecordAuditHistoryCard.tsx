import { History } from "lucide-react";
import { formatDateValue } from "@/lib/utils/format";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type { AuditEventType } from "@/types/database";
import { Badge, type BadgeVariant } from "./Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./Card";
import { EmptyState } from "./EmptyState";

function eventBadgeVariant(eventType: AuditEventType): BadgeVariant {
  switch (eventType) {
    case "created":
      return "verified";
    case "verification_changed":
    case "source_changed":
    case "status_changed":
      return "info";
    case "deleted":
    case "archived":
      return "caution";
    case "updated":
    default:
      return "neutral";
  }
}

function formatFieldDiff(
  prev: Record<string, unknown> | null,
  next: Record<string, unknown> | null
): string[] {
  if (!prev || !next) {
    return [];
  }

  const diffs: string[] = [];
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of keys) {
    const oldVal = prev[key];
    const newVal = next[key];
    if (oldVal !== newVal) {
      const label = key.replace(/_/g, " ");
      const fromText = oldVal == null || oldVal === "" ? "empty" : String(oldVal);
      const toText = newVal == null || newVal === "" ? "empty" : String(newVal);
      diffs.push(`${label}: ${fromText} → ${toText}`);
    }
  }
  return diffs.slice(0, 4);
}

interface RecordAuditHistoryCardProps {
  title?: string;
  description?: string;
  items: PatientAuditHistoryItem[];
  emptyTitle?: string;
  emptyDescription?: string;
}

/**
 * Displays patient-owned append-only provenance & change audit history
 * without exposing internal database UUIDs or mutable clinical fields.
 */
export function RecordAuditHistoryCard({
  title = "Record Change & Provenance History",
  description = "Chronological log of additions, updates, removals, and provenance transitions recorded by database triggers.",
  items,
  emptyTitle = "No record change events logged yet",
  emptyDescription = "Future additions, modifications, source updates, and verification changes will appear here automatically.",
}: RecordAuditHistoryCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3">
        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
          <History className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>

      <CardContent>
        {items.length > 0 ? (
          <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
            {items.map((item, idx) => {
              const diffs =
                item.eventType === "updated" || item.eventType === "status_changed"
                  ? formatFieldDiff(item.previousValues, item.newValues)
                  : [];

              return (
                <li
                  key={`${item.entityType}-${item.eventType}-${item.occurredAt}-${idx}`}
                  className="p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={eventBadgeVariant(item.eventType)}>
                        {item.eventLabel}
                      </Badge>
                      <Badge variant="neutral">{item.entityLabel}</Badge>
                      <span className="text-[12px] text-secondary">
                        Actor: {item.actorRoleLabel}
                      </span>
                    </div>

                    <time
                      dateTime={item.occurredAt}
                      className="text-[12px] text-secondary tabular-nums"
                    >
                      {formatDateValue(item.occurredAt, true) ?? item.occurredAt}
                    </time>
                  </div>

                  <p className="text-[14px] font-medium text-primary">
                    {item.changeSummary}
                  </p>

                  {item.previousSourceLabel &&
                  item.newSourceLabel &&
                  item.previousSourceLabel !== item.newSourceLabel ? (
                    <p className="text-[12px] text-secondary">
                      Source: {item.previousSourceLabel} → {item.newSourceLabel}
                    </p>
                  ) : item.newSourceLabel && item.eventType === "created" ? (
                    <p className="text-[12px] text-secondary">
                      Recorded Source: {item.newSourceLabel}
                      {item.newVerificationLabel
                        ? ` • Verification: ${item.newVerificationLabel}`
                        : ""}
                    </p>
                  ) : null}

                  {item.previousVerificationLabel &&
                  item.newVerificationLabel &&
                  item.previousVerificationLabel !== item.newVerificationLabel ? (
                    <p className="text-[12px] text-secondary">
                      Verification: {item.previousVerificationLabel} →{" "}
                      {item.newVerificationLabel}
                    </p>
                  ) : null}

                  {diffs.length > 0 ? (
                    <p className="text-[12px] text-secondary">
                      Changes: {diffs.join(" • ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<History className="h-5 w-5" aria-hidden="true" />}
            title={emptyTitle}
            description={emptyDescription}
          />
        )}
      </CardContent>
    </Card>
  );
}
