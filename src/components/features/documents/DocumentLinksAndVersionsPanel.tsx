"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  FilePlus2,
  GitBranch,
  History,
  Link2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  addDocumentRecordLinkAction,
  getDocumentVersionDownloadUrlAction,
  getDocumentVersionPreviewUrlAction,
  removeDocumentRecordLinkAction,
} from "@/app/(portal)/portal/documents/actions";
import {
  Alert,
  Badge,
  Button,
  FormField,
  Input,
  Select,
} from "@/components/ui";
import {
  formatDateValue,
  formatFileSize,
  formatMeasurementType,
} from "@/lib/utils/format";
import { validateDocumentFileHeader } from "@/lib/validations/documents";
import type {
  MedicalDocumentSummary,
  SafeDocumentVersionSummary,
  SignedDocumentAccess,
} from "@/services/medical-documents.service";
import type {
  DocumentLinkTargetType,
  MeasurementType,
  MedicalDocumentLinkRow,
} from "@/types/database";
import {
  formatShortDocumentType,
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
} from "./upload-state";

export interface VaultTargetRecordMaps {
  conditions: PatientConditionOption[];
  allergies: PatientAllergyOption[];
  medications: PatientMedicationOption[];
  encounters: PatientEncounterOption[];
  labResults: PatientLabResultOption[];
  measurements: PatientMeasurementOption[];
}

interface DocumentLinksAndVersionsModalProps {
  document: MedicalDocumentSummary;
  initialTab: "links" | "versions";
  links: MedicalDocumentLinkRow[];
  versions: SafeDocumentVersionSummary[];
  enhancedTablesAvailable: { links: boolean; versions: boolean };
  records: VaultTargetRecordMaps;
  onClose: () => void;
  onEnhancementsChanged: () => Promise<void>;
  onPreviewVersion: (
    doc: MedicalDocumentSummary,
    access: SignedDocumentAccess
  ) => void;
}

const TARGET_TYPE_LABELS: Record<DocumentLinkTargetType, string> = {
  encounter: "Medical Encounter",
  medication: "Medication",
  lab_result: "Laboratory Result",
  measurement: "Health Measurement",
  condition: "Medical Condition",
  allergy: "Allergy / Reaction",
};

export function getTargetModuleHref(
  targetType: DocumentLinkTargetType,
  targetId: string
): string {
  switch (targetType) {
    case "encounter":
      return `/portal/encounters?encounterId=${encodeURIComponent(targetId)}`;
    case "medication":
      return `/portal/medications`;
    case "lab_result":
      return `/portal/laboratory`;
    case "measurement":
      return `/portal/measurements`;
    case "condition":
      return `/portal/medical-history`;
    case "allergy":
      return `/portal/allergies`;
  }
}

export function resolveTargetRecordLabel(
  targetType: DocumentLinkTargetType,
  targetId: string,
  records: VaultTargetRecordMaps
): string {
  switch (targetType) {
    case "encounter": {
      const found = records.encounters.find((item) => item.id === targetId);
      return found
        ? `${found.title} (${formatDateValue(found.encounterDate)})`
        : "Linked Encounter";
    }
    case "medication": {
      const found = records.medications.find((item) => item.id === targetId);
      return found ? found.medicationName : "Linked Medication";
    }
    case "lab_result": {
      const found = records.labResults.find((item) => item.id === targetId);
      return found
        ? `${found.testName} (${formatDateValue(found.testDate)})`
        : "Linked Lab Result";
    }
    case "measurement": {
      const found = records.measurements.find((item) => item.id === targetId);
      return found
        ? `${formatMeasurementType(found.measurementType as MeasurementType)} (${formatDateValue(found.measuredAt)})`
        : "Linked Measurement";
    }
    case "condition": {
      const found = records.conditions.find((item) => item.id === targetId);
      return found ? found.conditionName : "Linked Condition";
    }
    case "allergy": {
      const found = records.allergies.find((item) => item.id === targetId);
      return found ? found.allergenName : "Linked Allergy";
    }
  }
}

