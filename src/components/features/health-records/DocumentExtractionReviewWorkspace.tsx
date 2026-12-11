"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Eye,
  FileSearch,
  FileText,
  FlaskConical,
  Pill,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  XCircle,
} from "lucide-react";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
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
  Input,
  Select,
} from "@/components/ui";
import { formatDateValue, formatDocumentCategory } from "@/lib/utils/format";
import { ALLERGY_SEVERITIES } from "@/lib/validations/allergies";
import { DOCUMENT_CATEGORY_OPTIONS } from "@/lib/validations/documents";
import { LAB_ABNORMAL_FLAGS } from "@/lib/validations/laboratory";
import { CONDITION_SEVERITIES } from "@/lib/validations/onboarding";
import type {
  DocumentIntelligenceOverviewData,
  DocumentIntelligenceStorageMode,
} from "@/services/document-intelligence.service";
import type {
  MedicalDocumentSummary,
  SignedDocumentAccess,
} from "@/services/medical-documents.service";
import type {
  DocumentExtractionCandidateRow,
  DocumentProcessingJobRow,
  ExtractionCandidateType,
} from "@/types/database";
import {
  confirmExtractionCandidateAction,
  dismissExtractionCandidateAction,
  getDocumentReviewPreviewAction,
  loadExtractionReviewDataAction,
  processDocumentExtractionAction,
} from "@/app/(portal)/portal/health-records/actions";

interface DocumentExtractionReviewWorkspaceProps {
  initialDocuments: MedicalDocumentSummary[];
  initialOverview: DocumentIntelligenceOverviewData;
  initialSelectedDocumentId?: string;
  initialPreviewAccess?: SignedDocumentAccess | null;
}

const CANDIDATE_TYPE_META: Record<
  ExtractionCandidateType,
  {
    label: string;
    destinationLabel: string;
    destinationHref: string;
    icon: typeof FlaskConical;
  }
> = {
  lab_result: {
    label: "Lab Result",
    destinationLabel: "Lab Results",
    destinationHref: "/portal/laboratory",
    icon: FlaskConical,
  },
  measurement: {
    label: "Health Measurement",
    destinationLabel: "Health Measurements",
    destinationHref: "/portal/measurements",
    icon: Activity,
  },
  medication: {
    label: "Medication",
    destinationLabel: "Medications",
    destinationHref: "/portal/medications",
    icon: Pill,
  },
  encounter: {
    label: "Visit Record",
    destinationLabel: "Visit Records",
    destinationHref: "/portal/encounters",
    icon: Stethoscope,
  },
  condition: {
    label: "Health Condition",
    destinationLabel: "Health History",
    destinationHref: "/portal/medical-history",
    icon: ClipboardList,
  },
  allergy: {
    label: "Allergy & Reaction",
    destinationLabel: "Allergies & Reactions",
    destinationHref: "/portal/allergies",
    icon: ShieldAlert,
  },
  document_metadata: {
    label: "Document Details",
    destinationLabel: "Medical Documents",
    destinationHref: "/portal/documents",
    icon: FileText,
  },
};

function jobStatusBadge(status: DocumentProcessingJobRow["status"] | null) {
  switch (status) {
    case "succeeded":
      return { variant: "verified" as const, label: "Extracted" };
    case "processing":
    case "queued":
      return { variant: "info" as const, label: "Processing" };
    case "needs_manual_entry":
      return { variant: "caution" as const, label: "Manual Entry Needed" };
    case "failed":
      return { variant: "error" as const, label: "Retry Needed" };
    default:
      return { variant: "neutral" as const, label: "Not Scanned" };
  }
}

function candidateReviewBadge(
  reviewStatus: DocumentExtractionCandidateRow["review_status"],
  isSandboxMode: boolean
) {
  switch (reviewStatus) {
    case "pending_review":
      return { variant: "info" as const, label: "Extracted — Needs Review" };
    case "confirmed":
      return {
        variant: isSandboxMode ? ("caution" as const) : ("verified" as const),
        label: isSandboxMode
          ? "Confirmed (Sandbox Only)"
          : "Patient-Confirmed",
      };
    case "edited_and_confirmed":
      return {
        variant: isSandboxMode ? ("caution" as const) : ("verified" as const),
        label: isSandboxMode
          ? "Edited & Confirmed (Sandbox Only)"
          : "Edited & Confirmed",
      };
    case "rejected":
      return { variant: "neutral" as const, label: "Dismissed" };
    case "duplicate_skipped":
      return { variant: "neutral" as const, label: "Duplicate Skipped" };
  }
}

