"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { DocumentUploadApiResponseBody } from "@/app/api/portal/documents/upload/handler";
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
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { cn } from "@/lib/utils/cn";
import { PATIENT_SELECTABLE_SOURCE_OPTIONS } from "@/lib/provenance/provenance";
import {
  formatAllergySeverity,
  formatConditionStatus,
  formatDateValue,
  formatDocumentCategory,
  formatFileSize,
  formatMeasurementType,
  formatMedicationStatus,
} from "@/lib/utils/format";
import {
  MAX_DOCUMENT_FILE_SIZE_BYTES,
  SUPPORTED_DOCUMENT_FORMATS,
  validateDocumentFileHeader,
} from "@/lib/validations/documents";
import { GROUPED_DOCUMENT_CATEGORY_OPTIONS } from "./library-state";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import type {
  DocumentCategory,
  DocumentMimeType,
  MeasurementType,
  PatientSelectableRecordSource,
} from "@/types/database";
import {
  INITIAL_UPLOAD_FORM_VALUES,
  deriveUploadStatusBeforeSubmit,
  mapUploadFailureForPatient,
  validateUploadFormValues,
  type DocumentUploadStatus,
  type MappedUploadFailure,
  type PatientAllergyOption,
  type PatientConditionOption,
  type PatientEncounterOption,
  type PatientLabResultOption,
  type PatientMeasurementOption,
  type PatientMedicationOption,
  type SelectedFileSummary,
  type UploadFormValues,
} from "./upload-state";

interface DocumentUploadExperienceProps {
  conditions: PatientConditionOption[];
  allergies?: PatientAllergyOption[];
  medications?: PatientMedicationOption[];
  encounters?: PatientEncounterOption[];
  labResults?: PatientLabResultOption[];
  measurements?: PatientMeasurementOption[];
  initialEncounterId?: string;
  initialMedicationId?: string;
  initialLabResultId?: string;
  initialMeasurementId?: string;
  storedDocumentCount: number;
  embedded?: boolean;
  onUploadSuccess?: (document: MedicalDocumentSummary) => void;
}

const UPLOAD_ACCEPT_ATTR =
  ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

const STATUS_BADGE_MAP: Record<
  DocumentUploadStatus,
  { label: string; variant: "neutral" | "info" | "verified" | "caution" | "error" }
> = {
  no_file: { label: "No file selected", variant: "neutral" },
  file_selected: { label: "File selected", variant: "info" },
  validation_failed: { label: "Validation failed", variant: "error" },
  ready_to_upload: { label: "Ready to upload", variant: "verified" },
  uploading: { label: "Uploading securely", variant: "info" },
  upload_successful: { label: "Upload successful", variant: "verified" },
  upload_failed: { label: "Upload failed", variant: "error" },
};

function getDisplayFormatLabel(mimeType: string, filename: string): string {
  const normalizedMime = mimeType.trim().toLowerCase() as DocumentMimeType;
  if (normalizedMime in SUPPORTED_DOCUMENT_FORMATS) {
    return `${SUPPORTED_DOCUMENT_FORMATS[normalizedMime].label} (${normalizedMime})`;
  }
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx > 0) {
    return filename.slice(dotIdx).toUpperCase();
  }
  return mimeType || "Unknown file type";
}

