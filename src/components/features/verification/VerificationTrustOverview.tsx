"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  Alert,
  Badge,
  buttonStyles,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  RecordAuditHistoryCard,
  Select,
} from "@/components/ui";
import { RECORD_SOURCE_OPTIONS } from "@/lib/provenance/provenance";
import {
  formatDateValue,
  formatRecordSource,
  recordSourceBadgeVariant,
  verificationStatusBadgeVariant,
} from "@/lib/utils/format";
import type {
  PatientVerificationTrustSummary,
  VerificationTrustModule,
} from "@/services/verification-trust.service";
import type { RecordSource } from "@/types/database";

interface VerificationTrustOverviewProps {
  data: PatientVerificationTrustSummary;
}

export function VerificationTrustOverview({
  data,
}: VerificationTrustOverviewProps) {
  const [moduleFilter, setModuleFilter] = useState<VerificationTrustModule | "all">(
    "all"
  );
  const [query, setQuery] = useState("");

  const activeSources = useMemo(
    () =>
      RECORD_SOURCE_OPTIONS.filter(
        (opt) => (data.sourceCounts[opt.value] ?? 0) > 0
      ),
    [data.sourceCounts]
  );

  const filteredQueue = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.itemsRequiringVerification.filter((item) => {
      if (moduleFilter !== "all" && item.module !== moduleFilter) {
        return false;
      }
      if (q.length > 0) {
        const hay = `${item.title} ${item.moduleLabel} ${item.sourceLabel} ${item.verificationLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.itemsRequiringVerification, moduleFilter, query]);

  return (
    <div className="space-y-6">
      <PortalPageHeader
        icon={<ShieldCheck className="h-6 w-6" />}
        badges={
          <Badge variant="info" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
            Source &amp; Trust Ledger
          </Badge>
        }
        title="Record Verification"
        description="Review where each MedPass medical record originated, its verification status, supporting documents, and complete correction history."
        actions={
          <Link
            href="/portal/timeline"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            Open Unified Timeline
          </Link>
        }
      />

      <Alert
        variant="info"
        title="How MedPass distinguishes personal history from clinician verification"
      >
        <p className="text-[13px] leading-relaxed">
          Records entered by you are labeled <strong>Patient Reported</strong>{" "}
          and <strong>Unverified</strong>—they remain valid, important parts of
          your personal health history. Clinical verification indicates whether an
          authorized clinical workflow or source review has confirmed the entry at
          a specific point in time; it is separate from who recorded the
          information and is never a guarantee of future medical accuracy.
        </p>
      </Alert>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">Total Records</p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.totalRecordsCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Across all active MedPass modules
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Clinically Verified
            </p>
            <p className="mt-1 text-[24px] font-semibold text-brand tabular-nums">
              {data.verifiedCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Confirmed through authorized review
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Awaiting Verification
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.needsVerificationCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Unverified, pending review, or needing reconfirmation
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Document-Supported
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.linkedToDocumentCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Linked to original vault documents
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Verification Authority Protection Notice */}
      <Card>
        <CardHeader className="flex flex-row items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle>Protected Clinician Verification Controls</CardTitle>
            <CardDescription>
              Read-only verification safeguards enforced at both server and
              PostgreSQL levels.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="text-[13px] text-secondary space-y-2">
          <p>
            Patients cannot mark their own records as clinically verified,
            promote patient-reported records to clinician-reported provenance, or
            overwrite clinician-verified records. Any edit to an unverified
            patient record preserves its audit trail and clears prior review
            states automatically.
          </p>
          {!data.clinicianVerificationAvailable ? (
            <p className="text-[12px] text-muted">
              Verification status updates are currently restricted while
              MedPass operates with patient-authenticated portal access only.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* Source Classification Breakdown */}
      <Card>
        <CardHeader>
          <CardTitle>Source Classification Breakdown</CardTitle>
          <CardDescription>
            Counts preserve original provenance across edits and imports.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.totalRecordsCount === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
              title="No medical records recorded yet"
              description="Once you record conditions, allergies, medications, encounters, measurements, laboratory results, or documents, source breakdowns appear here."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {activeSources.map((src) => (
                <div
                  key={src.value}
                  className="rounded-xl border border-blue-accent bg-light-blue p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant={recordSourceBadgeVariant(src.value as RecordSource)}
                    >
                      {formatRecordSource(src.value as RecordSource)}
                    </Badge>
                    <span className="text-[16px] font-semibold text-primary tabular-nums">
                      {data.sourceCounts[src.value]}
                    </span>
                  </div>
                  <p className="mt-2 text-[12px] text-secondary">
                    {src.description}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cross-Module Verification Breakdown */}
      <Card>
        <CardHeader>
          <CardTitle>Verification Coverage by Module</CardTitle>
          <CardDescription>
            Direct overview across all clinical registries and supporting
            documents.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.moduleBreakdowns.map((mod) => (
              <Link
                key={mod.module}
                href={mod.href}
                className="group rounded-xl border border-border-strong bg-surface p-3.5 transition-colors hover:border-brand hover:bg-light-blue"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold text-primary group-hover:text-brand">
                    {mod.label}
                  </p>
                  <span className="text-[14px] font-semibold text-primary tabular-nums">
                    {mod.totalCount}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
                  <Badge variant="verified">{mod.verifiedCount} verified</Badge>
                  <Badge variant="neutral">
                    {mod.needsVerificationCount} unverified
                  </Badge>
                </div>
                <p className="mt-2 text-[12px] text-muted">
                  {mod.linkedDocumentCount} linked to documents
                  {!mod.available ? " • Migration pending" : ""}
                </p>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Records Requiring Verification */}
      <Card>
        <CardHeader>
          <CardTitle>Records Awaiting Verification</CardTitle>
          <CardDescription>
            Records currently unverified, pending review, or marked for
            reconfirmation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter records awaiting verification..."
                aria-label="Filter records awaiting verification"
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by module"
              value={moduleFilter}
              onChange={(e) =>
                setModuleFilter(
                  e.target.value as VerificationTrustModule | "all"
                )
              }
            >
              <option value="all">All modules</option>
              {data.moduleBreakdowns.map((mod) => (
                <option key={mod.module} value={mod.module}>
                  {mod.label} ({mod.needsVerificationCount})
                </option>
              ))}
            </Select>
          </div>

          {filteredQueue.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              title={
                data.itemsRequiringVerification.length === 0
                  ? "No unverified records in queue"
                  : "No matching records found"
              }
              description={
                data.itemsRequiringVerification.length === 0
                  ? "Any patient-reported or unverified clinical records you add will be listed here clearly."
                  : "Try adjusting your search query or module filter."
              }
            />
          ) : (
            <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle">
              {filteredQueue.map((item) => (
                <li
                  key={`${item.module}-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">{item.moduleLabel}</Badge>
                      <Badge variant={recordSourceBadgeVariant(item.source)}>
                        {item.sourceLabel}
                      </Badge>
                      <Badge
                        variant={verificationStatusBadgeVariant(
                          item.verificationStatus
                        )}
                        icon={<Clock className="h-3 w-3" aria-hidden="true" />}
                      >
                        {item.verificationLabel}
                      </Badge>
                      {item.hasSupportingDocument ? (
                        <Badge
                          variant="info"
                          icon={
                            <FileText className="h-3 w-3" aria-hidden="true" />
                          }
                        >
                          Document attached
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-[14px] font-semibold text-primary">
                      {item.title}
                    </p>
                    {item.recordedDate ? (
                      <p className="text-[12px] text-muted tabular-nums">
                        Date: {formatDateValue(item.recordedDate)}
                      </p>
                    ) : null}
                  </div>

                  <Link
                    href={item.href}
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Inspect Record
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Append-Only Trust & Correction History */}
      <RecordAuditHistoryCard
        title="Recent Verification, Source & Correction History"
        description="Append-only provenance, verification, and record correction audit events captured across your MedPass registries."
        items={data.recentTrustAuditItems}
      />
    </div>
  );
}
