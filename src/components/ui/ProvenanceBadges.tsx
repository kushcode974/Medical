import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  ShieldCheck,
} from "lucide-react";
import {
  normalizeRecordSource,
  normalizeVerificationStatus,
} from "@/lib/provenance/provenance";
import {
  formatDateValue,
  formatRecordSource,
  formatVerificationStatus,
  recordSourceBadgeVariant,
  verificationStatusBadgeVariant,
} from "@/lib/utils/format";
import type { RecordSource, VerificationStatus } from "@/types/database";
import { Badge } from "./Badge";

interface ProvenanceBadgesProps {
  source: RecordSource | string | null | undefined;
  verificationStatus: VerificationStatus | null | undefined;
  verifiedAt?: string | null;
  verificationNotes?: string | null;
  className?: string;
}

function VerificationIcon({ status }: { status: VerificationStatus }) {
  switch (status) {
    case "verified":
      return <ShieldCheck className="h-3 w-3" aria-hidden="true" />;
    case "rejected":
      return <AlertCircle className="h-3 w-3" aria-hidden="true" />;
    case "requires_reconfirmation":
      return <AlertTriangle className="h-3 w-3" aria-hidden="true" />;
    case "pending_review":
    case "unverified":
    default:
      return <Clock className="h-3 w-3" aria-hidden="true" />;
  }
}

/**
 * Displays patient-data source classification and clinical verification status separately
 * using explicit readable labels and semantic icons.
 */
export function ProvenanceBadges({
  source,
  verificationStatus,
  verifiedAt,
  verificationNotes,
  className,
}: ProvenanceBadgesProps) {
  const normalizedSource = normalizeRecordSource(source);
  const normalizedVerification = normalizeVerificationStatus(verificationStatus);
  const formattedVerifiedAt = verifiedAt
    ? formatDateValue(verifiedAt, true)
    : null;

  return (
    <div className={className ?? "flex flex-wrap items-center gap-1.5"}>
      <Badge
        variant={recordSourceBadgeVariant(normalizedSource)}
        icon={<FileText className="h-3 w-3" aria-hidden="true" />}
      >
        Source: {formatRecordSource(normalizedSource)}
      </Badge>

      <Badge
        variant={verificationStatusBadgeVariant(normalizedVerification)}
        icon={
          normalizedVerification === "verified" ? (
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          ) : (
            <VerificationIcon status={normalizedVerification} />
          )
        }
      >
        Verification: {formatVerificationStatus(normalizedVerification)}
      </Badge>

      {normalizedVerification === "verified" && formattedVerifiedAt ? (
        <span className="text-[12px] text-secondary tabular-nums">
          Verified {formattedVerifiedAt}
        </span>
      ) : null}

      {verificationNotes ? (
        <span className="text-[12px] text-secondary">
          Review note: {verificationNotes}
        </span>
      ) : null}
    </div>
  );
}
