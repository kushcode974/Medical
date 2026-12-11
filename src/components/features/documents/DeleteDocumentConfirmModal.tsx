"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { Alert, Badge, Button } from "@/components/ui";
import { formatDocumentCategory, formatFileSize } from "@/lib/utils/format";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import {
  formatShortDocumentType,
  mapLibraryActionError,
  type MappedLibraryError,
} from "./library-state";

interface DeleteDocumentConfirmModalProps {
  document: MedicalDocumentSummary;
  onCancel: () => void;
  onConfirmDelete: (
    doc: MedicalDocumentSummary
  ) => Promise<
    | { ok: true }
    | { ok: false; error: MappedLibraryError }
  >;
}

export function DeleteDocumentConfirmModal({
  document: doc,
  onCancel,
  onConfirmDelete,
}: DeleteDocumentConfirmModalProps) {
  const isSubmittingRef = useRef(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<MappedLibraryError | null>(
    null
  );

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isDeleting && !isSubmittingRef.current) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, onCancel]);

  async function handleConfirm() {
    if (isSubmittingRef.current || isDeleting) {
      return;
    }

    isSubmittingRef.current = true;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const outcome = await onConfirmDelete(doc);
      if (!outcome.ok && !outcome.error.partialFailure) {
        setDeleteError(outcome.error);
      }
    } catch {
      setDeleteError(mapLibraryActionError({}));
    } finally {
      isSubmittingRef.current = false;
      setIsDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-document-dialog-title"
      aria-describedby="delete-document-dialog-description"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-border-strong bg-surface shadow-[0_10px_28px_rgba(0,31,42,0.12)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-error-border bg-error-bg text-error-text">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2
              id="delete-document-dialog-title"
              className="text-[18px] font-semibold text-primary"
            >
              Delete this document?
            </h2>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isDeleting}
            aria-label="Cancel deletion"
            onClick={onCancel}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-5">
          <p
            id="delete-document-dialog-description"
            className="text-[14px] leading-relaxed text-secondary"
          >
            This document will be permanently removed from your MedPass records.
            This action cannot be undone.
          </p>

          {/* Target Document Identity (no UUIDs or storage paths) */}
          <div className="rounded-lg border border-border-subtle bg-subtle/55 p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">
                {formatDocumentCategory(doc.category)}
              </Badge>
              <Badge variant="neutral">
                {formatShortDocumentType(doc.mime_type)} •{" "}
                {formatFileSize(doc.file_size)}
              </Badge>
            </div>
            <div>
              <p className="text-[15px] font-semibold text-primary break-words">
                {doc.title}
              </p>
              <p className="mt-0.5 text-[13px] text-secondary break-all">
                File: {doc.original_filename}
              </p>
            </div>
          </div>

          {deleteError ? (
            <Alert variant="error" title={deleteError.title}>
              <div className="space-y-2">
                <p>{deleteError.message}</p>
                {deleteError.isAuthExpired ? (
                  <Link
                    href="/login?next=%2Fportal%2Fdocuments"
                    className="inline-flex items-center rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-primary hover:bg-subtle"
                  >
                    Sign in again
                  </Link>
                ) : null}
              </div>
            </Alert>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-subtle bg-subtle/35 px-5 py-4">
          <Button
            type="button"
            variant="secondary"
            disabled={isDeleting}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            loading={isDeleting}
            loadingText="Deleting..."
            disabled={isDeleting}
            onClick={() => void handleConfirm()}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Permanently Delete</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