function readStr(payload: Record<string, unknown>, key: string): string {
  const val = payload[key];
  if (typeof val === "string") return val;
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  return "";
}

function CandidatePayloadSummary({
  candidate,
}: {
  candidate: DocumentExtractionCandidateRow;
}) {
  const p = candidate.extracted_payload;

  switch (candidate.candidate_type) {
    case "lab_result": {
      const refLow = readStr(p, "reference_range_low");
      const refHigh = readStr(p, "reference_range_high");
      const formattedRange =
        readStr(p, "reference_range_text") ||
        (refLow && refHigh ? `${refLow} - ${refHigh}` : "") ||
        "Not stated";
      const flag = readStr(p, "abnormal_flag");

      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Test Name</dt>
            <dd className="font-semibold text-primary">
              {readStr(p, "test_name") || "Not specified"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Value &amp; Unit</dt>
            <dd className="font-semibold text-primary tabular-nums flex flex-wrap items-center gap-1.5">
              <span>
                {[readStr(p, "numeric_value") || readStr(p, "result_text"), readStr(p, "unit")]
                  .filter(Boolean)
                  .join(" ") || "Missing value"}
              </span>
              {flag && flag !== "not_specified" ? (
                <Badge
                  variant={
                    flag === "normal"
                      ? "verified"
                      : flag.includes("critical")
                        ? "error"
                        : "caution"
                  }
                >
                  {flag.replace(/_/g, " ")}
                </Badge>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Reference Range</dt>
            <dd className="text-secondary">{formattedRange}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Test Date</dt>
            <dd className="text-secondary tabular-nums">
              {readStr(p, "test_date")
                ? formatDateValue(readStr(p, "test_date"))
                : "Not stated"}
            </dd>
          </div>
          {readStr(p, "performing_laboratory") ? (
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-medium text-muted">Performing Laboratory</dt>
              <dd className="text-secondary">
                {readStr(p, "performing_laboratory")}
              </dd>
            </div>
          ) : null}
        </dl>
      );
    }

    case "measurement":
      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Measurement</dt>
            <dd className="font-semibold text-primary capitalize">
              {(readStr(p, "measurement_type") || "measurement").replace(/_/g, " ")}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Reading</dt>
            <dd className="font-semibold text-primary tabular-nums">
              {readStr(p, "secondary_value")
                ? `${readStr(p, "numeric_value")}/${readStr(p, "secondary_value")} ${readStr(p, "unit")}`
                : `${readStr(p, "numeric_value")} ${readStr(p, "unit")}`}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Recorded At</dt>
            <dd className="text-secondary tabular-nums">
              {readStr(p, "measured_at")
                ? formatDateValue(readStr(p, "measured_at"))
                : "Not stated"}
            </dd>
          </div>
        </dl>
      );

    case "medication":
      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Medication Name</dt>
            <dd className="font-semibold text-primary">
              {readStr(p, "medication_name") || "Not specified"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Strength &amp; Dosage</dt>
            <dd className="text-secondary">
              {[
                readStr(p, "strength"),
                readStr(p, "strength_unit"),
                readStr(p, "dosage_amount"),
                readStr(p, "dosage_unit"),
              ]
                .filter(Boolean)
                .join(" ") || "Not specified"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Schedule / Frequency</dt>
            <dd className="text-secondary">
              {readStr(p, "frequency") || readStr(p, "instructions") || "Not specified"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Record Status</dt>
            <dd className="text-secondary capitalize">
              {(readStr(p, "status") || "prescribed").replace(/_/g, " ")} (Imported, Unverified)
            </dd>
          </div>
        </dl>
      );

    case "encounter":
      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Visit Title</dt>
            <dd className="font-semibold text-primary">
              {readStr(p, "title") || "Visit Record"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Visit Date</dt>
            <dd className="text-secondary tabular-nums">
              {readStr(p, "encounter_date")
                ? formatDateValue(readStr(p, "encounter_date"))
                : "Not stated"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Facility / Clinician</dt>
            <dd className="text-secondary">
              {[readStr(p, "facility_name"), readStr(p, "clinician_name")]
                .filter(Boolean)
                .join(" • ") || "Not specified"}
            </dd>
          </div>
        </dl>
      );

    case "condition":
      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Condition</dt>
            <dd className="font-semibold text-primary">
              {readStr(p, "condition_name") || "Not specified"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Initial Status</dt>
            <dd className="text-secondary capitalize">
              {(readStr(p, "status") || "under_investigation").replace(/_/g, " ")}
            </dd>
          </div>
        </dl>
      );

    case "allergy":
      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Substance / Allergen</dt>
            <dd className="font-semibold text-primary">
              {readStr(p, "allergen_name") || "Not specified"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Reaction Classification</dt>
            <dd className="text-secondary capitalize">
              {(readStr(p, "reaction_type") || "suspected_allergy").replace(/_/g, " ")}
            </dd>
          </div>
          {readStr(p, "symptoms") ? (
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-medium text-muted">Symptoms</dt>
              <dd className="text-secondary">{readStr(p, "symptoms")}</dd>
            </div>
          ) : null}
        </dl>
      );

    case "document_metadata":
      return (
        <dl className="grid gap-2 sm:grid-cols-2 text-[13px]">
          <div>
            <dt className="text-[11px] font-medium text-muted">Suggested Category</dt>
            <dd className="font-semibold text-primary">
              {readStr(p, "category")
                ? formatDocumentCategory(readStr(p, "category") as never)
                : "Unchanged"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted">Document Date</dt>
            <dd className="text-secondary tabular-nums">
              {readStr(p, "document_date")
                ? formatDateValue(readStr(p, "document_date"))
                : "Not stated"}
            </dd>
          </div>
          {readStr(p, "issuing_organization") ? (
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-medium text-muted">
                Issuing Organization
              </dt>
              <dd className="text-secondary">
                {readStr(p, "issuing_organization")}
              </dd>
            </div>
          ) : null}
        </dl>
      );
  }
}

export function DocumentExtractionReviewWorkspace({
  initialDocuments,
  initialOverview,
  initialSelectedDocumentId,
  initialPreviewAccess = null,
}: DocumentExtractionReviewWorkspaceProps) {
  const [overview, setOverview] =
    useState<DocumentIntelligenceOverviewData>(initialOverview);
  const [selectedDocId, setSelectedDocId] = useState<string>(
    initialSelectedDocumentId ?? initialDocuments[0]?.id ?? ""
  );
  const [previewAccess, setPreviewAccess] =
    useState<SignedDocumentAccess | null>(initialPreviewAccess);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [busyCandidateId, setBusyCandidateId] = useState<string | null>(null);
  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(
    null
  );
  const [draftPayload, setDraftPayload] = useState<Record<string, unknown>>({});
  const [feedback, setFeedback] = useState<{
    variant: "verified" | "error" | "caution" | "info";
    title: string;
    message: string;
  } | null>(null);

  const selectedDoc = useMemo(
    () => initialDocuments.find((d) => d.id === selectedDocId) ?? null,
    [initialDocuments, selectedDocId]
  );

  const jobsForSelected = useMemo(
    () => overview.jobs.filter((j) => j.document_id === selectedDocId),
    [overview.jobs, selectedDocId]
  );

  const latestJobForSelected = jobsForSelected[0] ?? null;

  const candidatesForSelected = useMemo(
    () => overview.candidates.filter((c) => c.document_id === selectedDocId),
    [overview.candidates, selectedDocId]
  );

  const pendingTotalCount = useMemo(
    () =>
      overview.candidates.filter((c) => c.review_status === "pending_review")
        .length,
    [overview.candidates]
  );

  const refreshOverview = useCallback(async () => {
    const res = await loadExtractionReviewDataAction();
    if (res.ok) {
      setOverview(res.data);
    }
  }, []);

  const handleSelectDocument = useCallback(async (docId: string) => {
    setSelectedDocId(docId);
    setEditingCandidateId(null);
    setPreviewAccess(null);
    setFeedback(null);
    setLoadingPreview(true);
    try {
      const previewRes = await getDocumentReviewPreviewAction(docId);
      if (previewRes.ok) {
        setPreviewAccess(previewRes.data);
      }
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  const handleScanDocument = useCallback(
    async (forceRetry = false) => {
      if (!selectedDoc) return;
      setIsScanning(true);
      setFeedback(null);
      try {
        const res = await processDocumentExtractionAction({
          documentId: selectedDoc.id,
          forceRetry,
        });
        if (!res.ok) {
          setFeedback({
            variant: "error",
            title: "Unable to process document",
            message: res.error.message,
          });
          await refreshOverview();
          return;
        }

        await refreshOverview();
        if (res.data.job.status === "needs_manual_entry") {
          setFeedback({
            variant: "caution",
            title: "Manual review needed",
            message:
              res.data.job.last_error_message ??
              "This file could not be read automatically. Enter details manually in the relevant section.",
          });
        } else {
          setFeedback({
            variant: "verified",
            title: "Document ready for review",
            message: `Prepared ${res.data.candidates.length} candidate record(s) from your document. Review and confirm any accurate entries below.`,
          });
        }
      } finally {
        setIsScanning(false);
      }
    },
    [selectedDoc, refreshOverview]
  );

  const beginEditCandidate = useCallback(
    (candidate: DocumentExtractionCandidateRow) => {
      setEditingCandidateId(candidate.id);
      setDraftPayload({ ...candidate.extracted_payload });
    },
    []
  );

  const handleConfirmCandidate = useCallback(
    async (
      candidate: DocumentExtractionCandidateRow,
      withEdits: boolean
    ) => {
      setBusyCandidateId(candidate.id);
      setFeedback(null);
      try {
        const res = await confirmExtractionCandidateAction({
          candidateId: candidate.id,
          editedPayload: withEdits ? draftPayload : null,
          fallbackDocumentDate: selectedDoc?.document_date ?? null,
        });
        if (!res.ok) {
          setFeedback({
            variant: "error",
            title: "Could not confirm record",
            message: res.error.message,
          });
          return;
        }
        setEditingCandidateId(null);
        await refreshOverview();
        setFeedback({
          variant: res.data.persistedToClinicalTable ? "verified" : "caution",
          title: res.data.persistedToClinicalTable
            ? "Record confirmed & saved (Unverified)"
            : "Confirmed in temporary sandbox only",
          message: res.data.notice,
        });
      } finally {
        setBusyCandidateId(null);
      }
    },
    [draftPayload, selectedDoc, refreshOverview]
  );

  const handleDismissCandidate = useCallback(
    async (
      candidate: DocumentExtractionCandidateRow,
      reviewStatus: "rejected" | "duplicate_skipped"
    ) => {
      setBusyCandidateId(candidate.id);
      setFeedback(null);
      try {
        const res = await dismissExtractionCandidateAction({
          candidateId: candidate.id,
          reviewStatus,
        });
        if (!res.ok) {
          setFeedback({
            variant: "error",
            title: "Could not update candidate",
            message: res.error.message,
          });
          return;
        }
        if (editingCandidateId === candidate.id) {
          setEditingCandidateId(null);
        }
        await refreshOverview();
        setFeedback({
          variant: "info",
          title:
            reviewStatus === "duplicate_skipped"
              ? "Marked as duplicate"
              : "Candidate dismissed",
          message: "This extracted item will not be added to your medical records.",
        });
      } finally {
        setBusyCandidateId(null);
      }
    },
    [editingCandidateId, refreshOverview]
  );

  const storageModeLabel = (mode: DocumentIntelligenceStorageMode) =>
    mode === "migration_0012"
      ? "Connected to Supabase Migration 0012"
      : "Local Review Sandbox (Migration 0012 pending remote approval)";

  return (
    <div className="space-y-6">
      <PortalPageHeader
        icon={<FileSearch className="h-6 w-6" />}
        badges={
          <>
            <Badge variant="info" icon={<Sparkles className="h-3.5 w-3.5" />}>
              Document Review Queue
            </Badge>
            <Badge variant="neutral">
              {pendingTotalCount} pending review
            </Badge>
          </>
        }
        title="Health Records"
        description="Upload or scan medical documents, review extracted health details side-by-side with your original file, edit anything unclear, and confirm what enters your personal records."
        actions={
          <Link
            href="/portal/documents"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>Open Medical Documents</span>
          </Link>
        }
      />

      {/* Transparent Runtime, Sandbox & Clinical Trust Notices */}
      {overview.storageMode === "local_sandbox_migration_0012_pending" ? (
        <Alert
          variant="caution"
          title="Temporary Review Sandbox — Confirmed items are NOT saved to permanent records yet"
        >
          <p className="text-[13px] leading-relaxed">
            Database Migration 0012 has not been applied to Supabase yet, so OCR
            jobs and confirmations run in temporary server memory (
            <strong>{storageModeLabel(overview.storageMode)}</strong> •{" "}
            {overview.providerStatus.usesMockProviders
              ? "Local mock OCR provider active"
              : overview.providerStatus.activeExtractorLabel}
            ). Confirmed items stay visible if you reload while this server
            keeps running, <strong>do not update Lab Results, Medications, or other clinical modules</strong>, and{" "}
            <strong>are cleared when the server restarts</strong>.
          </p>
        </Alert>
      ) : null}

      <Alert variant="info" title="Review before saving — never auto-verified">
        <p className="text-[13px] leading-relaxed">
          Extracted items are staged strictly for your review.{" "}
          <strong>Extracted</strong> and <strong>Patient-Confirmed</strong>{" "}
          records always remain marked <strong>Unverified</strong> until
          clinically reviewed by an authorized clinician.{" "}
          {overview.storageMode === "migration_0012" ? (
            <span className="text-secondary">
              ({storageModeLabel(overview.storageMode)} •{" "}
              {overview.providerStatus.usesMockProviders
                ? "Local mock OCR provider active"
                : overview.providerStatus.activeExtractorLabel}
              )
            </span>
          ) : null}
        </p>
      </Alert>

      {feedback ? (
        <Alert variant={feedback.variant} title={feedback.title}>
          {feedback.message}
        </Alert>
      ) : null}

      {initialDocuments.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <EmptyState
              icon={<FileSearch className="h-6 w-6" aria-hidden="true" />}
              title="No uploaded medical documents yet"
              description="Upload a lab report, prescription, consultation note, or discharge summary in Medical Documents to extract structured records for review."
              action={
                <Link
                  href="/portal/documents"
                  className={buttonStyles({ variant: "primary", size: "md" })}
                >
                  <span>Upload a Medical Document</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Document Selector & Original Preview */}
          <div className="space-y-6 lg:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>Your Uploaded Documents</CardTitle>
                <CardDescription>
                  Select a document to scan or review extracted records.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 max-h-[340px] overflow-y-auto">
                {initialDocuments.map((doc) => {
                  const docJob =
                    overview.jobs.find((j) => j.document_id === doc.id) ?? null;
                  const docPending = overview.candidates.filter(
                    (c) =>
                      c.document_id === doc.id &&
                      c.review_status === "pending_review"
                  ).length;
                  const statusMeta = jobStatusBadge(docJob?.status ?? null);
                  const isSelected = doc.id === selectedDocId;

                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => void handleSelectDocument(doc.id)}
                      className={`w-full rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "border-brand bg-light-blue/70"
                          : "border-border-subtle bg-surface hover:bg-subtle"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[14px] font-semibold text-primary truncate">
                          {doc.title}
                        </p>
                        <Badge variant={statusMeta.variant} className="shrink-0">
                          {docPending > 0
                            ? `${docPending} To Review`
                            : statusMeta.label}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[12px] text-secondary truncate">
                        {formatDocumentCategory(doc.category)} •{" "}
                        {doc.original_filename}
                      </p>
                    </button>
                  );
                })}
              </CardContent>
            </Card>

            {selectedDoc ? (
              <Card>
                <CardHeader className="flex flex-row items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate">
                      Original Document Evidence
                    </CardTitle>
                    <CardDescription className="truncate">
                      {selectedDoc.original_filename}
                    </CardDescription>
                  </div>
                  {!previewAccess ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={loadingPreview}
                      onClick={() => void handleSelectDocument(selectedDoc.id)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Load Preview</span>
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent>
                  {previewAccess ? (
                    previewAccess.mimeType === "application/pdf" ? (
                      <iframe
                        src={previewAccess.signedUrl}
                        title={`Preview of ${selectedDoc.title}`}
                        className="h-[420px] w-full rounded-lg border border-border-subtle bg-surface"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={previewAccess.signedUrl}
                        alt={selectedDoc.title}
                        className="max-h-[420px] w-full rounded-lg border border-border-subtle object-contain bg-subtle"
                      />
                    )
                  ) : (
                    <div className="rounded-lg border border-dashed border-border-strong bg-subtle/50 p-6 text-center text-[13px] text-secondary">
                      Preview stays private until requested via short-lived
                      signed access. Click <strong>Load Preview</strong> above to
                      verify extracted values alongside your original document.
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : null}
          </div>

          {/* Right Column: Scan Controls & Candidate Review Queue */}
          <div className="space-y-6 lg:col-span-7">
            {selectedDoc ? (
              <Card>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <CardTitle>{selectedDoc.title}</CardTitle>
                    <CardDescription>
                      {latestJobForSelected
                        ? `Status: ${jobStatusBadge(latestJobForSelected.status).label} • Attempts: ${latestJobForSelected.attempt_count}/${latestJobForSelected.max_attempts}`
                        : "Ready to extract medical details for your review."}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {latestJobForSelected?.status === "failed" ||
                    latestJobForSelected?.status === "needs_manual_entry" ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={isScanning}
                        loadingText="Retrying..."
                        onClick={() => void handleScanDocument(true)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Retry Extraction</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={isScanning}
                        loadingText="Analyzing..."
                        disabled={latestJobForSelected?.status === "succeeded"}
                        onClick={() => void handleScanDocument(false)}
                      >
                        <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {latestJobForSelected?.status === "succeeded"
                            ? "Extraction Complete"
                            : "Extract for Review"}
                        </span>
                      </Button>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {latestJobForSelected?.last_error_message ? (
                    <Alert variant="caution" title="Processing notice">
                      {latestJobForSelected.last_error_message}
                    </Alert>
                  ) : null}

                  {candidatesForSelected.length === 0 ? (
                    <EmptyState
                      icon={
                        <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
                      }
                      title="No extracted records staged yet"
                      description='Click "Extract for Review" above to detect lab results, medications, measurements, visits, or conditions from this file.'
                    />
                  ) : (
                    <ul className="space-y-4">
                      {candidatesForSelected.map((cand) => {
                        const meta = CANDIDATE_TYPE_META[cand.candidate_type];
                        const Icon = meta.icon;
                        const isSandboxMode =
                          overview.storageMode !== "migration_0012";
                        const reviewBadge = candidateReviewBadge(
                          cand.review_status,
                          isSandboxMode
                        );
                        const isPending =
                          cand.review_status === "pending_review";
                        const isEditing = editingCandidateId === cand.id;
                        const isBusy = busyCandidateId === cand.id;
                        const requiresEdit = Boolean(cand.uncertainty_reason);

                        return (
                          <li
                            key={cand.id}
                            className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
                                  <Icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                                <div>
                                  <p className="text-[14px] font-semibold text-primary">
                                    {meta.label}
                                  </p>
                                  <p className="text-[11px] text-muted">
                                    {isSandboxMode
                                      ? `Target when migrated: ${meta.destinationLabel}`
                                      : `Destination: ${meta.destinationLabel}`}
                                    {cand.source_page_number
                                      ? ` • Page ${cand.source_page_number}`
                                      : ""}
                                    {" • "}Source doc: {selectedDoc.original_filename}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant={reviewBadge.variant}>
                                  {reviewBadge.label}
                                </Badge>
                                {(cand.review_status === "confirmed" ||
                                  cand.review_status ===
                                    "edited_and_confirmed") && (
                                  <Badge
                                    variant="caution"
                                    icon={
                                      <ShieldCheck
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                    }
                                  >
                                    Unverified
                                  </Badge>
                                )}
                              </div>
                            </div>

                            {cand.uncertainty_reason ? (
                              <Alert
                                variant="caution"
                                title="Review carefully before confirming"
                              >
                                <span className="flex items-start gap-1.5 text-[12px]">
                                  <AlertTriangle
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>{cand.uncertainty_reason}</span>
                                </span>
                              </Alert>
                            ) : null}

                            {cand.candidate_type === "medication" ? (
                              <p className="rounded-lg border border-blue-accent bg-light-blue/60 px-3 py-2 text-[12px] text-primary">
                                Safety note: Confirming a prescription stores it
                                as <strong>Prescribed (Imported, Unverified)</strong>{" "}
                                and is not treated as proof that you are actively
                                taking it.
                              </p>
                            ) : null}

                            {cand.candidate_type === "allergy" ? (
                              <p className="rounded-lg border border-error-border bg-error-bg/45 px-3 py-2 text-[12px] text-error-text">
                                Safety note: Allergy mentions are recorded as{" "}
                                <strong>Suspected Allergy</strong> unless
                                explicitly updated during review. Absence of a
                                mention never confirms No Known Allergies.
                              </p>
                            ) : null}

                            {isEditing ? (
                              <div className="rounded-lg border border-border-subtle bg-subtle/40 p-3 space-y-3">
                                {cand.candidate_type === "lab_result" ? (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Input
                                      value={readStr(draftPayload, "test_name")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          test_name: e.target.value,
                                        }))
                                      }
                                      placeholder="Test Name"
                                      aria-label="Test Name"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "numeric_value"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          numeric_value: e.target.value,
                                        }))
                                      }
                                      placeholder="Numeric Value"
                                      aria-label="Numeric Value"
                                    />
                                    <Input
                                      value={readStr(draftPayload, "unit")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          unit: e.target.value,
                                        }))
                                      }
                                      placeholder="Unit (e.g. g/dL, mg/dL)"
                                      aria-label="Unit"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "reference_range_text"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          reference_range_text: e.target.value,
                                        }))
                                      }
                                      placeholder="Reference Range (e.g. 70 - 99)"
                                      aria-label="Reference Range"
                                    />
                                    <Select
                                      value={
                                        readStr(draftPayload, "abnormal_flag") ||
                                        "not_specified"
                                      }
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          abnormal_flag: e.target.value,
                                        }))
                                      }
                                      aria-label="Abnormal Flag"
                                    >
                                      {LAB_ABNORMAL_FLAGS.map((flag) => (
                                        <option key={flag} value={flag}>
                                          Flag: {flag.replace(/_/g, " ")}
                                        </option>
                                      ))}
                                    </Select>
                                    <Input
                                      type="date"
                                      value={readStr(draftPayload, "test_date")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          test_date: e.target.value,
                                        }))
                                      }
                                      aria-label="Test Date"
                                    />
                                  </div>
                                ) : cand.candidate_type === "medication" ? (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "medication_name"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          medication_name: e.target.value,
                                        }))
                                      }
                                      placeholder="Medication Name"
                                      aria-label="Medication Name"
                                    />
                                    <Input
                                      value={readStr(draftPayload, "strength")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          strength: e.target.value,
                                        }))
                                      }
                                      placeholder="Strength (e.g. 500)"
                                      aria-label="Strength"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "strength_unit"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          strength_unit: e.target.value,
                                        }))
                                      }
                                      placeholder="Strength Unit (e.g. mg)"
                                      aria-label="Strength Unit"
                                    />
                                    <Input
                                      value={readStr(draftPayload, "frequency")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          frequency: e.target.value,
                                        }))
                                      }
                                      placeholder="Frequency"
                                      aria-label="Frequency"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "dosage_amount"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          dosage_amount: e.target.value,
                                        }))
                                      }
                                      placeholder="Dose Amount (e.g. 1)"
                                      aria-label="Dose Amount"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "dosage_unit"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          dosage_unit: e.target.value,
                                        }))
                                      }
                                      placeholder="Dose Unit (e.g. tablet)"
                                      aria-label="Dose Unit"
                                    />
                                  </div>
                                ) : cand.candidate_type === "document_metadata" ? (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Select
                                      value={readStr(draftPayload, "category") || selectedDoc.category}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          category: e.target.value,
                                        }))
                                      }
                                      aria-label="Document Category"
                                    >
                                      {DOCUMENT_CATEGORY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </Select>
                                    <Input
                                      type="date"
                                      value={readStr(
                                        draftPayload,
                                        "document_date"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          document_date: e.target.value,
                                        }))
                                      }
                                      aria-label="Document Date"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "issuing_organization"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          issuing_organization: e.target.value,
                                        }))
                                      }
                                      placeholder="Issuing Clinic / Lab / Hospital"
                                      aria-label="Issuing Organization"
                                    />
                                  </div>
                                ) : cand.candidate_type === "measurement" ? (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "numeric_value"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          numeric_value: e.target.value,
                                        }))
                                      }
                                      placeholder="Primary Value (e.g. Systolic 120)"
                                      aria-label="Primary Measurement Value"
                                    />
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "secondary_value"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          secondary_value: e.target.value,
                                        }))
                                      }
                                      placeholder="Secondary Value (e.g. Diastolic 80)"
                                      aria-label="Secondary Measurement Value"
                                    />
                                    <Input
                                      value={readStr(draftPayload, "unit")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          unit: e.target.value,
                                        }))
                                      }
                                      placeholder="Unit (e.g. mmHg, bpm, kg)"
                                      aria-label="Measurement Unit"
                                    />
                                    <Input
                                      type="date"
                                      value={readStr(
                                        draftPayload,
                                        "measured_at"
                                      ).slice(0, 10)}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          measured_at: e.target.value
                                            ? `${e.target.value}T09:00:00Z`
                                            : "",
                                        }))
                                      }
                                      aria-label="Measurement Date"
                                    />
                                  </div>
                                ) : cand.candidate_type === "allergy" ? (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Input
                                      value={readStr(
                                        draftPayload,
                                        "allergen_name"
                                      )}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          allergen_name: e.target.value,
                                        }))
                                      }
                                      placeholder="Substance / Allergen"
                                      aria-label="Allergen Name"
                                    />
                                    <Select
                                      value={
                                        readStr(draftPayload, "severity") ||
                                        "unknown"
                                      }
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          severity: e.target.value,
                                        }))
                                      }
                                      aria-label="Allergy Severity"
                                    >
                                      {ALLERGY_SEVERITIES.map((sev) => (
                                        <option key={sev} value={sev}>
                                          Severity: {sev.replace(/_/g, " ")}
                                        </option>
                                      ))}
                                    </Select>
                                    <Input
                                      value={readStr(draftPayload, "symptoms")}
                                      onChange={(e) =>
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          symptoms: e.target.value,
                                        }))
                                      }
                                      placeholder="Symptoms (e.g. Rash, Hives)"
                                      aria-label="Allergy Symptoms"
                                    />
                                  </div>
                                ) : (
                                  <div className="grid gap-3 sm:grid-cols-2">
                                    <Input
                                      value={
                                        readStr(draftPayload, "title") ||
                                        readStr(draftPayload, "condition_name")
                                      }
                                      onChange={(e) => {
                                        const targetKey =
                                          cand.candidate_type === "encounter"
                                            ? "title"
                                            : "condition_name";
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          [targetKey]: e.target.value,
                                        }));
                                      }}
                                      aria-label="Primary extracted value"
                                    />
                                    <Input
                                      type="date"
                                      value={
                                        readStr(
                                          draftPayload,
                                          "encounter_date"
                                        ) ||
                                        readStr(draftPayload, "diagnosis_date")
                                      }
                                      onChange={(e) => {
                                        const dateKey =
                                          cand.candidate_type === "encounter"
                                            ? "encounter_date"
                                            : "diagnosis_date";
                                        setDraftPayload((prev) => ({
                                          ...prev,
                                          [dateKey]: e.target.value,
                                        }));
                                      }}
                                      aria-label="Relevant date"
                                    />
                                    {cand.candidate_type === "encounter" ? (
                                      <Input
                                        value={readStr(
                                          draftPayload,
                                          "facility_name"
                                        )}
                                        onChange={(e) =>
                                          setDraftPayload((prev) => ({
                                            ...prev,
                                            facility_name: e.target.value,
                                          }))
                                        }
                                        placeholder="Clinic / Hospital Name"
                                        aria-label="Facility Name"
                                      />
                                    ) : (
                                      <Select
                                        value={
                                          readStr(draftPayload, "severity") ||
                                          "unknown"
                                        }
                                        onChange={(e) =>
                                          setDraftPayload((prev) => ({
                                            ...prev,
                                            severity: e.target.value,
                                          }))
                                        }
                                        aria-label="Condition Severity"
                                      >
                                        {CONDITION_SEVERITIES.map((sev) => (
                                          <option key={sev} value={sev}>
                                            Severity: {sev.replace(/_/g, " ")}
                                          </option>
                                        ))}
                                      </Select>
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    loading={isBusy}
                                    onClick={() =>
                                      void handleConfirmCandidate(cand, true)
                                    }
                                  >
                                    <CheckCircle2
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {isSandboxMode
                                        ? "Save Edited in Sandbox"
                                        : "Save Edited & Confirm"}
                                    </span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={isBusy}
                                    onClick={() => setEditingCandidateId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <CandidatePayloadSummary candidate={cand} />
                            )}

                            {cand.source_excerpt ? (
                              <blockquote className="rounded-lg border-l-2 border-blue-accent bg-subtle/50 px-3 py-1.5 text-[12px] text-secondary">
                                Source excerpt: &ldquo;{cand.source_excerpt}&rdquo;
                              </blockquote>
                            ) : null}

                            {(cand.review_status === "confirmed" ||
                              cand.review_status === "edited_and_confirmed") ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 px-3 py-2 text-[12px]">
                                <span className="text-secondary">
                                  {isSandboxMode
                                    ? `Sandbox confirmation only — NOT saved to ${meta.destinationLabel} in Supabase yet.`
                                    : `Linked to ${meta.destinationLabel} (Unverified)`}
                                </span>
                                {!isSandboxMode ? (
                                  <Link
                                    href={meta.destinationHref}
                                    className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                                  >
                                    <span>Open {meta.destinationLabel}</span>
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                  </Link>
                                ) : null}
                              </div>
                            ) : null}

                            {isPending && !isEditing ? (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                {!requiresEdit ? (
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    loading={isBusy}
                                    onClick={() =>
                                      void handleConfirmCandidate(cand, false)
                                    }
                                  >
                                    <CheckCircle2
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {isSandboxMode
                                        ? "Confirm in Sandbox"
                                        : "Confirm & Save"}
                                    </span>
                                  </Button>
                                ) : null}
                                <Button
                                  type="button"
                                  variant={requiresEdit ? "primary" : "secondary"}
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() => beginEditCandidate(cand)}
                                >
                                  <span>
                                    {requiresEdit
                                      ? "Review & Edit Before Confirming"
                                      : "Edit & Confirm"}
                                  </span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleDismissCandidate(
                                      cand,
                                      "duplicate_skipped"
                                    )
                                  }
                                >
                                  <span>Duplicate</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={isBusy}
                                  className="text-error-text hover:bg-error-bg/50"
                                  onClick={() =>
                                    void handleDismissCandidate(
                                      cand,
                                      "rejected"
                                    )
                                  }
                                >
                                  <XCircle
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Dismiss</span>
                                </Button>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