export function DocumentUploadExperience({
  conditions,
  allergies = [],
  medications = [],
  encounters = [],
  labResults = [],
  measurements = [],
  initialEncounterId,
  initialMedicationId,
  initialLabResultId,
  initialMeasurementId,
  storedDocumentCount,
  embedded = false,
  onUploadSuccess,
}: DocumentUploadExperienceProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isSubmittingRef = useRef(false);

  const defaultEncounterId =
    initialEncounterId &&
    encounters.some((enc) => enc.id === initialEncounterId)
      ? initialEncounterId
      : "";

  const defaultMedicationId =
    initialMedicationId &&
    medications.some((med) => med.id === initialMedicationId)
      ? initialMedicationId
      : "";

  const defaultLabResultId =
    initialLabResultId &&
    labResults.some((item) => item.id === initialLabResultId)
      ? initialLabResultId
      : "";

  const defaultMeasurementId =
    initialMeasurementId &&
    measurements.some((item) => item.id === initialMeasurementId)
      ? initialMeasurementId
      : "";

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileSummary, setFileSummary] = useState<SelectedFileSummary | null>(
    null
  );
  const [formValues, setFormValues] = useState<UploadFormValues>(() => ({
    ...INITIAL_UPLOAD_FORM_VALUES,
    relatedEncounterId: defaultEncounterId,
    relatedMedicationId: defaultMedicationId,
    relatedLabResultId: defaultLabResultId,
    relatedMeasurementId: defaultMeasurementId,
  }));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStageText, setUploadStageText] = useState("");
  const [uploadFailure, setUploadFailure] =
    useState<MappedUploadFailure | null>(null);
  const [uploadedDocument, setUploadedDocument] =
    useState<MedicalDocumentSummary | null>(null);
  const [vaultCount, setVaultCount] = useState(storedDocumentCount);

  const todayIso = new Date().toISOString().slice(0, 10);

  const currentStatus: DocumentUploadStatus = isUploading
    ? "uploading"
    : uploadedDocument
      ? "upload_successful"
      : uploadFailure
        ? "upload_failed"
        : deriveUploadStatusBeforeSubmit({
            selectedFile: fileSummary,
            formValues,
            hasAttemptedSubmit,
          });

  const statusMeta = STATUS_BADGE_MAP[currentStatus];

  async function processCandidateFile(file: File) {
    if (isSubmittingRef.current || isUploading) {
      return;
    }

    setUploadedDocument(null);
    setUploadFailure(null);
    setHasAttemptedSubmit(false);
    setFieldErrors({});

    let headerBytes: Uint8Array;
    if (file.size > 0 && file.size <= MAX_DOCUMENT_FILE_SIZE_BYTES) {
      try {
        const buffer = await file.slice(0, Math.min(file.size, 32)).arrayBuffer();
        headerBytes = new Uint8Array(buffer);
      } catch {
        setSelectedFile(null);
        setFileSummary({
          originalFilename: file.name || "selected-file",
          mimeType: file.type,
          fileSize: file.size,
          formatLabel: getDisplayFormatLabel(file.type, file.name),
          validationError:
            "Unable to read the selected file on this device. Choose another file.",
          validationCode: "invalid_file",
        });
        return;
      }
    } else {
      headerBytes = new Uint8Array(file.size > 0 ? 1 : 0);
    }

    const validation = validateDocumentFileHeader({
      originalFilename: file.name,
      mimeType: file.type,
      size: file.size,
      headerBytes,
    });

    if (!validation.ok) {
      setSelectedFile(null);
      setFileSummary({
        originalFilename: file.name || "selected-file",
        mimeType: file.type,
        fileSize: file.size,
        formatLabel: getDisplayFormatLabel(file.type, file.name),
        validationError: validation.error.message,
        validationCode: validation.error.code,
      });
      return;
    }

    setSelectedFile(file);
    setFileSummary({
      originalFilename: validation.data.originalFilename,
      mimeType: validation.data.mimeType,
      fileSize: validation.data.fileSize,
      formatLabel: getDisplayFormatLabel(
        validation.data.mimeType,
        validation.data.originalFilename
      ),
      validationError: null,
      validationCode: null,
    });
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void processCandidateFile(file);
    }
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isUploading) {
      setIsDragActive(true);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isUploading) {
      event.dataTransfer.dropEffect = "copy";
      setIsDragActive(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }
    setIsDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
    if (isUploading || isSubmittingRef.current) {
      return;
    }
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      void processCandidateFile(droppedFile);
    }
  }

  function clearSelectedFile() {
    if (isUploading || isSubmittingRef.current) {
      return;
    }
    setSelectedFile(null);
    setFileSummary(null);
    setFieldErrors({});
    setHasAttemptedSubmit(false);
    setUploadFailure(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function resetForAnotherUpload() {
    setUploadedDocument(null);
    setUploadFailure(null);
    setSelectedFile(null);
    setFileSummary(null);
    setFormValues({
      ...INITIAL_UPLOAD_FORM_VALUES,
      relatedEncounterId: defaultEncounterId,
      relatedMedicationId: defaultMedicationId,
      relatedLabResultId: defaultLabResultId,
      relatedMeasurementId: defaultMeasurementId,
    });
    setFieldErrors({});
    setHasAttemptedSubmit(false);
    setUploadProgress(0);
    setUploadStageText("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function updateField<K extends keyof UploadFormValues>(
    key: K,
    value: UploadFormValues[K]
  ) {
    const nextValues = { ...formValues, [key]: value };
    setFormValues(nextValues);
    setUploadFailure(null);

    if (hasAttemptedSubmit) {
      const check = validateUploadFormValues(nextValues);
      setFieldErrors(check.fieldErrors);
    } else if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  }

  function uploadViaXhr(
    body: FormData
  ): Promise<{ httpStatus: number; payload: DocumentUploadApiResponseBody }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/portal/documents/upload", true);
      xhr.responseType = "json";

      xhr.upload.onprogress = (progressEvent) => {
        if (progressEvent.lengthComputable && progressEvent.total > 0) {
          const pct = Math.min(
            95,
            Math.round((progressEvent.loaded / progressEvent.total) * 95)
          );
          setUploadProgress(pct);
          setUploadStageText(`Transferring file (${pct}%)...`);
        }
      };

      xhr.upload.onload = () => {
        setUploadProgress(96);
        setUploadStageText("Validating and storing privately...");
      };

      xhr.onload = () => {
        const parsed: DocumentUploadApiResponseBody =
          xhr.response && typeof xhr.response === "object"
            ? (xhr.response as DocumentUploadApiResponseBody)
            : {
                ok: false,
                error: {
                  code: "storage_upload_failure",
                  message: "Unexpected response received from upload service.",
                },
              };
        resolve({ httpStatus: xhr.status, payload: parsed });
      };

      xhr.onerror = () => {
        reject(new Error("Network interruption during document upload."));
      };

      xhr.onabort = () => {
        reject(new Error("Document upload was cancelled."));
      };

      xhr.send(body);
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmittingRef.current || isUploading) {
      return;
    }

    setHasAttemptedSubmit(true);
    setUploadFailure(null);
    setUploadedDocument(null);

    if (!selectedFile || !fileSummary || fileSummary.validationError) {
      return;
    }

    const metadataCheck = validateUploadFormValues(formValues);
    if (!metadataCheck.valid) {
      setFieldErrors(metadataCheck.fieldErrors);
      return;
    }

    isSubmittingRef.current = true;
    setIsUploading(true);
    setUploadProgress(5);
    setUploadStageText("Preparing encrypted upload...");
    setFieldErrors({});

    const payload = new FormData();
    payload.append("file", selectedFile);
    payload.append("title", formValues.title.trim());
    payload.append("category", formValues.category);
    payload.append("source", formValues.source);
    payload.append("documentDate", formValues.documentDate.trim());
    payload.append(
      "issuingOrganization",
      formValues.issuingOrganization.trim()
    );
    payload.append("issuingAuthority", formValues.issuingAuthority.trim());
    payload.append("description", formValues.description.trim());
    payload.append("relatedConditionId", formValues.relatedConditionId.trim());
    payload.append("relatedAllergyId", formValues.relatedAllergyId.trim());
    payload.append("relatedMedicationId", formValues.relatedMedicationId.trim());
    payload.append("relatedEncounterId", (formValues.relatedEncounterId ?? "").trim());
    payload.append("relatedLabResultId", (formValues.relatedLabResultId ?? "").trim());
    payload.append("relatedMeasurementId", (formValues.relatedMeasurementId ?? "").trim());
    payload.append("versionNotes", (formValues.versionNotes ?? "").trim());

    try {
      const { httpStatus, payload: responseBody } = await uploadViaXhr(payload);

      if (httpStatus === 201 && responseBody.ok && responseBody.data) {
        setUploadProgress(100);
        setUploadedDocument(responseBody.data);
        setVaultCount((prev) => prev + 1);
        setSelectedFile(null);
        setFileSummary(null);
        setFormValues({
          ...INITIAL_UPLOAD_FORM_VALUES,
          relatedEncounterId: defaultEncounterId,
          relatedMedicationId: defaultMedicationId,
          relatedLabResultId: defaultLabResultId,
          relatedMeasurementId: defaultMeasurementId,
        });
        setFieldErrors({});
        setHasAttemptedSubmit(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
        router.refresh();
        onUploadSuccess?.(responseBody.data);
        return;
      }

      const mapped = mapUploadFailureForPatient({
        httpStatus,
        code: responseBody.error?.code,
        message: responseBody.error?.message,
        fieldErrors: responseBody.error?.fieldErrors,
      });
      setUploadFailure(mapped);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        setFieldErrors(mapped.fieldErrors);
      }
    } catch {
      setUploadFailure(mapUploadFailureForPatient({}));
    } finally {
      isSubmittingRef.current = false;
      setIsUploading(false);
    }
  }

  const descriptionLength = formValues.description.length;

  return (
    <div className={embedded ? "space-y-6" : "space-y-8"}>
      {/* Page Header (hidden when embedded below the Stage 6C Document Library) */}
      {!embedded ? (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border-subtle pb-6">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="info"
                icon={<Lock className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Private Patient Vault
              </Badge>
              <Badge variant="neutral">
                {vaultCount === 1
                  ? "1 document stored"
                  : `${vaultCount} documents stored`}
              </Badge>
            </div>
            <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-tight text-primary">
              Upload Medical Document
            </h1>
            <p className="max-w-2xl text-[15px] leading-relaxed text-secondary">
              Upload your medical reports, prescriptions, test results and other
              health records. Documents are stored privately inside your
              verified MedPass account.
            </p>
          </div>

          <Link
            href="/portal"
            className={buttonStyles({
              variant: "secondary",
              size: "md",
              className: "shrink-0 self-start sm:self-auto",
            })}
          >
            <span>Back to Overview</span>
          </Link>
        </div>
      ) : null}

      {/* Private Storage Reassurance */}
      <Alert variant="info" title="Private, patient-owned document storage">
        Files are validated before storage, assigned randomized non-guessable
        paths, and isolated to your verified MedPass account. Documents are
        never public and do not upload until you review the details below and
        press Upload Document.
      </Alert>

      {/* Successful Upload Confirmation */}
      {uploadedDocument ? (
        <Card className="border-verified-border bg-verified-bg/35">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2
                  className="h-5 w-5 text-verified-text shrink-0"
                  aria-hidden="true"
                />
                <CardTitle>Your document has been securely uploaded.</CardTitle>
              </div>
              <Badge variant="verified">Upload successful</Badge>
            </div>
            <CardDescription>
              Saved privately to your MedPass account. You can preview,
              download, edit details, or manage this file in your Document
              Library.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Document Title
                </dt>
                <dd className="mt-1 text-[14px] font-semibold text-primary break-words">
                  {uploadedDocument.title}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Category
                </dt>
                <dd className="mt-1 text-[14px] font-medium text-primary">
                  {formatDocumentCategory(uploadedDocument.category)}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Original Filename
                </dt>
                <dd className="mt-1 text-[14px] font-medium text-primary break-all">
                  {uploadedDocument.original_filename}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface p-3.5">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Upload Date
                </dt>
                <dd className="mt-1 text-[14px] font-medium text-primary tabular-nums">
                  {formatDateValue(uploadedDocument.created_at, true) ??
                    "Just now"}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="primary"
                onClick={resetForAnotherUpload}
              >
                <UploadCloud className="h-4 w-4" aria-hidden="true" />
                <span>Upload Another Document</span>
              </Button>
              <Link
                href="/portal"
                className={buttonStyles({ variant: "secondary", size: "md" })}
              >
                Return to Overview
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Main Upload Card */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle>Document Upload</CardTitle>
            <CardDescription>
              Step 1: Choose or drop a supported file. Step 2: Add document
              details and confirm upload.
            </CardDescription>
          </div>
          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-7" noValidate>
            {/* Upload Failure Banner (preserves form state) */}
            {uploadFailure ? (
              <Alert variant="error" title={uploadFailure.title}>
                <div className="space-y-3">
                  <p>{uploadFailure.message}</p>
                  {uploadFailure.isAuthExpired ? (
                    <Link
                      href="/login?next=%2Fportal%2Fdocuments"
                      className={buttonStyles({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      Sign in again
                    </Link>
                  ) : null}
                  {uploadFailure.isMissingProfile ? (
                    <Link
                      href="/portal/onboarding"
                      className={buttonStyles({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      Complete Medical Profile
                    </Link>
                  ) : null}
                </div>
              </Alert>
            ) : null}

            {/* Hidden Native File Input */}
            <input
              ref={fileInputRef}
              id="medical-document-file-input"
              type="file"
              accept={UPLOAD_ACCEPT_ATTR}
              onChange={handleFileInputChange}
              disabled={isUploading}
              className="sr-only"
              aria-describedby="document-upload-constraints"
            />

            {/* Step 1: Dropzone / File Selector */}
            <div className="space-y-3">
              <div
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={cn(
                  "rounded-xl border border-dashed px-6 py-8 text-center transition-colors duration-150",
                  isDragActive
                    ? "border-brand bg-light-blue"
                    : fileSummary?.validationError
                      ? "border-error-border bg-error-surface"
                      : selectedFile
                        ? "border-verified-border bg-verified-bg/40"
                        : "border-border-strong bg-subtle hover:bg-light-blue/50"
                )}
              >
                <div className="mx-auto flex max-w-lg flex-col items-center space-y-3">
                  <div
                    className={cn(
                      "flex h-12 w-12 items-center justify-center rounded-full border",
                      fileSummary?.validationError
                        ? "border-error-border bg-error-bg text-error-text"
                        : selectedFile
                          ? "border-verified-border bg-verified-bg text-verified-text"
                          : "border-border-subtle bg-surface text-brand"
                    )}
                  >
                    {fileSummary?.validationError ? (
                      <AlertCircle className="h-5 w-5" aria-hidden="true" />
                    ) : selectedFile ? (
                      <FileCheck2 className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <UploadCloud className="h-5 w-5" aria-hidden="true" />
                    )}
                  </div>

                  <div className="space-y-1">
                    <p className="text-[15px] font-medium text-primary">
                      {isDragActive
                        ? "Drop your medical document here"
                        : selectedFile
                          ? "Document ready for details below"
                          : "Drag and drop a medical document here, or browse from your device"}
                    </p>
                    <p
                      id="document-upload-constraints"
                      className="text-[13px] leading-relaxed text-secondary"
                    >
                      Supported formats: <strong>PDF</strong> (.pdf),{" "}
                      <strong>JPEG</strong> (.jpg, .jpeg), <strong>PNG</strong>{" "}
                      (.png), and <strong>WEBP</strong> (.webp). Maximum file
                      size: <strong>10 MB</strong>.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <Button
                      type="button"
                      variant={selectedFile ? "secondary" : "primary"}
                      size="md"
                      disabled={isUploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {fileSummary ? "Choose Another File" : "Browse Files"}
                      </span>
                    </Button>
                  </div>
                </div>
              </div>

              {/* Selected File Summary Card */}
              {fileSummary ? (
                <div
                  className={cn(
                    "rounded-lg border p-4",
                    fileSummary.validationError
                      ? "border-error-border bg-error-bg/40"
                      : "border-border-subtle bg-subtle/50"
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-semibold text-primary break-all">
                          {fileSummary.originalFilename}
                        </span>
                        <Badge
                          variant={
                            fileSummary.validationError ? "error" : "verified"
                          }
                        >
                          {fileSummary.validationError
                            ? "File validation failed"
                            : "Format verified"}
                        </Badge>
                      </div>

                      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-secondary">
                        <div>
                          <dt className="inline text-muted">Type: </dt>
                          <dd className="inline font-medium">
                            {fileSummary.formatLabel}
                          </dd>
                        </div>
                        <div>
                          <dt className="inline text-muted">Size: </dt>
                          <dd className="inline font-medium tabular-nums">
                            {formatFileSize(fileSummary.fileSize)}
                          </dd>
                        </div>
                      </dl>

                      {fileSummary.validationError ? (
                        <p
                          role="alert"
                          className="text-[13px] font-medium text-error-text"
                        >
                          {fileSummary.validationError}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isUploading}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Replace</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isUploading}
                        onClick={clearSelectedFile}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {hasAttemptedSubmit && !fileSummary ? (
                <p role="alert" className="text-[13px] text-error-text">
                  Select a valid PDF, JPEG, PNG, or WEBP file before uploading.
                </p>
              ) : null}
            </div>

            {/* Step 2: Document Metadata Form (shown after file selection) */}
            {selectedFile && !fileSummary?.validationError ? (
              <div className="space-y-6 border-t border-border-subtle pt-6">
                <div className="space-y-1">
                  <h2 className="text-[17px] font-semibold text-primary">
                    Document Information
                  </h2>
                  <p className="text-[14px] text-secondary">
                    Add details so this record stays organized in your medical
                    history. Required fields are needed before uploading.
                  </p>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField
                    id="document-title"
                    label="Document title"
                    helperText="2 to 160 characters, e.g., Complete Blood Count Report."
                    error={fieldErrors.title}
                  >
                    <Input
                      id="document-title"
                      name="title"
                      value={formValues.title}
                      onChange={(e) => updateField("title", e.target.value)}
                      placeholder="e.g., Complete Blood Count Report"
                      maxLength={160}
                      required
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.title)}
                    />
                  </FormField>

                  <FormField
                    id="document-category"
                    label="Document category"
                    helperText="Choose the primary clinical category for this file."
                    error={fieldErrors.category}
                  >
                    <Select
                      id="document-category"
                      name="category"
                      value={formValues.category}
                      onChange={(e) =>
                        updateField(
                          "category",
                          e.target.value as DocumentCategory | ""
                        )
                      }
                      required
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.category)}
                    >
                      <option value="">Select a category...</option>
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
                  </FormField>

                  <FormField
                    id="document-source"
                    label="Document source"
                    helperText="Indicates where this record originated. Verification remains Unverified until clinician review."
                    error={fieldErrors.source}
                  >
                    <Select
                      id="document-source"
                      name="source"
                      value={formValues.source}
                      onChange={(e) =>
                        updateField(
                          "source",
                          e.target.value as PatientSelectableRecordSource
                        )
                      }
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.source)}
                    >
                      {PATIENT_SELECTABLE_SOURCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-date"
                    label="Document date"
                    optional
                    helperText="Date shown on the report (1900-01-01 up to today)."
                    error={fieldErrors.documentDate}
                  >
                    <Input
                      id="document-date"
                      name="documentDate"
                      type="date"
                      min="1900-01-01"
                      max={todayIso}
                      value={formValues.documentDate}
                      onChange={(e) =>
                        updateField("documentDate", e.target.value)
                      }
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.documentDate)}
                    />
                  </FormField>

                  <FormField
                    id="document-condition"
                    label="Related medical condition"
                    optional
                    helperText={
                      conditions.length > 0
                        ? "Optionally link this file to one of your recorded medical conditions."
                        : "No medical conditions are recorded in your Health History yet."
                    }
                    error={fieldErrors.relatedConditionId}
                  >
                    <Select
                      id="document-condition"
                      name="relatedConditionId"
                      value={formValues.relatedConditionId}
                      onChange={(e) =>
                        updateField("relatedConditionId", e.target.value)
                      }
                      disabled={isUploading || conditions.length === 0}
                      hasError={Boolean(fieldErrors.relatedConditionId)}
                    >
                      <option value="">
                        None (not linked to a specific condition)
                      </option>
                      {conditions.map((condition) => (
                        <option key={condition.id} value={condition.id}>
                          {condition.conditionName} (
                          {formatConditionStatus(condition.status)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-allergy"
                    label="Related allergy or adverse reaction"
                    optional
                    helperText={
                      allergies.length > 0
                        ? "Optionally link this file to a recorded allergy or reaction."
                        : "No allergy or reaction records are in your Allergy Registry yet."
                    }
                    error={fieldErrors.relatedAllergyId}
                  >
                    <Select
                      id="document-allergy"
                      name="relatedAllergyId"
                      value={formValues.relatedAllergyId}
                      onChange={(e) =>
                        updateField("relatedAllergyId", e.target.value)
                      }
                      disabled={isUploading || allergies.length === 0}
                      hasError={Boolean(fieldErrors.relatedAllergyId)}
                    >
                      <option value="">
                        None (not linked to a specific allergy)
                      </option>
                      {allergies.map((allergy) => (
                        <option key={allergy.id} value={allergy.id}>
                          {allergy.allergenName} (
                          {formatAllergySeverity(allergy.severity)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-medication"
                    label="Related medication"
                    optional
                    helperText={
                      medications.length > 0
                        ? "Optionally link this prescription or report to a recorded medication."
                        : "No medication records are in your Medications Registry yet."
                    }
                    error={fieldErrors.relatedMedicationId}
                  >
                    <Select
                      id="document-medication"
                      name="relatedMedicationId"
                      value={formValues.relatedMedicationId}
                      onChange={(e) =>
                        updateField("relatedMedicationId", e.target.value)
                      }
                      disabled={isUploading || medications.length === 0}
                      hasError={Boolean(fieldErrors.relatedMedicationId)}
                    >
                      <option value="">
                        None (not linked to a specific medication)
                      </option>
                      {medications.map((med) => (
                        <option key={med.id} value={med.id}>
                          {med.medicationName} ({formatMedicationStatus(med.status)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-encounter"
                    label="Related medical encounter"
                    optional
                    helperText={
                      encounters.length > 0
                        ? "Optionally associate this file with a visit or hospital stay."
                        : "No medical encounters recorded yet."
                    }
                    error={fieldErrors.relatedEncounterId}
                  >
                    <Select
                      id="document-encounter"
                      name="relatedEncounterId"
                      value={formValues.relatedEncounterId ?? ""}
                      onChange={(e) =>
                        updateField("relatedEncounterId", e.target.value)
                      }
                      disabled={isUploading || encounters.length === 0}
                      hasError={Boolean(fieldErrors.relatedEncounterId)}
                    >
                      <option value="">
                        None (not linked to a specific encounter)
                      </option>
                      {encounters.map((enc) => (
                        <option key={enc.id} value={enc.id}>
                          {enc.title} ({formatDateValue(enc.encounterDate)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-lab-result"
                    label="Related lab result"
                    optional
                    helperText={
                      labResults.length > 0
                        ? "Optionally associate this file with a laboratory result."
                        : "No laboratory results recorded yet."
                    }
                    error={fieldErrors.relatedLabResultId}
                  >
                    <Select
                      id="document-lab-result"
                      name="relatedLabResultId"
                      value={formValues.relatedLabResultId ?? ""}
                      onChange={(e) =>
                        updateField("relatedLabResultId", e.target.value)
                      }
                      disabled={isUploading || labResults.length === 0}
                      hasError={Boolean(fieldErrors.relatedLabResultId)}
                    >
                      <option value="">
                        None (not linked to a specific lab result)
                      </option>
                      {labResults.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.testName} ({formatDateValue(item.testDate)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-measurement"
                    label="Related measurement"
                    optional
                    helperText={
                      measurements.length > 0
                        ? "Optionally associate this file with a recorded vital or body measurement."
                        : "No health measurements recorded yet."
                    }
                    error={fieldErrors.relatedMeasurementId}
                  >
                    <Select
                      id="document-measurement"
                      name="relatedMeasurementId"
                      value={formValues.relatedMeasurementId ?? ""}
                      onChange={(e) =>
                        updateField("relatedMeasurementId", e.target.value)
                      }
                      disabled={isUploading || measurements.length === 0}
                      hasError={Boolean(fieldErrors.relatedMeasurementId)}
                    >
                      <option value="">
                        None (not linked to a specific measurement)
                      </option>
                      {measurements.map((item) => (
                        <option key={item.id} value={item.id}>
                          {formatMeasurementType(
                            item.measurementType as MeasurementType
                          )}{" "}
                          ({formatDateValue(item.measuredAt)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="document-version-notes"
                    label="Version note"
                    optional
                    helperText="Optional note for v1 (e.g., Original signed report)."
                    error={fieldErrors.versionNotes}
                  >
                    <Input
                      id="document-version-notes"
                      name="versionNotes"
                      value={formValues.versionNotes ?? ""}
                      onChange={(e) =>
                        updateField("versionNotes", e.target.value)
                      }
                      placeholder="e.g., Original hospital discharge packet"
                      maxLength={300}
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.versionNotes)}
                    />
                  </FormField>

                  <FormField
                    id="document-organization"
                    label="Issuing organization"
                    optional
                    helperText="Hospital, clinic, or diagnostic laboratory (up to 160 characters)."
                    error={fieldErrors.issuingOrganization}
                  >
                    <Input
                      id="document-organization"
                      name="issuingOrganization"
                      value={formValues.issuingOrganization}
                      onChange={(e) =>
                        updateField("issuingOrganization", e.target.value)
                      }
                      placeholder="e.g., Sterling Hospital"
                      maxLength={160}
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.issuingOrganization)}
                    />
                  </FormField>

                  <FormField
                    id="document-authority"
                    label="Issuing authority"
                    optional
                    helperText="Doctor, department, or clinician who issued it (up to 160 characters)."
                    error={fieldErrors.issuingAuthority}
                  >
                    <Input
                      id="document-authority"
                      name="issuingAuthority"
                      value={formValues.issuingAuthority}
                      onChange={(e) =>
                        updateField("issuingAuthority", e.target.value)
                      }
                      placeholder="e.g., Department of Pathology"
                      maxLength={160}
                      disabled={isUploading}
                      hasError={Boolean(fieldErrors.issuingAuthority)}
                    />
                  </FormField>
                </div>

                <FormField
                  id="document-description"
                  label="Description"
                  optional
                  helperText={`${descriptionLength} / 1,000 characters`}
                  error={fieldErrors.description}
                >
                  <Textarea
                    id="document-description"
                    name="description"
                    rows={3}
                    maxLength={1000}
                    value={formValues.description}
                    onChange={(e) => updateField("description", e.target.value)}
                    placeholder="Briefly describe this document or include context for your future reference."
                    disabled={isUploading}
                    hasError={Boolean(fieldErrors.description)}
                  />
                </FormField>

                {/* Accessible Upload Progress Bar */}
                {isUploading ? (
                  <div
                    className="rounded-lg border border-info-border bg-info-bg/60 p-4 space-y-2.5"
                    aria-live="polite"
                  >
                    <div className="flex items-center justify-between text-[13px] font-medium text-info-text">
                      <span>{uploadStageText || "Uploading document..."}</span>
                      <span className="tabular-nums">{uploadProgress}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Document upload progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={uploadProgress}
                      className="h-2 w-full overflow-hidden rounded-full bg-surface border border-border-subtle"
                    >
                      <div
                        className="h-full bg-brand transition-[width] duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                {/* Submit Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-border-subtle pt-5">
                  <p className="flex items-center gap-1.5 text-[13px] text-secondary">
                    <ShieldCheck
                      className="h-4 w-4 text-brand shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      Stored privately in your encrypted MedPass vault; never
                      clinically reviewed automatically.
                    </span>
                  </p>

                  <div className="flex items-center gap-3 shrink-0">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={isUploading}
                      onClick={clearSelectedFile}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      loading={isUploading}
                      loadingText="Uploading..."
                      disabled={isUploading || Boolean(fileSummary?.validationError)}
                    >
                      <UploadCloud className="h-4 w-4" aria-hidden="true" />
                      <span>Upload Document</span>
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
