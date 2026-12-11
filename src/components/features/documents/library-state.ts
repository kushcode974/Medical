import {
  normalizeRecordSource,
  PATIENT_SELECTABLE_RECORD_SOURCES,
} from "@/lib/provenance/provenance";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  DOCUMENT_CATEGORY_OPTIONS,
  SUPPORTED_DOCUMENT_FORMATS,
  updateDocumentMetadataSchema,
  type DocumentCategoryGroup,
  type DocumentSortOption,
} from "@/lib/validations/documents";
import type {
  DocumentErrorCode,
  MedicalDocumentSummary,
} from "@/services/medical-documents.service";
import type {
  DocumentCategory,
  DocumentMimeType,
  PatientSelectableRecordSource,
} from "@/types/database";
import type { UploadFormValues } from "./upload-state";

export const DOCUMENT_LIBRARY_PAGE_SIZE = 10;

const DOCUMENT_CATEGORY_GROUP_ORDER: readonly DocumentCategoryGroup[] = [
  "Medical Reports",
  "Prescriptions",
  "Clinical Records",
  "Personal Medical Records",
  "Other",
];

export const GROUPED_DOCUMENT_CATEGORY_OPTIONS: ReadonlyArray<{
  group: DocumentCategoryGroup;
  options: ReadonlyArray<(typeof DOCUMENT_CATEGORY_OPTIONS)[number]>;
}> = DOCUMENT_CATEGORY_GROUP_ORDER.map((group) => ({
  group,
  options: DOCUMENT_CATEGORY_OPTIONS.filter((opt) => opt.group === group),
})).filter((section) => section.options.length > 0);

export const DOCUMENT_SORT_SELECT_OPTIONS: ReadonlyArray<{
  value: DocumentSortOption;
  label: string;
}> = [
  { value: "uploaded_desc", label: "Recently uploaded" },
  { value: "uploaded_asc", label: "Oldest uploaded" },
  { value: "document_date_desc", label: "Document date — newest first" },
  { value: "title_asc", label: "Title — alphabetical" },
];

export type EmptyLibraryStateKind =
  | "has_results"
  | "no_documents"
  | "no_search_results"
  | "no_category_results";

export function getEmptyLibraryStateKind(params: {
  itemCount: number;
  query: string;
  category: DocumentCategory | "all";
}): EmptyLibraryStateKind {
  if (params.itemCount > 0) {
    return "has_results";
  }
  if (params.query.trim().length > 0) {
    return "no_search_results";
  }
  if (params.category !== "all") {
    return "no_category_results";
  }
  return "no_documents";
}

export function getTotalPages(totalCount: number, pageSize: number): number {
  if (totalCount <= 0 || pageSize <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(totalCount / pageSize));
}

export function getResultRange(
  page: number,
  pageSize: number,
  totalCount: number
): { start: number; end: number } {
  if (totalCount <= 0) {
    return { start: 0, end: 0 };
  }
  const safePage = Math.max(1, page);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalCount, safePage * pageSize);
  return { start, end };
}

export function computePostDeletePagination(params: {
  currentPage: number;
  totalCount: number;
  pageSize: number;
}): { nextTotalCount: number; nextPage: number } {
  const nextTotalCount = Math.max(0, params.totalCount - 1);
  const nextTotalPages = getTotalPages(nextTotalCount, params.pageSize);
  const nextPage = Math.max(1, Math.min(params.currentPage, nextTotalPages));
  return { nextTotalCount, nextPage };
}

export function formatShortDocumentType(mimeType: DocumentMimeType): string {
  return SUPPORTED_DOCUMENT_FORMATS[mimeType]?.label ?? "Document";
}

