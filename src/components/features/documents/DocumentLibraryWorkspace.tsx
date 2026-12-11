"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Eye,
  FileImage,
  FileText,
  Filter,
  FolderSearch,
  GitBranch,
  History,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Pencil,
  Search,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  deleteDocumentAction,
  getDocumentDownloadUrlAction,
  getDocumentPreviewUrlAction,
  getDocumentVaultEnhancementsAction,
  listDocumentsAction,
  updateDocumentMetadataAction,
} from "@/app/(portal)/portal/documents/actions";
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
  ProvenanceBadges,
  Select,
  Spinner,
} from "@/components/ui";
import { cn } from "@/lib/utils/cn";
import {
  formatDateValue,
  formatDocumentCategory,
  formatFileSize,
  formatMeasurementType,
} from "@/lib/utils/format";
import {
  type DocumentSortOption,
} from "@/lib/validations/documents";
import type {
  DocumentVaultEnhancementsData,
  ListMedicalDocumentsResult,
  MedicalDocumentSummary,
  SignedDocumentAccess,
} from "@/services/medical-documents.service";
import type {
  DocumentCategory,
  DocumentLinkTargetType,
  DocumentMimeType,
  MeasurementType,
} from "@/types/database";
import { DeleteDocumentConfirmModal } from "./DeleteDocumentConfirmModal";
import {
  DocumentLinksAndVersionsModal,
  type VaultTargetRecordMaps,
} from "./DocumentLinksAndVersionsPanel";
import { DocumentPreviewModal } from "./DocumentPreviewModal";
import { DocumentUploadExperience } from "./DocumentUploadExperience";
import { EditDocumentMetadataModal } from "./EditDocumentMetadataModal";
import {
  DOCUMENT_LIBRARY_PAGE_SIZE,
  DOCUMENT_SORT_SELECT_OPTIONS,
  GROUPED_DOCUMENT_CATEGORY_OPTIONS,
  computePostDeletePagination,
  formatShortDocumentType,
  getEmptyLibraryStateKind,
  getResultRange,
  getTotalPages,
  mapLibraryActionError,
  type MappedLibraryError,
} from "./library-state";
import type {
  PatientAllergyOption,
  PatientConditionOption,
  PatientEncounterOption,
  PatientLabResultOption,
  PatientMeasurementOption,
  PatientMedicationOption,
  UploadFormValues,
} from "./upload-state";

interface DocumentLibraryWorkspaceProps {
  initialDocuments: ListMedicalDocumentsResult;
  conditions: PatientConditionOption[];
  allergies?: PatientAllergyOption[];
  medications?: PatientMedicationOption[];
  encounters?: PatientEncounterOption[];
  labResults?: PatientLabResultOption[];
  measurements?: PatientMeasurementOption[];
  initialEnhancements?: DocumentVaultEnhancementsData;
  initialEncounterId?: string;
  initialMedicationId?: string;
  initialLabResultId?: string;
  initialMeasurementId?: string;
  initialPreviewDoc?: MedicalDocumentSummary | null;
  initialPreviewAccess?: SignedDocumentAccess | null;
}

function DocumentFormatIcon({ mimeType }: { mimeType: MedicalDocumentSummary["mime_type"] }) {
  if (mimeType === "application/pdf") {
    return <FileText className="h-5 w-5 text-brand" aria-hidden="true" />;
  }
  return <FileImage className="h-5 w-5 text-brand" aria-hidden="true" />;
}