export function DocumentLinksAndVersionsModal({
  document: doc,
  initialTab,
  links,
  versions,
  enhancedTablesAvailable,
  records,
  onClose,
  onEnhancementsChanged,
  onPreviewVersion,
}: DocumentLinksAndVersionsModalProps) {
  const [activeTab, setActiveTab] = useState<"links" | "versions">(initialTab);
  const [feedback, setFeedback] = useState<{
    variant: "verified" | "error";
    title: string;
    message: string;
  } | null>(null);

  // Add link state
  const [targetType, setTargetType] =
    useState<DocumentLinkTargetType>("encounter");
  const [targetId, setTargetId] = useState("");
  const [relationshipNote, setRelationshipNote] = useState("");
  const [isSavingLink, setIsSavingLink] = useState(false);
  const [removingLinkId, setRemovingLinkId] = useState<string | null>(null);

  // Version upload state
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionFileError, setVersionFileError] = useState<string | null>(null);
  const [versionNotes, setVersionNotes] = useState("");
  const [isUploadingVersion, setIsUploadingVersion] = useState(false);
  const [activeVersionActionId, setActiveVersionActionId] = useState<
    string | null
  >(null);

  const primaryAssociations: Array<{
    type: DocumentLinkTargetType;
    id: string;
    label: string;
  }> = [];

  if (doc.related_encounter_id) {
    primaryAssociations.push({
      type: "encounter",
      id: doc.related_encounter_id,
      label: resolveTargetRecordLabel("encounter", doc.related_encounter_id, records),
    });
  }
  if (doc.related_medication_id) {
    primaryAssociations.push({
      type: "medication",
      id: doc.related_medication_id,
      label: resolveTargetRecordLabel(
        "medication",
        doc.related_medication_id,
        records
      ),
    });
  }
  if (doc.related_lab_result_id) {
    primaryAssociations.push({
      type: "lab_result",
      id: doc.related_lab_result_id,
      label: resolveTargetRecordLabel(
        "lab_result",
        doc.related_lab_result_id,
        records
      ),
    });
  }
  if (doc.related_measurement_id) {
    primaryAssociations.push({
      type: "measurement",
      id: doc.related_measurement_id,
      label: resolveTargetRecordLabel(
        "measurement",
        doc.related_measurement_id,
        records
      ),
    });
  }
  if (doc.related_condition_id) {
    primaryAssociations.push({
      type: "condition",
      id: doc.related_condition_id,
      label: resolveTargetRecordLabel(
        "condition",
        doc.related_condition_id,
        records
      ),
    });
  }
  if (doc.related_allergy_id) {
    primaryAssociations.push({
      type: "allergy",
      id: doc.related_allergy_id,
      label: resolveTargetRecordLabel("allergy", doc.related_allergy_id, records),
    });
  }

  const candidateOptions: Array<{ id: string; label: string }> = (() => {
    switch (targetType) {
      case "encounter":
        return records.encounters.map((enc) => ({
          id: enc.id,
          label: `${enc.title} (${formatDateValue(enc.encounterDate)})`,
        }));
      case "medication":
        return records.medications.map((med) => ({
          id: med.id,
          label: med.medicationName,
        }));
      case "lab_result":
        return records.labResults.map((lab) => ({
          id: lab.id,
          label: `${lab.testName} (${formatDateValue(lab.testDate)})`,
        }));
      case "measurement":
        return records.measurements.map((meas) => ({
          id: meas.id,
          label: `${formatMeasurementType(
            meas.measurementType as MeasurementType
          )} (${formatDateValue(meas.measuredAt)})`,
        }));
      case "condition":
        return records.conditions.map((cond) => ({
          id: cond.id,
          label: cond.conditionName,
        }));
      case "allergy":
        return records.allergies.map((allergy) => ({
          id: allergy.id,
          label: allergy.allergenName,
        }));
    }
  })();

  async function handleAddLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!targetId || isSavingLink) {
      return;
    }

    setIsSavingLink(true);
    setFeedback(null);

    try {
      const result = await addDocumentRecordLinkAction({
        documentId: doc.id,
        targetType,
        targetId,
        relationshipNote: relationshipNote.trim() || null,
      });

      if (!result.ok) {
        const mapped: MappedLibraryError = mapLibraryActionError({
          code: result.error.code,
          message: result.error.message,
        });
        setFeedback({
          variant: "error",
          title: mapped.title,
          message: mapped.message,
        });
        return;
      }

      setTargetId("");
      setRelationshipNote("");
      await onEnhancementsChanged();
      setFeedback({
        variant: "verified",
        title: "Record link saved",
        message: "This document is now linked without duplicating any stored files.",
      });
    } catch {
      setFeedback({
        variant: "error",
        title: "Could not save link",
        message: "Please try linking this medical record again.",
      });
    } finally {
      setIsSavingLink(false);
    }
  }

  async function handleRemoveLink(linkId: string) {
    if (removingLinkId) {
      return;
    }

    setRemovingLinkId(linkId);
    setFeedback(null);

    try {
      const result = await removeDocumentRecordLinkAction(linkId);
      if (!result.ok) {
        setFeedback({
          variant: "error",
          title: "Unable to remove link",
          message: result.error.message,
        });
        return;
      }

      await onEnhancementsChanged();
      setFeedback({
        variant: "verified",
        title: "Record link removed",
        message: "The association was removed while your document file stayed intact.",
      });
    } catch {
      setFeedback({
        variant: "error",
        title: "Unable to remove link",
        message: "Please try again.",
      });
    } finally {
      setRemovingLinkId(null);
    }
  }

  async function handleVersionFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setFeedback(null);
    if (!file) {
      setVersionFile(null);
      setVersionFileError(null);
      return;
    }

    const headerSlice = await file.slice(0, 16).arrayBuffer();
    const validation = validateDocumentFileHeader({
      originalFilename: file.name,
      mimeType: file.type,
      size: file.size,
      headerBytes: new Uint8Array(headerSlice),
    });

    if (!validation.ok) {
      setVersionFile(null);
      setVersionFileError(validation.error.message);
      return;
    }

    setVersionFile(file);
    setVersionFileError(null);
  }

  async function handleUploadVersion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!versionFile || versionFileError || isUploadingVersion) {
      return;
    }

    setIsUploadingVersion(true);
    setFeedback(null);

    try {
      const body = new FormData();
      body.append("documentId", doc.id);
      body.append("file", versionFile);
      body.append("versionNotes", versionNotes.trim());

      const response = await fetch("/api/portal/documents/versions", {
        method: "POST",
        body,
        credentials: "same-origin",
      });
      const json = (await response.json()) as {
        ok: boolean;
        data?: SafeDocumentVersionSummary;
        error?: { code?: string; message?: string };
      };

      if (!response.ok || !json.ok || !json.data) {
        setFeedback({
          variant: "error",
          title: "Version upload failed",
          message:
            json.error?.message ??
            "Could not upload the new document version. Please check the file and try again.",
        });
        return;
      }

      setVersionFile(null);
      setVersionFileError(null);
      setVersionNotes("");
      await onEnhancementsChanged();
      setFeedback({
        variant: "verified",
        title: `Version v${json.data.version_number} uploaded`,
        message:
          "The new version is now current, and previous versions remain preserved in your history.",
      });
    } catch {
      setFeedback({
        variant: "error",
        title: "Version upload failed",
        message: "Network interruption prevented saving the new version.",
      });
    } finally {
      setIsUploadingVersion(false);
    }
  }

  async function handlePreviewVersion(version: SafeDocumentVersionSummary) {
    setActiveVersionActionId(`preview-${version.id}`);
    setFeedback(null);
    try {
      const result = await getDocumentVersionPreviewUrlAction(version.id);
      if (!result.ok) {
        setFeedback({
          variant: "error",
          title: "Version preview unavailable",
          message: result.error.message,
        });
        return;
      }
      onPreviewVersion(
        {
          ...doc,
          original_filename: version.original_filename,
          mime_type: version.mime_type,
          file_size: version.file_size,
        },
        result.data
      );
    } catch {
      setFeedback({
        variant: "error",
        title: "Version preview unavailable",
        message: "Could not open temporary signed preview for this version.",
      });
    } finally {
      setActiveVersionActionId(null);
    }
  }

  async function handleDownloadVersion(version: SafeDocumentVersionSummary) {
    setActiveVersionActionId(`download-${version.id}`);
    setFeedback(null);
    try {
      const result = await getDocumentVersionDownloadUrlAction(version.id);
      if (!result.ok) {
        setFeedback({
          variant: "error",
          title: "Download unavailable",
          message: result.error.message,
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
      setFeedback({
        variant: "error",
        title: "Download unavailable",
        message: "Could not prepare a download link for this version.",
      });
    } finally {
      setActiveVersionActionId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-links-versions-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">Vault Organization</Badge>
              {versions.length > 0 ? (
                <Badge variant="neutral">
                  {versions.length}{" "}
                  {versions.length === 1 ? "version" : "versions"}
                </Badge>
              ) : null}
            </div>
            <h2
              id="vault-links-versions-title"
              className="text-[18px] font-semibold text-primary break-words"
            >
              {doc.title}
            </h2>
            <p className="text-[13px] text-secondary break-all">
              {doc.original_filename}
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close links and versions panel"
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Close</span>
          </Button>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-2 border-b border-border-subtle bg-subtle/40 px-5 py-2.5">
          <Button
            type="button"
            variant={activeTab === "links" ? "primary" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("links")}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Linked Records ({primaryAssociations.length + links.length})
            </span>
          </Button>
          <Button
            type="button"
            variant={activeTab === "versions" ? "primary" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("versions")}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Version History ({Math.max(1, versions.length)})
            </span>
          </Button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {feedback ? (
            <Alert variant={feedback.variant} title={feedback.title}>
              {feedback.message}
            </Alert>
          ) : null}

          {activeTab === "links" ? (
            <div className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-[14px] font-semibold text-primary">
                  Associated Medical Records
                </h3>
                {primaryAssociations.length === 0 && links.length === 0 ? (
                  <p className="rounded-lg border border-border-subtle bg-subtle/40 px-4 py-3 text-[13px] text-secondary">
                    This document is not linked to a specific medical record
                    yet. Link it below to navigate cleanly between this file and
                    your encounters, medications, labs, measurements, conditions,
                    or allergies.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {primaryAssociations.map((assoc) => (
                      <li
                        key={`primary-${assoc.type}-${assoc.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <Badge variant="info">
                              {TARGET_TYPE_LABELS[assoc.type]}
                            </Badge>
                            <Badge variant="neutral">Primary link</Badge>
                          </div>
                          <p className="text-[13px] font-medium text-primary break-words">
                            {assoc.label}
                          </p>
                        </div>
                        <Link
                          href={getTargetModuleHref(assoc.type, assoc.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 py-1 text-[12px] font-medium text-brand hover:bg-light-blue transition-colors"
                        >
                          <span>Open Record</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}

                    {links.map((link) => (
                      <li
                        key={link.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="info">
                              {TARGET_TYPE_LABELS[link.target_type]}
                            </Badge>
                            {link.relationship_note ? (
                              <span className="text-[12px] text-secondary">
                                {link.relationship_note}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[13px] font-medium text-primary break-words">
                            {resolveTargetRecordLabel(
                              link.target_type,
                              link.target_id,
                              records
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={getTargetModuleHref(
                              link.target_type,
                              link.target_id
                            )}
                            className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2.5 py-1 text-[12px] font-medium text-brand hover:bg-light-blue transition-colors"
                          >
                            <span>Open Record</span>
                            <ExternalLink
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          </Link>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            loading={removingLinkId === link.id}
                            onClick={() => void handleRemoveLink(link.id)}
                            aria-label="Remove record link"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-error-text" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {!enhancedTablesAvailable.links ? (
                <Alert variant="caution" title="Multi-record linking pending migration">
                  Primary record links can still be updated in Edit Details.
                  Multi-record linking becomes available once Vault Migration
                  0011 is applied to Supabase.
                </Alert>
              ) : (
                <form
                  onSubmit={(e) => void handleAddLink(e)}
                  className="space-y-3 rounded-lg border border-border-subtle bg-subtle/40 p-4"
                >
                  <h3 className="text-[14px] font-semibold text-primary">
                    Link to Another Medical Record
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField id="link-target-type" label="Record module">
                      <Select
                        id="link-target-type"
                        value={targetType}
                        onChange={(e) => {
                          setTargetType(e.target.value as DocumentLinkTargetType);
                          setTargetId("");
                        }}
                        disabled={isSavingLink}
                      >
                        {(
                          Object.keys(
                            TARGET_TYPE_LABELS
                          ) as DocumentLinkTargetType[]
                        ).map((key) => (
                          <option key={key} value={key}>
                            {TARGET_TYPE_LABELS[key]}
                          </option>
                        ))}
                      </Select>
                    </FormField>

                    <FormField
                      id="link-target-record"
                      label="Record to link"
                      helperText={
                        candidateOptions.length === 0
                          ? `No ${TARGET_TYPE_LABELS[targetType].toLowerCase()} records found yet.`
                          : undefined
                      }
                    >
                      <Select
                        id="link-target-record"
                        value={targetId}
                        onChange={(e) => setTargetId(e.target.value)}
                        disabled={isSavingLink || candidateOptions.length === 0}
                      >
                        <option value="">Select a record...</option>
                        {candidateOptions.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  </div>

                  <FormField
                    id="link-relationship-note"
                    label="Relationship note"
                    optional
                    helperText="Optional short context (up to 300 characters)."
                  >
                    <Input
                      id="link-relationship-note"
                      value={relationshipNote}
                      onChange={(e) => setRelationshipNote(e.target.value)}
                      maxLength={300}
                      placeholder="e.g., Baseline lipid panel reviewed during cardiology visit"
                      disabled={isSavingLink}
                    />
                  </FormField>

                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={!targetId}
                    loading={isSavingLink}
                    loadingText="Linking record..."
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Record Link</span>
                  </Button>
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              <div className="space-y-2">
                <h3 className="text-[14px] font-semibold text-primary">
                  Stored Document Versions
                </h3>
                <p className="text-[13px] text-secondary">
                  Uploading an updated copy adds a new version while preserving
                  all earlier files for your medical record continuity.
                </p>

                {versions.length === 0 ? (
                  <div className="rounded-lg border border-border-subtle bg-subtle/40 px-4 py-3 text-[13px] text-secondary">
                    <span className="font-medium text-primary">
                      v1 (Current)
                    </span>{" "}
                    — {doc.original_filename} (
                    {formatShortDocumentType(doc.mime_type)} •{" "}
                    {formatFileSize(doc.file_size)}) uploaded{" "}
                    {formatDateValue(doc.created_at, true)}.
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {versions.map((ver) => (
                      <li
                        key={ver.id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border-subtle bg-surface px-4 py-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={ver.is_latest ? "verified" : "neutral"}>
                              <GitBranch
                                className="h-3 w-3 mr-1"
                                aria-hidden="true"
                              />
                              v{ver.version_number}
                              {ver.is_latest ? " • Current" : ""}
                            </Badge>
                            <span className="text-[13px] font-medium text-primary break-all">
                              {ver.original_filename}
                            </span>
                          </div>
                          <p className="text-[12px] text-secondary">
                            {formatShortDocumentType(ver.mime_type)} •{" "}
                            {formatFileSize(ver.file_size)} • Uploaded{" "}
                            {formatDateValue(ver.created_at, true)}
                          </p>
                          {ver.version_notes ? (
                            <p className="text-[12px] text-primary bg-subtle/60 rounded px-2 py-1 inline-block">
                              Note: {ver.version_notes}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            loading={
                              activeVersionActionId === `preview-${ver.id}`
                            }
                            onClick={() => void handlePreviewVersion(ver)}
                          >
                            <span>Preview</span>
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            loading={
                              activeVersionActionId === `download-${ver.id}`
                            }
                            onClick={() => void handleDownloadVersion(ver)}
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {!enhancedTablesAvailable.versions ? (
                <Alert variant="caution" title="Version history pending migration">
                  Multi-version document uploads become active once Vault
                  Migration 0011 is applied to Supabase.
                </Alert>
              ) : (
                <form
                  onSubmit={(e) => void handleUploadVersion(e)}
                  className="space-y-3 rounded-lg border border-border-subtle bg-subtle/40 p-4"
                >
                  <div className="flex items-center gap-2">
                    <FilePlus2 className="h-4 w-4 text-brand" aria-hidden="true" />
                    <h3 className="text-[14px] font-semibold text-primary">
                      Upload Updated Version
                    </h3>
                  </div>
                  <p className="text-[12px] text-secondary">
                    Supports PDF, JPEG, PNG, or WEBP up to 10 MB. Previous
                    versions remain accessible above.
                  </p>

                  <FormField
                    id="version-file-input"
                    label="Replacement or updated file"
                    error={versionFileError ?? undefined}
                  >
                    <input
                      id="version-file-input"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleVersionFileChange(e)}
                      disabled={isUploadingVersion}
                      className="block w-full text-[13px] text-secondary file:mr-3 file:rounded-md file:border file:border-border-strong file:bg-surface file:px-3 file:py-1.5 file:text-[13px] file:font-medium file:text-primary hover:file:bg-subtle cursor-pointer"
                    />
                  </FormField>

                  <FormField
                    id="version-notes-input"
                    label="What changed in this version?"
                    optional
                    helperText="Up to 300 characters, e.g., Signed lab report with corrected cholesterol unit."
                  >
                    <Input
                      id="version-notes-input"
                      value={versionNotes}
                      onChange={(e) => setVersionNotes(e.target.value)}
                      maxLength={300}
                      placeholder="e.g., Added Dr. Patel signature and final page"
                      disabled={isUploadingVersion}
                    />
                  </FormField>

                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={!versionFile || Boolean(versionFileError)}
                    loading={isUploadingVersion}
                    loadingText="Uploading new version..."
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Upload New Version</span>
                  </Button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
