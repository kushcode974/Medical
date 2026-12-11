"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  Clock,
  Download,
  ExternalLink,
  FileText,
  Lock,
  RefreshCw,
  X,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  ProvenanceBadges,
  Spinner,
} from "@/components/ui";
import { formatDocumentCategory, formatFileSize } from "@/lib/utils/format";
import type {
  MedicalDocumentSummary,
  SignedDocumentAccess,
} from "@/services/medical-documents.service";
import {
  formatShortDocumentType,
  type MappedLibraryError,
} from "./library-state";

interface DocumentPreviewModalProps {
  document: MedicalDocumentSummary;
  access: SignedDocumentAccess | null;
  remainingSeconds: number | null;
  isExpired: boolean;
  isLoading: boolean;
  previewImageError: boolean;
  error: MappedLibraryError | null;
  isDownloading: boolean;
  onClose: () => void;
  onRefreshLink: () => void;
  onDownload: () => void;
  onImageError: () => void;
}

export function DocumentPreviewModal({
  document: doc,
  access,
  remainingSeconds,
  isExpired,
  isLoading,
  previewImageError,
  error,
  isDownloading,
  onClose,
  onRefreshLink,
  onDownload,
  onImageError,
}: DocumentPreviewModalProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const isPdf = doc.mime_type === "application/pdf";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="document-preview-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-[0_10px_28px_rgba(0,31,42,0.12)]">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">
                {formatDocumentCategory(doc.category)}
              </Badge>
              <Badge variant="neutral">
                {formatShortDocumentType(doc.mime_type)} •{" "}
                {formatFileSize(doc.file_size)}
              </Badge>
              <Badge
                variant={isExpired ? "caution" : "verified"}
                icon={<Lock className="h-3 w-3" aria-hidden="true" />}
              >
                {isExpired ? "Link expired" : "Private signed preview"}
              </Badge>
            </div>
            <ProvenanceBadges
              source={doc.source}
              verificationStatus={doc.verification_status}
              verifiedAt={doc.verified_at}
            />
            <h2
              id="document-preview-title"
              className="text-[18px] font-semibold text-primary break-words"
            >
              {doc.title}
            </h2>
            <p className="text-[13px] text-secondary break-all">
              {doc.original_filename}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={isLoading}
              loadingText="Refreshing..."
              onClick={onRefreshLink}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh Link</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={isDownloading}
              loadingText="Preparing..."
              onClick={onDownload}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Close document preview"
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Close</span>
            </Button>
          </div>
        </div>

        {/* Expiration Info Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-subtle/50 px-5 py-2.5 text-[12px] text-secondary">
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            {isExpired ? (
              <span>
                Your temporary preview link expired for security. Refresh link
                to continue viewing.
              </span>
            ) : remainingSeconds !== null ? (
              <span>
                Temporary access expires automatically in {remainingSeconds}s.
                Links are never stored or shared publicly.
              </span>
            ) : (
              <span>Requesting authorized private link...</span>
            )}
          </span>

          {access && !isExpired ? (
            <a
              href={access.signedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand hover:underline underline-offset-2"
            >
              <span>Open in new tab</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-subtle/35 p-5">
          {isLoading ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
              <Spinner size="md" label="Loading secure document preview" />
              <p className="text-[14px] text-secondary">
                Verifying ownership and generating a short-lived preview link...
              </p>
            </div>
          ) : error ? (
            <div className="mx-auto max-w-lg py-10 space-y-4">
              <Alert variant="error" title={error.title}>
                <div className="space-y-3">
                  <p>{error.message}</p>
                  <div className="flex flex-wrap gap-2">
                    {error.isAuthExpired ? (
                      <Link
                        href="/login?next=%2Fportal%2Fdocuments"
                        className="inline-flex items-center rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-primary hover:bg-subtle"
                      >
                        Sign in again
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={onRefreshLink}
                      >
                        Try Again
                      </Button>
                    )}
                  </div>
                </div>
              </Alert>
            </div>
          ) : isExpired ? (
            <div className="mx-auto max-w-lg py-10 space-y-4 text-center">
              <Alert variant="caution" title="Temporary preview link expired">
                For your privacy, signed preview links expire after a short
                window. Generate a new temporary link to resume viewing.
              </Alert>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={onRefreshLink}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Refresh Preview Link</span>
              </Button>
            </div>
          ) : !access ? (
            <div className="flex min-h-[260px] items-center justify-center text-[14px] text-secondary">
              Preview link is unavailable. Try refreshing the link above.
            </div>
          ) : isPdf ? (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
                <iframe
                  src={access.signedUrl}
                  title={`Preview of ${doc.title}`}
                  className="h-[62vh] w-full border-0"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-4 py-3 text-[13px] text-secondary">
                <span className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-brand" aria-hidden="true" />
                  If your browser cannot render PDFs inline, download or open it
                  in a new tab.
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href={access.signedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-3 py-1.5 font-medium text-primary hover:bg-subtle"
                  >
                    <span>Open PDF</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onDownload}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download PDF</span>
                  </Button>
                </div>
              </div>
            </div>
          ) : previewImageError ? (
            <div className="mx-auto max-w-lg py-10 space-y-4 text-center">
              <Alert
                variant="error"
                title="Unable to display image preview"
              >
                The temporary preview link may have expired or could not be
                loaded by your browser. Refresh the link or download the file
                directly.
              </Alert>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={onRefreshLink}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Refresh Preview Link</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onDownload}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg border border-border-subtle bg-surface p-4">
              {/* Signed Storage URLs are short-lived and dynamic, so direct img rendering preserves aspect ratio without Next image caching. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={access.signedUrl}
                alt={doc.title}
                onError={onImageError}
                className="max-h-[68vh] w-auto max-w-full rounded-md object-contain"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