export function DocumentLibraryWorkspace({
  initialDocuments,
  conditions,
  allergies = [],
  medications = [],
  encounters = [],
  labResults = [],
  measurements = [],
  initialEnhancements = {
    linksByDocument: {},
    versionsByDocument: {},
    enhancedTablesAvailable: { links: false, versions: false },
  },
  initialEncounterId,
  initialMedicationId,
  initialLabResultId,
  initialMeasurementId,
  initialPreviewDoc = null,
  initialPreviewAccess = null,
}: DocumentLibraryWorkspaceProps) {
  const router = useRouter();
  const uploadSectionRef = useRef<HTMLElement | null>(null);
  const queryRequestIdRef = useRef(0);
  const hasMountedRef = useRef(false);

  // Library query & results state
  const [documents, setDocuments] = useState<MedicalDocumentSummary[]>(
    initialDocuments.items
  );
  const [totalCount, setTotalCount] = useState<number>(
    initialDocuments.totalCount
  );
  const [vaultTotalCount, setVaultTotalCount] = useState<number>(
    initialDocuments.totalCount
  );
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<
    DocumentCategory | "all"
  >("all");
  const [sortBy, setSortBy] = useState<DocumentSortOption>("uploaded_desc");
  const [mimeTypeFilter, setMimeTypeFilter] = useState<DocumentMimeType | "all">(
    "all"
  );
  const [relatedEncounterFilter, setRelatedEncounterFilter] = useState("");
  const [relatedModuleFilter, setRelatedModuleFilter] = useState<
    DocumentLinkTargetType | "all"
  >("all");
  const [uploadedAfter, setUploadedAfter] = useState("");
  const [uploadedBefore, setUploadedBefore] = useState("");
  const [documentDateAfter, setDocumentDateAfter] = useState("");
  const [documentDateBefore, setDocumentDateBefore] = useState("");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [enhancements, setEnhancements] =
    useState<DocumentVaultEnhancementsData>(initialEnhancements);
  const [linksVersionsTarget, setLinksVersionsTarget] = useState<{
    doc: MedicalDocumentSummary;
    tab: "links" | "versions";
  } | null>(null);

  const [page, setPage] = useState<number>(initialDocuments.page);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<MappedLibraryError | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    variant: "verified" | "caution" | "error";
    title: string;
    message: string;
    isAuthExpired?: boolean;
  } | null>(null);

  // Upload section visibility (defaults open when patient has 0 documents or deep-linked from another module)
  const [isUploadExpanded, setIsUploadExpanded] = useState(
    initialDocuments.totalCount === 0 ||
      Boolean(initialEncounterId) ||
      Boolean(initialMedicationId) ||
      Boolean(initialLabResultId) ||
      Boolean(initialMeasurementId)
  );

  // Preview state
  const [previewDoc, setPreviewDoc] = useState<MedicalDocumentSummary | null>(
    initialPreviewDoc
  );
  const [previewAccess, setPreviewAccess] =
    useState<SignedDocumentAccess | null>(initialPreviewAccess);
  const [previewRemainingSeconds, setPreviewRemainingSeconds] = useState<
    number | null
  >(initialPreviewAccess ? initialPreviewAccess.expiresInSeconds : null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewImageError, setPreviewImageError] = useState(false);
  const [previewError, setPreviewError] = useState<MappedLibraryError | null>(
    null
  );

  const previewExpired =
    previewRemainingSeconds !== null && previewRemainingSeconds <= 0;

  // Download state
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  // Edit metadata & deletion modal state
  const [editingDoc, setEditingDoc] = useState<MedicalDocumentSummary | null>(
    null
  );
  const [deletingDoc, setDeletingDoc] = useState<MedicalDocumentSummary | null>(
    null
  );
  const [partiallyDeletedDocIds, setPartiallyDeletedDocIds] = useState<
    Set<string>
  >(() => new Set());

  const conditionNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conditions) {
      map.set(c.id, c.conditionName);
    }
    return map;
  }, [conditions]);

  const allergyNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of allergies) {
      map.set(a.id, a.allergenName);
    }
    return map;
  }, [allergies]);

  const medicationNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of medications) {
      map.set(m.id, m.medicationName);
    }
    return map;
  }, [medications]);

  const encounterTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const enc of encounters) {
      map.set(enc.id, enc.title);
    }
    return map;
  }, [encounters]);

  const labResultLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of labResults) {
      map.set(item.id, item.testName);
    }
    return map;
  }, [labResults]);

  const measurementLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of measurements) {
      map.set(
        item.id,
        formatMeasurementType(item.measurementType as MeasurementType)
      );
    }
    return map;
  }, [measurements]);

  const vaultRecordMaps = useMemo<VaultTargetRecordMaps>(
    () => ({
      conditions,
      allergies,
      medications,
      encounters,
      labResults,
      measurements,
    }),
    [conditions, allergies, medications, encounters, labResults, measurements]
  );

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (mimeTypeFilter !== "all") count += 1;
    if (relatedEncounterFilter) count += 1;
    if (relatedModuleFilter !== "all") count += 1;
    if (uploadedAfter) count += 1;
    if (uploadedBefore) count += 1;
    if (documentDateAfter) count += 1;
    if (documentDateBefore) count += 1;
    return count;
  }, [
    mimeTypeFilter,
    relatedEncounterFilter,
    relatedModuleFilter,
    uploadedAfter,
    uploadedBefore,
    documentDateAfter,
    documentDateBefore,
  ]);

  const vaultOverviewStats = useMemo(() => {
    const distinctCategories = new Set(documents.map((doc) => doc.category)).size;
    let multiVersionCount = 0;
    for (const versions of Object.values(enhancements.versionsByDocument)) {
      if (versions.length > 1) {
        multiVersionCount += 1;
      }
    }
    const linkedDocIds = new Set<string>();
    for (const doc of documents) {
      if (
        doc.related_condition_id ||
        doc.related_allergy_id ||
        doc.related_medication_id ||
        doc.related_encounter_id ||
        doc.related_lab_result_id ||
        doc.related_measurement_id
      ) {
        linkedDocIds.add(doc.id);
      }
    }
    for (const [docId, links] of Object.entries(enhancements.linksByDocument)) {
      if (links.length > 0) {
        linkedDocIds.add(docId);
      }
    }
    return {
      distinctCategories,
      multiVersionCount,
      linkedDocumentsCount: linkedDocIds.size,
      latestUploadLabel:
        documents[0]?.created_at
          ? formatDateValue(documents[0].created_at)
          : "No uploads yet",
    };
  }, [documents, enhancements]);

  // Debounce free-text search and reset page to 1 when search changes
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery((prev) => {
        if (prev !== searchInput) {
          setPage(1);
        }
        return searchInput;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  async function refreshEnhancements() {
    try {
      const res = await getDocumentVaultEnhancementsAction();
      if (res.ok) {
        setEnhancements(res.data);
      }
    } catch {
      // Non-fatal enhancement refresh
    }
  }

  async function fetchLibraryPage(params: {
    query: string;
    category: DocumentCategory | "all";
    sortBy: DocumentSortOption;
    page: number;
    mimeType?: DocumentMimeType | "all";
    relatedEncounterId?: string;
    relatedModule?: DocumentLinkTargetType | "all";
    uploadedAfter?: string;
    uploadedBefore?: string;
    documentDateAfter?: string;
    documentDateBefore?: string;
  }) {
    const reqId = ++queryRequestIdRef.current;
    setIsLoadingList(true);
    setListError(null);

    try {
      const result = await listDocumentsAction({
        query: params.query,
        category: params.category,
        sortBy: params.sortBy,
        page: params.page,
        pageSize: DOCUMENT_LIBRARY_PAGE_SIZE,
        ...(params.mimeType && params.mimeType !== "all"
          ? { mimeType: params.mimeType }
          : {}),
        ...(params.relatedEncounterId
          ? { relatedEncounterId: params.relatedEncounterId }
          : {}),
        ...(params.relatedModule && params.relatedModule !== "all"
          ? { relatedModule: params.relatedModule }
          : {}),
        ...(params.uploadedAfter ? { uploadedAfter: params.uploadedAfter } : {}),
        ...(params.uploadedBefore ? { uploadedBefore: params.uploadedBefore } : {}),
        ...(params.documentDateAfter
          ? { documentDateAfter: params.documentDateAfter }
          : {}),
        ...(params.documentDateBefore
          ? { documentDateBefore: params.documentDateBefore }
          : {}),
      });

      if (reqId !== queryRequestIdRef.current) {
        return;
      }

      if (!result.ok) {
        setListError(
          mapLibraryActionError({
            code: result.error.code,
            message: result.error.message,
            fieldErrors: result.error.fieldErrors,
          })
        );
        return;
      }

      setDocuments(result.data.items);
      setTotalCount(result.data.totalCount);
      if (
        params.query.trim() === "" &&
        params.category === "all" &&
        (!params.mimeType || params.mimeType === "all") &&
        !params.relatedEncounterId &&
        (!params.relatedModule || params.relatedModule === "all") &&
        !params.uploadedAfter &&
        !params.uploadedBefore &&
        !params.documentDateAfter &&
        !params.documentDateBefore
      ) {
        setVaultTotalCount(result.data.totalCount);
      }
    } catch {
      if (reqId !== queryRequestIdRef.current) {
        return;
      }
      setListError(mapLibraryActionError({}));
    } finally {
      if (reqId === queryRequestIdRef.current) {
        setIsLoadingList(false);
      }
    }
  }

  // Trigger query whenever filter/sort/page changes after initial SSR render
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    void fetchLibraryPage({
      query: debouncedQuery,
      category: categoryFilter,
      sortBy,
      page,
      mimeType: mimeTypeFilter,
      relatedEncounterId: relatedEncounterFilter,
      relatedModule: relatedModuleFilter,
      uploadedAfter,
      uploadedBefore,
      documentDateAfter,
      documentDateBefore,
    });
  }, [
    debouncedQuery,
    categoryFilter,
    sortBy,
    page,
    mimeTypeFilter,
    relatedEncounterFilter,
    relatedModuleFilter,
    uploadedAfter,
    uploadedBefore,
    documentDateAfter,
    documentDateBefore,
  ]);

  // Track short-lived signed preview URL expiration while preview modal is open
  useEffect(() => {
    if (!previewDoc || !previewAccess) {
      return;
    }

    const interval = setInterval(() => {
      setPreviewRemainingSeconds((prev) => {
        if (prev === null || prev <= 0) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [previewDoc, previewAccess]);

  function openUploadSection() {
    setIsUploadExpanded(true);
    requestAnimationFrame(() => {
      uploadSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  function handleCategoryChange(nextCategory: DocumentCategory | "all") {
    setCategoryFilter(nextCategory);
    setPage(1);
  }

  function handleSortChange(nextSort: DocumentSortOption) {
    setSortBy(nextSort);
    setPage(1);
  }

  function resetSearchAndFilters() {
    setSearchInput("");
    setDebouncedQuery("");
    setCategoryFilter("all");
    setSortBy("uploaded_desc");
    setMimeTypeFilter("all");
    setRelatedEncounterFilter("");
    setRelatedModuleFilter("all");
    setUploadedAfter("");
    setUploadedBefore("");
    setDocumentDateAfter("");
    setDocumentDateBefore("");
    setPage(1);
  }

  function handleUploadSuccess() {
    setVaultTotalCount((prev) => prev + 1);
    setPage(1);
    void refreshEnhancements();
    void fetchLibraryPage({
      query: debouncedQuery,
      category: categoryFilter,
      sortBy,
      page: 1,
      mimeType: mimeTypeFilter,
      relatedEncounterId: relatedEncounterFilter,
      relatedModule: relatedModuleFilter,
      uploadedAfter,
      uploadedBefore,
      documentDateAfter,
      documentDateBefore,
    });
  }

  async function requestPreviewForDocument(doc: MedicalDocumentSummary) {
    setPreviewDoc(doc);
    setPreviewAccess(null);
    setPreviewRemainingSeconds(null);
    setPreviewImageError(false);
    setPreviewError(null);
    setIsLoadingPreview(true);

    try {
      const result = await getDocumentPreviewUrlAction(doc.id);
      if (!result.ok) {
        setPreviewError(
          mapLibraryActionError({
            code: result.error.code,
            message: result.error.message,
          })
        );
        return;
      }

      setPreviewAccess(result.data);
      setPreviewRemainingSeconds(result.data.expiresInSeconds);
    } catch {
      setPreviewError(mapLibraryActionError({}));
    } finally {
      setIsLoadingPreview(false);
    }
  }

  async function handleDownloadDocument(doc: MedicalDocumentSummary) {
    if (downloadingDocId === doc.id) {
      return;
    }

    setDownloadingDocId(doc.id);
    setActionFeedback(null);

    try {
      const result = await getDocumentDownloadUrlAction(doc.id);
      if (!result.ok) {
        const mapped = mapLibraryActionError({
          code: result.error.code,
          message: result.error.message,
        });
        setActionFeedback({
          variant: "error",
          title: mapped.title,
          message: mapped.message,
          isAuthExpired: mapped.isAuthExpired,
        });
        return;
      }

      const anchor = window.document.createElement("a");
      anchor.href = result.data.signedUrl;
      anchor.download = result.data.originalFilename;
      anchor.rel = "noopener noreferrer";
      window.document.body.appendChild(anchor);
      anchor.click();
      window.document.body.removeChild(anchor);
    } catch {
      const mapped = mapLibraryActionError({});
      setActionFeedback({
        variant: "error",
        title: mapped.title,
        message: mapped.message,
      });
    } finally {
      setDownloadingDocId(null);
    }
  }

  async function handleSaveMetadataEdit(
    documentId: string,
    values: UploadFormValues
  ): Promise<
    | { ok: true; data: MedicalDocumentSummary }
    | { ok: false; error: MappedLibraryError }
  > {
    const result = await updateDocumentMetadataAction(documentId, {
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

    if (!result.ok) {
      return {
        ok: false,
        error: mapLibraryActionError({
          code: result.error.code,
          message: result.error.message,
          fieldErrors: result.error.fieldErrors,
        }),
      };
    }

    const updatedDoc = result.data;
    setDocuments((prev) =>
      prev.map((item) => (item.id === updatedDoc.id ? updatedDoc : item))
    );
    if (previewDoc?.id === updatedDoc.id) {
      setPreviewDoc(updatedDoc);
    }
    setEditingDoc(null);
    setActionFeedback({
      variant: "verified",
      title: "Document details updated",
      message: `Saved updated information for "${updatedDoc.title}".`,
    });
    router.refresh();
    void refreshEnhancements();
    void fetchLibraryPage({
      query: debouncedQuery,
      category: categoryFilter,
      sortBy,
      page,
      mimeType: mimeTypeFilter,
      relatedEncounterId: relatedEncounterFilter,
      relatedModule: relatedModuleFilter,
      uploadedAfter,
      uploadedBefore,
      documentDateAfter,
      documentDateBefore,
    });

    return { ok: true, data: updatedDoc };
  }

  async function handleConfirmDeleteDocument(
    doc: MedicalDocumentSummary
  ): Promise<{ ok: true } | { ok: false; error: MappedLibraryError }> {
    const result = await deleteDocumentAction(doc.id);

    if (!result.ok) {
      const mapped = mapLibraryActionError({
        code: result.error.code,
        message: result.error.message,
        partialFailure: result.error.partialFailure,
      });

      if (mapped.partialFailure) {
        setPartiallyDeletedDocIds((prev) => {
          const next = new Set(prev);
          next.add(doc.id);
          return next;
        });
        setDeletingDoc(null);
        if (previewDoc?.id === doc.id) {
          setPreviewDoc(null);
          setPreviewAccess(null);
        }
        setActionFeedback({
          variant: "caution",
          title: mapped.title,
          message: `"${doc.title}": ${mapped.message}`,
        });
      }

      return { ok: false, error: mapped };
    }

    // Confirmed complete deletion (Storage + metadata)
    setDeletingDoc(null);
    if (previewDoc?.id === doc.id) {
      setPreviewDoc(null);
      setPreviewAccess(null);
    }
    if (editingDoc?.id === doc.id) {
      setEditingDoc(null);
    }

    const { nextTotalCount, nextPage } = computePostDeletePagination({
      currentPage: page,
      totalCount,
      pageSize: DOCUMENT_LIBRARY_PAGE_SIZE,
    });

    setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
    setTotalCount(nextTotalCount);
    setVaultTotalCount((prev) => Math.max(0, prev - 1));
    setActionFeedback({
      variant: "verified",
      title: "Document permanently deleted",
      message: `"${doc.title}" has been permanently removed from your MedPass records.`,
    });

    router.refresh();
    void refreshEnhancements();
    if (nextPage !== page) {
      setPage(nextPage);
    } else {
      void fetchLibraryPage({
        query: debouncedQuery,
        category: categoryFilter,
        sortBy,
        page,
        mimeType: mimeTypeFilter,
        relatedEncounterId: relatedEncounterFilter,
        relatedModule: relatedModuleFilter,
        uploadedAfter,
        uploadedBefore,
        documentDateAfter,
        documentDateBefore,
      });
    }

    return { ok: true };
  }

  const totalPages = getTotalPages(totalCount, DOCUMENT_LIBRARY_PAGE_SIZE);
  const range = getResultRange(page, DOCUMENT_LIBRARY_PAGE_SIZE, totalCount);
  const emptyStateKind = getEmptyLibraryStateKind({
    itemCount: documents.length,
    query: debouncedQuery,
    category: categoryFilter,
  });

  return (
    <div className="space-y-8">
      {/* Unified Page Header */}
      <PortalPageHeader
        icon={<FileText className="h-6 w-6" />}
        badges={
          <>
            <Badge
              variant="info"
              icon={<Lock className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Private Patient Vault
            </Badge>
            <Badge variant="neutral">
              {vaultTotalCount === 1
                ? "1 document stored"
                : `${vaultTotalCount} documents stored`}
            </Badge>
          </>
        }
        title="Medical Documents"
        description="Browse, search, preview, download, and organize your uploaded medical reports, prescriptions, imaging summaries, and clinical documents."
        actions={
          <>
            <Button type="button" variant="primary" onClick={openUploadSection}>
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              <span>Upload Document</span>
            </Button>
            <Link
              href="/portal/health-records"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <FolderSearch className="h-4 w-4" aria-hidden="true" />
              <span>Review Extracted Records</span>
            </Link>
            <Link
              href="/portal"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <span>Back to Overview</span>
            </Link>
          </>
        }
      />

      {/* Feedback Banner */}
      {actionFeedback ? (
        <Alert variant={actionFeedback.variant} title={actionFeedback.title}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>{actionFeedback.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {actionFeedback.isAuthExpired ? (
                <Link
                  href="/login?next=%2Fportal%2Fdocuments"
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  Sign in again
                </Link>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setActionFeedback(null)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        </Alert>
      ) : null}

      {/* Vault Summary Cards */}
      <section aria-label="Vault overview" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4 pb-4">
            <p className="text-[12px] font-medium text-secondary">
              Stored Documents
            </p>
            <p className="mt-1 text-[22px] font-semibold text-primary tabular-nums">
              {vaultTotalCount}
            </p>
            <p className="text-[12px] text-muted">
              Encrypted private repository
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <p className="text-[12px] font-medium text-secondary">
              Categories in View
            </p>
            <p className="mt-1 text-[22px] font-semibold text-primary tabular-nums">
              {vaultOverviewStats.distinctCategories}
            </p>
            <p className="text-[12px] text-muted">
              Latest upload: {vaultOverviewStats.latestUploadLabel}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <p className="text-[12px] font-medium text-secondary">
              Linked to Records
            </p>
            <p className="mt-1 text-[22px] font-semibold text-primary tabular-nums">
              {vaultOverviewStats.linkedDocumentsCount}
            </p>
            <p className="text-[12px] text-muted">
              Encounters, labs, meds & history
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 pb-4">
            <p className="text-[12px] font-medium text-secondary">
              Multi-Version Files
            </p>
            <p className="mt-1 text-[22px] font-semibold text-primary tabular-nums">
              {vaultOverviewStats.multiVersionCount}
            </p>
            <p className="text-[12px] text-muted">
              Full version history preserved
            </p>
          </CardContent>
        </Card>
      </section>

      {/* SECTION A: Document Library */}
      <section aria-labelledby="document-library-heading">
        <Card>
          <CardHeader className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle id="document-library-heading">
                  Document Library
                </CardTitle>
                <CardDescription>
                  Documents remain private to your verified MedPass account.
                  Preview links expire automatically after 2 minutes.
                </CardDescription>
              </div>

              {/* View Mode & Filter Controls */}
              <div className="flex flex-wrap items-center gap-2 self-start">
                <Button
                  type="button"
                  variant={
                    showAdvancedFilters || activeAdvancedFilterCount > 0
                      ? "primary"
                      : "secondary"
                  }
                  size="sm"
                  aria-expanded={showAdvancedFilters}
                  onClick={() => setShowAdvancedFilters((prev) => !prev)}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Filters
                    {activeAdvancedFilterCount > 0
                      ? ` (${activeAdvancedFilterCount})`
                      : ""}
                  </span>
                </Button>
                <div
                  className="inline-flex items-center rounded-lg border border-border-strong bg-subtle p-1"
                  role="group"
                  aria-label="Library layout"
                >
                  <button
                    type="button"
                    aria-pressed={viewMode === "list"}
                    onClick={() => setViewMode("list")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
                      viewMode === "list"
                        ? "bg-brand text-white"
                        : "text-secondary hover:bg-light-blue hover:text-primary"
                    )}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === "grid"}
                    onClick={() => setViewMode("grid")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
                      viewMode === "grid"
                        ? "bg-brand text-white"
                        : "text-secondary hover:bg-light-blue hover:text-primary"
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Grid</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Search, Category Filter & Sort Bar */}
            <div className="grid gap-3 md:grid-cols-12">
              <div className="relative md:col-span-5">
                <label htmlFor="document-library-search" className="sr-only">
                  Search documents by title, filename, or issuing organization
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="document-library-search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search title, filename, description, or facility..."
                  className="pl-9 pr-9"
                />
                {searchInput ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                      setPage(1);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:bg-subtle hover:text-primary cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="md:col-span-4">
                <label htmlFor="document-library-category" className="sr-only">
                  Filter by category
                </label>
                <Select
                  id="document-library-category"
                  value={categoryFilter}
                  onChange={(e) =>
                    handleCategoryChange(
                      e.target.value as DocumentCategory | "all"
                    )
                  }
                >
                  <option value="all">All categories</option>
                  {GROUPED_DOCUMENT_CATEGORY_OPTIONS.map((section) => (
                    <optgroup key={section.group} label={section.group}>
                      {section.options.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </div>

              <div className="md:col-span-3">
                <label htmlFor="document-library-sort" className="sr-only">
                  Sort documents
                </label>
                <Select
                  id="document-library-sort"
                  value={sortBy}
                  onChange={(e) =>
                    handleSortChange(e.target.value as DocumentSortOption)
                  }
                >
                  {DOCUMENT_SORT_SELECT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {showAdvancedFilters ? (
              <div className="grid gap-3 rounded-lg border border-border-subtle bg-subtle/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label
                    htmlFor="filter-mime-type"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    File format
                  </label>
                  <Select
                    id="filter-mime-type"
                    value={mimeTypeFilter}
                    onChange={(e) => {
                      setMimeTypeFilter(
                        e.target.value as DocumentMimeType | "all"
                      );
                      setPage(1);
                    }}
                  >
                    <option value="all">All formats (PDF & images)</option>
                    <option value="application/pdf">PDF Document</option>
                    <option value="image/jpeg">JPEG Image</option>
                    <option value="image/png">PNG Image</option>
                    <option value="image/webp">WEBP Image</option>
                  </Select>
                </div>

                <div>
                  <label
                    htmlFor="filter-related-module"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    Linked medical module
                  </label>
                  <Select
                    id="filter-related-module"
                    value={relatedModuleFilter}
                    onChange={(e) => {
                      setRelatedModuleFilter(
                        e.target.value as DocumentLinkTargetType | "all"
                      );
                      setPage(1);
                    }}
                  >
                    <option value="all">All records</option>
                    <option value="encounter">Linked to Encounter</option>
                    <option value="medication">Linked to Medication</option>
                    <option value="lab_result">Linked to Lab Result</option>
                    <option value="measurement">Linked to Measurement</option>
                    <option value="condition">Linked to Condition</option>
                    <option value="allergy">Linked to Allergy</option>
                  </Select>
                </div>

                <div>
                  <label
                    htmlFor="filter-related-encounter"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    Specific encounter
                  </label>
                  <Select
                    id="filter-related-encounter"
                    value={relatedEncounterFilter}
                    onChange={(e) => {
                      setRelatedEncounterFilter(e.target.value);
                      setPage(1);
                    }}
                    disabled={encounters.length === 0}
                  >
                    <option value="">Any encounter</option>
                    {encounters.map((enc) => (
                      <option key={enc.id} value={enc.id}>
                        {enc.title} ({formatDateValue(enc.encounterDate)})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={resetSearchAndFilters}
                    disabled={
                      activeAdvancedFilterCount === 0 &&
                      !searchInput &&
                      categoryFilter === "all" &&
                      sortBy === "uploaded_desc"
                    }
                  >
                    Clear All Filters
                  </Button>
                </div>

                <div>
                  <label
                    htmlFor="filter-doc-date-after"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    Document date from
                  </label>
                  <Input
                    id="filter-doc-date-after"
                    type="date"
                    value={documentDateAfter}
                    onChange={(e) => {
                      setDocumentDateAfter(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-doc-date-before"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    Document date to
                  </label>
                  <Input
                    id="filter-doc-date-before"
                    type="date"
                    value={documentDateBefore}
                    onChange={(e) => {
                      setDocumentDateBefore(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-uploaded-after"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    Uploaded from
                  </label>
                  <Input
                    id="filter-uploaded-after"
                    type="date"
                    value={uploadedAfter}
                    onChange={(e) => {
                      setUploadedAfter(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="filter-uploaded-before"
                    className="mb-1 block text-[12px] font-medium text-secondary"
                  >
                    Uploaded to
                  </label>
                  <Input
                    id="filter-uploaded-before"
                    type="date"
                    value={uploadedBefore}
                    onChange={(e) => {
                      setUploadedBefore(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
              </div>
            ) : null}

            {/* Active Result Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-secondary">
              <span>
                {totalCount > 0
                  ? `Showing ${range.start}–${range.end} of ${totalCount} ${
                      totalCount === 1 ? "document" : "documents"
                    }`
                  : "0 documents matching current view"}
              </span>

              {isLoadingList ? (
                <span className="inline-flex items-center gap-1.5 text-brand">
                  <Spinner size="sm" label="Refreshing documents" />
                  <span>Updating list...</span>
                </span>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="space-y-5" aria-busy={isLoadingList}>
            {listError ? (
              <Alert variant="error" title={listError.title}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{listError.message}</span>
                  {listError.isAuthExpired ? (
                    <Link
                      href="/login?next=%2Fportal%2Fdocuments"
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
                      onClick={() =>
                        void fetchLibraryPage({
                          query: debouncedQuery,
                          category: categoryFilter,
                          sortBy,
                          page,
                          mimeType: mimeTypeFilter,
                          relatedEncounterId: relatedEncounterFilter,
                          relatedModule: relatedModuleFilter,
                          uploadedAfter,
                          uploadedBefore,
                          documentDateAfter,
                          documentDateBefore,
                        })
                      }
                    >
                      Retry
                    </Button>
                  )}
                </div>
              </Alert>
            ) : emptyStateKind === "no_documents" ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" aria-hidden="true" />}
                title="No documents uploaded yet"
                description="Your private medical document library is empty. Upload lab reports, prescriptions, imaging scans, or discharge summaries to keep them organized."
                action={
                  <Button
                    type="button"
                    variant="primary"
                    onClick={openUploadSection}
                  >
                    <UploadCloud className="h-4 w-4" aria-hidden="true" />
                    <span>Upload Your First Document</span>
                  </Button>
                }
              />
            ) : emptyStateKind === "no_search_results" ? (
              <EmptyState
                icon={<FolderSearch className="h-5 w-5" aria-hidden="true" />}
                title="No documents match your search"
                description={`No records matched "${debouncedQuery.trim()}"${
                  categoryFilter !== "all"
                    ? ` under ${formatDocumentCategory(categoryFilter)}`
                    : ""
                }.`}
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={resetSearchAndFilters}
                  >
                    Clear Search & Filters
                  </Button>
                }
              />
            ) : emptyStateKind === "no_category_results" ? (
              <EmptyState
                icon={<FolderSearch className="h-5 w-5" aria-hidden="true" />}
                title="No documents in this category"
                description={`You do not have any uploaded documents categorized under ${
                  categoryFilter !== "all"
                    ? formatDocumentCategory(categoryFilter)
                    : "this filter"
                } yet.`}
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => handleCategoryChange("all")}
                  >
                    Show All Categories
                  </Button>
                }
              />
            ) : viewMode === "list" ? (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {documents.map((doc) => {
                  const linkedConditionName = doc.related_condition_id
                    ? conditionNameById.get(doc.related_condition_id) ?? null
                    : null;
                  const linkedAllergyName = doc.related_allergy_id
                    ? allergyNameById.get(doc.related_allergy_id) ?? null
                    : null;
                  const linkedMedicationName = doc.related_medication_id
                    ? medicationNameById.get(doc.related_medication_id) ?? null
                    : null;
                  const linkedEncounterName = doc.related_encounter_id
                    ? encounterTitleById.get(doc.related_encounter_id) ?? null
                    : null;
                  const linkedLabName = doc.related_lab_result_id
                    ? labResultLabelById.get(doc.related_lab_result_id) ?? null
                    : null;
                  const linkedMeasurementName = doc.related_measurement_id
                    ? measurementLabelById.get(doc.related_measurement_id) ?? null
                    : null;
                  const extraLinks = enhancements.linksByDocument[doc.id] ?? [];
                  const docVersions = enhancements.versionsByDocument[doc.id] ?? [];
                  const isPartialRemoval = partiallyDeletedDocIds.has(doc.id);

                  return (
                    <li
                      key={doc.id}
                      className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 p-4 transition-colors hover:bg-subtle"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
                          <DocumentFormatIcon mimeType={doc.mime_type} />
                        </div>

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[15px] font-semibold text-primary break-words">
                              {doc.title}
                            </h3>
                            <Badge variant="info">
                              {formatDocumentCategory(doc.category)}
                            </Badge>
                            {isPartialRemoval ? (
                              <Badge variant="caution">
                                File removed — cleanup incomplete
                              </Badge>
                            ) : null}
                            {linkedConditionName ? (
                              <Badge variant="neutral">
                                Condition: {linkedConditionName}
                              </Badge>
                            ) : null}
                            {linkedAllergyName ? (
                              <Badge variant="caution">
                                Allergy: {linkedAllergyName}
                              </Badge>
                            ) : null}
                            {linkedMedicationName ? (
                              <Link
                                href="/portal/medications"
                                className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                              >
                                Medication: {linkedMedicationName}
                              </Link>
                            ) : null}
                            {linkedLabName ? (
                              <Link
                                href="/portal/laboratory"
                                className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                              >
                                Lab: {linkedLabName}
                              </Link>
                            ) : null}
                            {linkedMeasurementName ? (
                              <Link
                                href="/portal/measurements"
                                className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                              >
                                Measurement: {linkedMeasurementName}
                              </Link>
                            ) : null}
                            {linkedEncounterName && doc.related_encounter_id ? (
                              <Link
                                href={`/portal/encounters?encounterId=${encodeURIComponent(doc.related_encounter_id)}`}
                                className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                              >
                                Encounter: {linkedEncounterName}
                              </Link>
                            ) : null}
                            {docVersions.length > 1 ? (
                              <Badge variant="verified">
                                <GitBranch
                                  className="h-3 w-3 mr-1"
                                  aria-hidden="true"
                                />
                                {docVersions.length} versions
                              </Badge>
                            ) : null}
                            {extraLinks.length > 0 ? (
                              <Badge variant="neutral">
                                +{extraLinks.length}{" "}
                                {extraLinks.length === 1 ? "link" : "links"}
                              </Badge>
                            ) : null}
                          </div>

                          <ProvenanceBadges
                            source={doc.source}
                            verificationStatus={doc.verification_status}
                            verifiedAt={doc.verified_at}
                          />

                          <p className="text-[13px] text-secondary break-all">
                            {doc.original_filename} •{" "}
                            <span className="font-medium">
                              {formatShortDocumentType(doc.mime_type)}
                            </span>{" "}
                            •{" "}
                            <span className="tabular-nums">
                              {formatFileSize(doc.file_size)}
                            </span>
                          </p>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
                            {doc.document_date ? (
                              <span className="inline-flex items-center gap-1">
                                <Calendar
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Document date:{" "}
                                {formatDateValue(doc.document_date)}
                              </span>
                            ) : null}

                            {doc.issuing_organization ? (
                              <span className="inline-flex items-center gap-1">
                                <Building2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {doc.issuing_organization}
                              </span>
                            ) : null}

                            <span>
                              Uploaded {formatDateValue(doc.created_at, true)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Link
                          href={`/portal/health-records?documentId=${encodeURIComponent(doc.id)}`}
                          className={buttonStyles({ variant: "secondary", size: "sm" })}
                        >
                          <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Review</span>
                        </Link>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() => void requestPreviewForDocument(doc)}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>View</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPartialRemoval}
                          loading={downloadingDocId === doc.id}
                          loadingText="Preparing..."
                          onClick={() => void handleDownloadDocument(doc)}
                        >
                          <Download
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>Download</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() =>
                            setLinksVersionsTarget({ doc, tab: "links" })
                          }
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Links</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() =>
                            setLinksVersionsTarget({ doc, tab: "versions" })
                          }
                        >
                          <History className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Versions</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() => setEditingDoc(doc)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit details</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          className="text-error-text hover:bg-error-bg/50 hover:text-error-text"
                          onClick={() => setDeletingDoc(doc)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {documents.map((doc) => {
                  const linkedConditionName = doc.related_condition_id
                    ? conditionNameById.get(doc.related_condition_id) ?? null
                    : null;
                  const linkedAllergyName = doc.related_allergy_id
                    ? allergyNameById.get(doc.related_allergy_id) ?? null
                    : null;
                  const linkedMedicationName = doc.related_medication_id
                    ? medicationNameById.get(doc.related_medication_id) ?? null
                    : null;
                  const linkedEncounterName = doc.related_encounter_id
                    ? encounterTitleById.get(doc.related_encounter_id) ?? null
                    : null;
                  const linkedLabName = doc.related_lab_result_id
                    ? labResultLabelById.get(doc.related_lab_result_id) ?? null
                    : null;
                  const linkedMeasurementName = doc.related_measurement_id
                    ? measurementLabelById.get(doc.related_measurement_id) ?? null
                    : null;
                  const extraLinks = enhancements.linksByDocument[doc.id] ?? [];
                  const docVersions = enhancements.versionsByDocument[doc.id] ?? [];
                  const isPartialRemoval = partiallyDeletedDocIds.has(doc.id);

                  return (
                    <article
                      key={doc.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-border-subtle bg-surface p-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
                            <DocumentFormatIcon mimeType={doc.mime_type} />
                          </div>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Badge variant="info">
                              {formatDocumentCategory(doc.category)}
                            </Badge>
                            {linkedEncounterName && doc.related_encounter_id ? (
                              <Link
                                href={`/portal/encounters?encounterId=${encodeURIComponent(doc.related_encounter_id)}`}
                                className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                              >
                                Encounter: {linkedEncounterName}
                              </Link>
                            ) : null}
                            {docVersions.length > 1 ? (
                              <Badge variant="verified">
                                {docVersions.length} versions
                              </Badge>
                            ) : null}
                            {extraLinks.length > 0 ? (
                              <Badge variant="neutral">
                                +{extraLinks.length}{" "}
                                {extraLinks.length === 1 ? "link" : "links"}
                              </Badge>
                            ) : null}
                            {isPartialRemoval ? (
                              <Badge variant="caution">Cleanup incomplete</Badge>
                            ) : null}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <h3 className="text-[15px] font-semibold text-primary break-words">
                            {doc.title}
                          </h3>
                          <p className="text-[13px] text-secondary break-all">
                            {doc.original_filename}
                          </p>
                        </div>

                        <ProvenanceBadges
                          source={doc.source}
                          verificationStatus={doc.verification_status}
                          verifiedAt={doc.verified_at}
                        />

                        <dl className="grid grid-cols-2 gap-2 rounded-lg border border-blue-accent bg-light-blue p-3 text-[12px]">
                          <div>
                            <dt className="text-muted">File type</dt>
                            <dd className="font-medium text-primary">
                              {formatShortDocumentType(doc.mime_type)} •{" "}
                              {formatFileSize(doc.file_size)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted">Uploaded</dt>
                            <dd className="font-medium text-primary">
                              {formatDateValue(doc.created_at)}
                            </dd>
                          </div>
                          {doc.document_date ? (
                            <div>
                              <dt className="text-muted">Document date</dt>
                              <dd className="font-medium text-primary">
                                {formatDateValue(doc.document_date)}
                              </dd>
                            </div>
                          ) : null}
                          {doc.issuing_organization ? (
                            <div>
                              <dt className="text-muted">Organization</dt>
                              <dd className="font-medium text-primary truncate">
                                {doc.issuing_organization}
                              </dd>
                            </div>
                          ) : null}
                        </dl>

                        {linkedConditionName ? (
                          <Badge variant="neutral">
                            Condition: {linkedConditionName}
                          </Badge>
                        ) : null}
                        {linkedAllergyName ? (
                          <Badge variant="caution">
                            Allergy: {linkedAllergyName}
                          </Badge>
                        ) : null}
                        {linkedMedicationName ? (
                          <Badge variant="info">
                            Medication: {linkedMedicationName}
                          </Badge>
                        ) : null}
                        {linkedLabName ? (
                          <Link
                            href="/portal/laboratory"
                            className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                          >
                            Lab: {linkedLabName}
                          </Link>
                        ) : null}
                        {linkedMeasurementName ? (
                          <Link
                            href="/portal/measurements"
                            className="inline-flex items-center rounded-full border border-border bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-brand hover:border-brand hover:bg-light-blue transition-colors"
                          >
                            Measurement: {linkedMeasurementName}
                          </Link>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                        <Link
                          href={`/portal/health-records?documentId=${encodeURIComponent(doc.id)}`}
                          className={buttonStyles({ variant: "secondary", size: "sm" })}
                        >
                          <FolderSearch className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Review</span>
                        </Link>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() => void requestPreviewForDocument(doc)}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>View</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPartialRemoval}
                          loading={downloadingDocId === doc.id}
                          loadingText="Preparing..."
                          onClick={() => void handleDownloadDocument(doc)}
                        >
                          <Download
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>Download</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() =>
                            setLinksVersionsTarget({ doc, tab: "links" })
                          }
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Links</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() =>
                            setLinksVersionsTarget({ doc, tab: "versions" })
                          }
                        >
                          <History className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Versions</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          onClick={() => setEditingDoc(doc)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit details</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPartialRemoval}
                          className="text-error-text hover:bg-error-bg/50 hover:text-error-text"
                          onClick={() => setDeletingDoc(doc)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Pagination Footer */}
            {totalPages > 1 ? (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-border-subtle pt-4">
                <p className="text-[13px] text-secondary">
                  Page {page} of {totalPages}
                </p>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1 || isLoadingList}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Previous</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages || isLoadingList}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>

      {/* SECTION B: Upload Document (Stage 6B Upload Experience preserved cleanly) */}
      <section
        id="upload-document-section"
        ref={uploadSectionRef}
        aria-labelledby="upload-section-heading"
        className="space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-5 py-4">
          <div className="space-y-0.5">
            <h2
              id="upload-section-heading"
              className="text-[17px] font-semibold text-primary"
            >
              Upload a New Medical Document
            </h2>
            <p className="text-[13px] text-secondary">
              Add PDF reports or medical images (JPEG, PNG, WEBP up to 10 MB)
              directly to your private library.
            </p>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={isUploadExpanded}
            onClick={() => setIsUploadExpanded((open) => !open)}
          >
            {isUploadExpanded ? (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>Hide Upload Area</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span>Open Upload Area</span>
              </>
            )}
          </Button>
        </div>

        {isUploadExpanded ? (
          <DocumentUploadExperience
            embedded
            conditions={conditions}
            allergies={allergies}
            medications={medications}
            encounters={encounters}
            labResults={labResults}
            measurements={measurements}
            initialEncounterId={initialEncounterId}
            initialMedicationId={initialMedicationId}
            initialLabResultId={initialLabResultId}
            initialMeasurementId={initialMeasurementId}
            storedDocumentCount={vaultTotalCount}
            onUploadSuccess={handleUploadSuccess}
          />
        ) : null}
      </section>

      {/* Links & Version History Modal */}
      {linksVersionsTarget ? (
        <DocumentLinksAndVersionsModal
          document={linksVersionsTarget.doc}
          initialTab={linksVersionsTarget.tab}
          links={enhancements.linksByDocument[linksVersionsTarget.doc.id] ?? []}
          versions={
            enhancements.versionsByDocument[linksVersionsTarget.doc.id] ?? []
          }
          enhancedTablesAvailable={enhancements.enhancedTablesAvailable}
          records={vaultRecordMaps}
          onClose={() => setLinksVersionsTarget(null)}
          onEnhancementsChanged={async () => {
            router.refresh();
            await refreshEnhancements();
            await fetchLibraryPage({
              query: debouncedQuery,
              category: categoryFilter,
              sortBy,
              page,
              mimeType: mimeTypeFilter,
              relatedEncounterId: relatedEncounterFilter,
              relatedModule: relatedModuleFilter,
              uploadedAfter,
              uploadedBefore,
              documentDateAfter,
              documentDateBefore,
            });
          }}
          onPreviewVersion={(versionDoc, access) => {
            setLinksVersionsTarget(null);
            setPreviewDoc(versionDoc);
            setPreviewAccess(access);
            setPreviewRemainingSeconds(access.expiresInSeconds);
            setPreviewImageError(false);
            setPreviewError(null);
          }}
        />
      ) : null}

      {/* Preview Modal */}
      {previewDoc ? (
        <DocumentPreviewModal
          document={previewDoc}
          access={previewAccess}
          remainingSeconds={previewRemainingSeconds}
          isExpired={previewExpired}
          isLoading={isLoadingPreview}
          previewImageError={previewImageError}
          error={previewError}
          isDownloading={downloadingDocId === previewDoc.id}
          onClose={() => {
            setPreviewDoc(null);
            setPreviewAccess(null);
            setPreviewRemainingSeconds(null);
            setPreviewError(null);
          }}
          onRefreshLink={() => void requestPreviewForDocument(previewDoc)}
          onDownload={() => void handleDownloadDocument(previewDoc)}
          onImageError={() => setPreviewImageError(true)}
        />
      ) : null}

      {/* Edit Metadata Modal */}
      {editingDoc ? (
        <EditDocumentMetadataModal
          document={editingDoc}
          conditions={conditions}
          allergies={allergies}
          medications={medications}
          encounters={encounters}
          labResults={labResults}
          measurements={measurements}
          onCancel={() => setEditingDoc(null)}
          onSave={handleSaveMetadataEdit}
        />
      ) : null}

      {/* Delete Confirmation Modal */}
      {deletingDoc ? (
        <DeleteDocumentConfirmModal
          document={deletingDoc}
          onCancel={() => setDeletingDoc(null)}
          onConfirmDelete={handleConfirmDeleteDocument}
        />
      ) : null}
    </div>
  );
}
