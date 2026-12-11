"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Save, X } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { PATIENT_SELECTABLE_SOURCE_OPTIONS } from "@/lib/provenance/provenance";
import {
  formatAllergySeverity,
  formatConditionStatus,
  formatDateValue,
  formatFileSize,
  formatMeasurementType,
  formatMedicationStatus,
} from "@/lib/utils/format";
import { GROUPED_DOCUMENT_CATEGORY_OPTIONS } from "./library-state";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import type {
  DocumentCategory,
  MeasurementType,
  PatientSelectableRecordSource,
} from "@/types/database";
import {
  formatShortDocumentType,
  mapLibraryActionError,
  prefillEditFormValues,
  validateEditMetadataValues,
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

interface EditDocumentMetadataModalProps {
  document: MedicalDocumentSummary;
  conditions: PatientConditionOption[];
  allergies?: PatientAllergyOption[];
  medications?: PatientMedicationOption[];
  encounters?: PatientEncounterOption[];
  labResults?: PatientLabResultOption[];
  measurements?: PatientMeasurementOption[];
  onCancel: () => void;
  onSave: (
    documentId: string,
    values: UploadFormValues
  ) => Promise<
    | { ok: true; data: MedicalDocumentSummary }
    | { ok: false; error: MappedLibraryError }
  >;
}

export function EditDocumentMetadataModal({
  document: doc,
  conditions,
  allergies = [],
  medications = [],
  encounters = [],
  labResults = [],
  measurements = [],
  onCancel,
  onSave,
}: EditDocumentMetadataModalProps) {
  const isSubmittingRef = useRef(false);

  const [values, setValues] = useState<UploadFormValues>(() =>
    prefillEditFormValues(doc)
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<MappedLibraryError | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSaving) {
        onCancel();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSaving, onCancel]);

  function updateField<K extends keyof UploadFormValues>(
    key: K,
    nextVal: UploadFormValues[K]
  ) {
    setValues((prev) => ({ ...prev, [key]: nextVal }));
    setSaveError(null);
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmittingRef.current || isSaving) {
      return;
    }

    setSaveError(null);
    const clientValidation = validateEditMetadataValues(values);
    if (!clientValidation.valid) {
      setFieldErrors(clientValidation.fieldErrors);
      return;
    }

    isSubmittingRef.current = true;
    setIsSaving(true);
    setFieldErrors({});

    try {
      const outcome = await onSave(doc.id, values);
      if (!outcome.ok) {
        setSaveError(outcome.error);
        if (Object.keys(outcome.error.fieldErrors).length > 0) {
          setFieldErrors(outcome.error.fieldErrors);
        }
      }
    } catch {
      setSaveError(mapLibraryActionError({}));
    } finally {
      isSubmittingRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-document-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-[0_10px_28px_rgba(0,31,42,0.12)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="space-y-1">
            <h2
              id="edit-document-title"
              className="text-[18px] font-semibold text-primary"
            >
              Edit Document Details
            </h2>
            <p className="text-[13px] text-secondary">
              Update metadata for this document without modifying or re-uploading
              the underlying file.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isSaving}
            aria-label="Cancel editing"
            onClick={onCancel}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Read-only File Identity Context */}
        <div className="border-b border-border-subtle bg-subtle/55 px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="font-medium text-primary break-all">
              {doc.original_filename}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">
                {formatShortDocumentType(doc.mime_type)} •{" "}
                {formatFileSize(doc.file_size)}
              </Badge>
              <span className="text-[12px] text-muted">
                Uploaded {formatDateValue(doc.created_at)}
              </span>
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-5 py-5 space-y-5"
          noValidate
        >
          {saveError ? (
            <Alert variant="error" title={saveError.title}>
              <div className="space-y-2">
                <p>{saveError.message}</p>
                {saveError.isAuthExpired ? (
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

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="edit-doc-title"
              label="Document title"
              helperText="2 to 160 characters."
              error={fieldErrors.title}
            >
              <Input
                id="edit-doc-title"
                name="title"
                value={values.title}
                onChange={(e) => updateField("title", e.target.value)}
                maxLength={160}
                required
                disabled={isSaving}
                hasError={Boolean(fieldErrors.title)}
              />
            </FormField>

            <FormField
              id="edit-doc-category"
              label="Document category"
              error={fieldErrors.category}
            >
              <Select
                id="edit-doc-category"
                name="category"
                value={values.category}
                onChange={(e) =>
                  updateField("category", e.target.value as DocumentCategory | "")
                }
                required
                disabled={isSaving}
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
              id="edit-doc-source"
              label="Document source"
              helperText="Updating metadata resets verification status to Unverified."
              error={fieldErrors.source}
            >
              <Select
                id="edit-doc-source"
                name="source"
                value={values.source}
                onChange={(e) =>
                  updateField(
                    "source",
                    e.target.value as PatientSelectableRecordSource
                  )
                }
                disabled={isSaving}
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
              id="edit-doc-date"
              label="Document date"
              optional
              helperText="1900-01-01 through today."
              error={fieldErrors.documentDate}
            >
              <Input
                id="edit-doc-date"
                name="documentDate"
                type="date"
                min="1900-01-01"
                max={todayIso}
                value={values.documentDate}
                onChange={(e) => updateField("documentDate", e.target.value)}
                disabled={isSaving}
                hasError={Boolean(fieldErrors.documentDate)}
              />
            </FormField>

            <FormField
              id="edit-doc-condition"
              label="Related medical condition"
              optional
              helperText={
                conditions.length === 0
                  ? "No recorded medical conditions available."
                  : undefined
              }
              error={fieldErrors.relatedConditionId}
            >
              <Select
                id="edit-doc-condition"
                name="relatedConditionId"
                value={values.relatedConditionId}
                onChange={(e) =>
                  updateField("relatedConditionId", e.target.value)
                }
                disabled={isSaving || conditions.length === 0}
                hasError={Boolean(fieldErrors.relatedConditionId)}
              >
                <option value="">None (not linked to a specific condition)</option>
                {conditions.map((condition) => (
                  <option key={condition.id} value={condition.id}>
                    {condition.conditionName} (
                    {formatConditionStatus(condition.status)})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="edit-doc-allergy"
              label="Related allergy or adverse reaction"
              optional
              helperText={
                allergies.length === 0
                  ? "No recorded allergy or reaction entries available."
                  : undefined
              }
              error={fieldErrors.relatedAllergyId}
            >
              <Select
                id="edit-doc-allergy"
                name="relatedAllergyId"
                value={values.relatedAllergyId}
                onChange={(e) =>
                  updateField("relatedAllergyId", e.target.value)
                }
                disabled={isSaving || allergies.length === 0}
                hasError={Boolean(fieldErrors.relatedAllergyId)}
              >
                <option value="">None (not linked to a specific allergy)</option>
                {allergies.map((allergy) => (
                  <option key={allergy.id} value={allergy.id}>
                    {allergy.allergenName} (
                    {formatAllergySeverity(allergy.severity)})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="edit-doc-medication"
              label="Related medication"
              optional
              helperText={
                medications.length === 0
                  ? "No recorded medication entries available."
                  : undefined
              }
              error={fieldErrors.relatedMedicationId}
            >
              <Select
                id="edit-doc-medication"
                name="relatedMedicationId"
                value={values.relatedMedicationId}
                onChange={(e) =>
                  updateField("relatedMedicationId", e.target.value)
                }
                disabled={isSaving || medications.length === 0}
                hasError={Boolean(fieldErrors.relatedMedicationId)}
              >
                <option value="">None (not linked to a specific medication)</option>
                {medications.map((med) => (
                  <option key={med.id} value={med.id}>
                    {med.medicationName} ({formatMedicationStatus(med.status)})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="edit-doc-encounter"
              label="Related medical encounter"
              optional
              helperText={
                encounters.length === 0
                  ? "No recorded medical encounters available."
                  : undefined
              }
              error={fieldErrors.relatedEncounterId}
            >
              <Select
                id="edit-doc-encounter"
                name="relatedEncounterId"
                value={values.relatedEncounterId ?? ""}
                onChange={(e) =>
                  updateField("relatedEncounterId", e.target.value)
                }
                disabled={isSaving || encounters.length === 0}
                hasError={Boolean(fieldErrors.relatedEncounterId)}
              >
                <option value="">None (not linked to a specific encounter)</option>
                {encounters.map((enc) => (
                  <option key={enc.id} value={enc.id}>
                    {enc.title} ({formatDateValue(enc.encounterDate)})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="edit-doc-lab-result"
              label="Related lab result"
              optional
              helperText={
                labResults.length === 0
                  ? "No recorded laboratory results available."
                  : undefined
              }
              error={fieldErrors.relatedLabResultId}
            >
              <Select
                id="edit-doc-lab-result"
                name="relatedLabResultId"
                value={values.relatedLabResultId ?? ""}
                onChange={(e) =>
                  updateField("relatedLabResultId", e.target.value)
                }
                disabled={isSaving || labResults.length === 0}
                hasError={Boolean(fieldErrors.relatedLabResultId)}
              >
                <option value="">None (not linked to a specific lab result)</option>
                {labResults.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.testName} ({formatDateValue(item.testDate)})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="edit-doc-measurement"
              label="Related measurement"
              optional
              helperText={
                measurements.length === 0
                  ? "No recorded health measurements available."
                  : undefined
              }
              error={fieldErrors.relatedMeasurementId}
            >
              <Select
                id="edit-doc-measurement"
                name="relatedMeasurementId"
                value={values.relatedMeasurementId ?? ""}
                onChange={(e) =>
                  updateField("relatedMeasurementId", e.target.value)
                }
                disabled={isSaving || measurements.length === 0}
                hasError={Boolean(fieldErrors.relatedMeasurementId)}
              >
                <option value="">None (not linked to a specific measurement)</option>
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
              id="edit-doc-organization"
              label="Issuing organization"
              optional
              error={fieldErrors.issuingOrganization}
            >
              <Input
                id="edit-doc-organization"
                name="issuingOrganization"
                value={values.issuingOrganization}
                onChange={(e) =>
                  updateField("issuingOrganization", e.target.value)
                }
                maxLength={160}
                disabled={isSaving}
                hasError={Boolean(fieldErrors.issuingOrganization)}
              />
            </FormField>

            <FormField
              id="edit-doc-authority"
              label="Issuing authority"
              optional
              error={fieldErrors.issuingAuthority}
            >
              <Input
                id="edit-doc-authority"
                name="issuingAuthority"
                value={values.issuingAuthority}
                onChange={(e) =>
                  updateField("issuingAuthority", e.target.value)
                }
                maxLength={160}
                disabled={isSaving}
                hasError={Boolean(fieldErrors.issuingAuthority)}
              />
            </FormField>
          </div>

          <FormField
            id="edit-doc-description"
            label="Description"
            optional
            helperText={`${values.description.length} / 1,000 characters`}
            error={fieldErrors.description}
          >
            <Textarea
              id="edit-doc-description"
              name="description"
              rows={3}
              maxLength={1000}
              value={values.description}
              onChange={(e) => updateField("description", e.target.value)}
              disabled={isSaving}
              hasError={Boolean(fieldErrors.description)}
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-subtle pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={isSaving}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSaving}
              loadingText="Saving changes..."
              disabled={isSaving}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>Save Changes</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