export function prefillEditFormValues(
  doc: MedicalDocumentSummary
): UploadFormValues {
  const normalized = normalizeRecordSource(doc.source);
  const selectable = PATIENT_SELECTABLE_RECORD_SOURCES.includes(
    normalized as PatientSelectableRecordSource
  )
    ? (normalized as PatientSelectableRecordSource)
    : "unknown";

  return {
    title: doc.title,
    category: doc.category,
    source: selectable,
    documentDate: doc.document_date ?? "",
    issuingOrganization: doc.issuing_organization ?? "",
    issuingAuthority: doc.issuing_authority ?? "",
    description: doc.description ?? "",
    relatedConditionId: doc.related_condition_id ?? "",
    relatedAllergyId: doc.related_allergy_id ?? "",
    relatedMedicationId: doc.related_medication_id ?? "",
    relatedEncounterId: doc.related_encounter_id ?? "",
    ...(doc.related_lab_result_id
      ? { relatedLabResultId: doc.related_lab_result_id }
      : {}),
    ...(doc.related_measurement_id
      ? { relatedMeasurementId: doc.related_measurement_id }
      : {}),
  };
}

export function validateEditMetadataValues(values: UploadFormValues): {
  valid: boolean;
  fieldErrors: Record<string, string>;
} {
  const parsed = updateDocumentMetadataSchema.safeParse({
    title: values.title,
    category: values.category,
    source: values.source,
    documentDate: values.documentDate,
    issuingOrganization: values.issuingOrganization,
    issuingAuthority: values.issuingAuthority,
    description: values.description,
    relatedConditionId: values.relatedConditionId,
    relatedAllergyId: values.relatedAllergyId,
    relatedMedicationId: values.relatedMedicationId,
    relatedEncounterId: values.relatedEncounterId ?? "",
    relatedLabResultId: values.relatedLabResultId ?? "",
    relatedMeasurementId: values.relatedMeasurementId ?? "",
  });

  if (parsed.success) {
    return { valid: true, fieldErrors: {} };
  }

  return {
    valid: false,
    fieldErrors: extractFieldErrors(parsed.error),
  };
}

export interface MappedLibraryError {
  title: string;
  message: string;
  isAuthExpired: boolean;
  partialFailure: boolean;
  fieldErrors: Record<string, string>;
}

export function mapLibraryActionError(input: {
  code?: DocumentErrorCode;
  message?: string;
  partialFailure?: boolean;
  fieldErrors?: Record<string, string>;
}): MappedLibraryError {
  const fieldErrors = input.fieldErrors ?? {};

  switch (input.code) {
    case "authentication_failure":
      return {
        title: "Session expired",
        message:
          "Your MedPass sign-in session has expired or needs verification. Sign in again to manage your documents.",
        isAuthExpired: true,
        partialFailure: false,
        fieldErrors,
      };
    case "ownership_failure":
      return {
        title: "Document unavailable",
        message:
          input.message ??
          "This document could not be found under your verified MedPass account.",
        isAuthExpired: false,
        partialFailure: false,
        fieldErrors,
      };
    case "signed_url_failure":
      return {
        title: "Temporary link unavailable",
        message:
          "We could not create a temporary secure link for this document right now. Please try again.",
        isAuthExpired: false,
        partialFailure: false,
        fieldErrors,
      };
    case "patient_profile_not_found":
      return {
        title: "Patient profile required",
        message:
          "We could not locate your patient profile. Please review Personal Health Profile before accessing documents.",
        isAuthExpired: false,
        partialFailure: false,
        fieldErrors,
      };
    case "invalid_metadata":
      return {
        title: "Please review your changes",
        message:
          input.message ??
          "Some document details need correction before saving.",
        isAuthExpired: false,
        partialFailure: false,
        fieldErrors,
      };
    case "storage_deletion_failure":
      return {
        title: "Could not remove stored file",
        message:
          "We could not delete the underlying document file from private storage. Your document record has been preserved so you can safely retry.",
        isAuthExpired: false,
        partialFailure: false,
        fieldErrors,
      };
    case "metadata_deletion_failure":
      return {
        title: "Document partially removed",
        message:
          "The stored document file was permanently removed and is no longer available, but its record entry could not be cleared from your library. Refresh the page or contact support for safe reconciliation.",
        isAuthExpired: false,
        partialFailure: Boolean(input.partialFailure ?? true),
        fieldErrors,
      };
    default:
      return {
        title: "Action could not be completed",
        message:
          "Unable to reach your private document vault right now. Please check your connection and try again.",
        isAuthExpired: false,
        partialFailure: false,
        fieldErrors,
      };
  }
}
