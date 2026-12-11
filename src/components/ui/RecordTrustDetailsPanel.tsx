import Link from "next/link";
import {
  FileText,
  History,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { formatDateValue } from "@/lib/utils/format";
import type { RecordTrustInspection } from "@/services/verification-trust.service";
import { Alert } from "./Alert";
import { Badge } from "./Badge";
import { ProvenanceBadges } from "./ProvenanceBadges";

interface RecordTrustDetailsPanelProps {
  inspection: RecordTrustInspection;
  recordedAt?: string | null;
  updatedAt?: string | null;
  sourceDetails?: string | null;
}

/**
 * Displays complete, patient-friendly provenance, verification context, supporting document links,
 * correction history, and read-only clinician verification safeguards for any clinical record.
 */
export function RecordTrustDetailsPanel({
  inspection,
  recordedAt,
  updatedAt,
  sourceDetails,
}: RecordTrustDetailsPanelProps) {
  return (
    <div className="space-y-3 rounded-xl border border-border p-4 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
          <h4 className="text-[14px] font-semibold text-primary">
            Source, Verification &amp; Correction Context
          </h4>
        </div>
        <ProvenanceBadges
          source={inspection.source}
          verificationStatus={inspection.verificationStatus}
          verifiedAt={inspection.verifiedAt}
          verificationNotes={inspection.verificationNotes}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-[13px]">
        <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
          <p className="text-[12px] text-muted">Source Classification</p>
          <p className="mt-0.5 font-semibold text-primary">
            {inspection.sourceLabel}
          </p>
          <p className="mt-1 text-[12px] text-secondary">
            {inspection.sourceDescription}
          </p>
        </div>

        <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
          <p className="text-[12px] text-muted">Verification Status</p>
          <p className="mt-0.5 font-semibold text-primary">
            {inspection.verificationLabel}
          </p>
          <p className="mt-1 text-[12px] text-secondary">
            {inspection.verifierDisplayContext ?? inspection.verificationDescription}
          </p>
        </div>

        <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
          <p className="text-[12px] text-muted">Date Recorded</p>
          <p className="mt-0.5 font-semibold text-primary tabular-nums">
            {recordedAt ? formatDateValue(recordedAt, true) : "Not recorded"}
          </p>
          {updatedAt ? (
            <p className="mt-1 text-[12px] text-secondary tabular-nums">
              Last updated {formatDateValue(updatedAt, true)}
            </p>
          ) : null}
        </div>

        <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
          <p className="text-[12px] text-muted">Date Verified</p>
          <p className="mt-0.5 font-semibold text-primary tabular-nums">
            {inspection.verifiedAt
              ? formatDateValue(inspection.verifiedAt, true)
              : "Not yet verified"}
          </p>
          <p className="mt-1 text-[12px] text-secondary">
            Patients have read-only verification access.
          </p>
        </div>
      </div>

      {sourceDetails || inspection.verificationNotes ? (
        <div className="grid gap-3 sm:grid-cols-2 text-[13px]">
          {sourceDetails ? (
            <div className="rounded-lg border border-border-subtle p-3">
              <p className="text-[12px] font-medium text-muted">Source Context</p>
              <p className="mt-0.5 text-secondary">{sourceDetails}</p>
            </div>
          ) : null}
          {inspection.verificationNotes ? (
            <div className="rounded-lg border border-border-subtle p-3">
              <p className="text-[12px] font-medium text-muted">
                Clinical Verification Notes
              </p>
              <p className="mt-0.5 text-secondary">
                {inspection.verificationNotes}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {inspection.supportingDocument ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-accent bg-light-blue px-3 py-2.5 text-[13px]">
          <div className="flex items-start gap-2.5">
            <FileText
              className="mt-0.5 h-4 w-4 shrink-0 text-brand"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-primary">
                Supporting Document: {inspection.supportingDocument.title}
              </p>
              <p className="text-[12px] text-secondary">
                {inspection.supportingDocument.categoryLabel}
                {inspection.supportingDocument.documentDate
                  ? ` • Document Date ${formatDateValue(
                      inspection.supportingDocument.documentDate
                    )}`
                  : ""}
                {" • "}
                {inspection.supportingDocument.sourceLabel}
              </p>
            </div>
          </div>
          <Link
            href={inspection.supportingDocument.href}
            className="text-[13px] font-semibold text-brand hover:underline"
          >
            Open Document
          </Link>
        </div>
      ) : null}

      {!inspection.patientMutationPolicy.allowed ? (
        <Alert
          variant="info"
          title="Protected Clinical Record"
          className="text-[13px]"
        >
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {inspection.patientMutationPolicy.message}
          </span>
        </Alert>
      ) : null}

      {inspection.verificationEvents.length > 0 ||
      inspection.correctionEvents.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-border-subtle bg-subtle/40 p-3">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-primary">
            <History className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Verification &amp; Correction Traceability</span>
          </div>
          <ul className="space-y-1.5 text-[12px] text-secondary">
            {[...inspection.verificationEvents, ...inspection.correctionEvents]
              .slice(0, 5)
              .map((evt, idx) => (
                <li
                  key={`${evt.eventType}-${evt.occurredAt}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-1.5">
                    <Badge variant="neutral">{evt.eventLabel}</Badge>
                    <span>
                      {evt.changeSummary} ({evt.actorRoleLabel})
                    </span>
                  </span>
                  <span className="tabular-nums text-muted">
                    {formatDateValue(evt.occurredAt, true)}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
