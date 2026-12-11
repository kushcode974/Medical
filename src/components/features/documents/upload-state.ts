import { extractFieldErrors } from "@/lib/validations/auth";
import { uploadDocumentMetadataSchema } from "@/lib/validations/documents";
import type { DocumentErrorCode } from "@/services/medical-documents.service";
import type {
  AllergySeverity,
  AllergyStatus,
  ConditionStatus,
  DocumentCategory,
  MedicationStatus,
  PatientSelectableRecordSource,
} from "@/types/database";

export type DocumentUploadStatus =
  | "no_file"
  | "file_selected"
  | "validation_failed"
  | "ready_to_upload"
  | "uploading"
  | "upload_successful"
  | "upload_failed";

export interface PatientConditionOption {
  id: string;
  conditionName: string;
  status: ConditionStatus;
}

export interface PatientAllergyOption {
  id: string;
  allergenName: string;
  severity: AllergySeverity;
  status: AllergyStatus;
}

export interface PatientMedicationOption {
  id: string;
  medicationName: string;
  status: MedicationStatus;
}

export interface PatientEncounterOption {
  id: string;
  title: string;
  encounterDate: string;
}

export interface PatientLabResultOption {
  id: string;
  testName: string;
  testDate: string;
}

export interface PatientMeasurementOption {
  id: string;
  measurementType: string;
  measuredAt: string;
}

export interface UploadFormValues {
  title: string;
  category: DocumentCategory | "";
  source: PatientSelectableRecordSource;
  documentDate: string;
  issuingOrganization: string;
  issuingAuthority: string;
  description: string;
  relatedConditionId: string;
  relatedAllergyId: string;
  relatedMedicationId: string;
  relatedEncounterId?: string;
  relatedLabResultId?: string;
  relatedMeasurementId?: string;
  versionNotes?: string;
}

export const INITIAL_UPLOAD_FORM_VALUES: UploadFormValues = {
  title: "",
  category: "",
  source: "patient_reported",
  documentDate: "",
  issuingOrganization: "",
  issuingAuthority: "",
  description: "",
  relatedConditionId: "",
  relatedAllergyId: "",
  relatedMedicationId: "",
  relatedEncounterId: "",
};

export interface SelectedFileSummary {
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  formatLabel: string;
  validationError: string | null;
  validationCode: "invalid_file" | "unsupported_file_format" | "file_too_large" | null;
}

export function validateUploadFormValues(values: UploadFormValues): {
  valid: boolean;
  fieldErrors: Record<string, string>;
} {
  const parsed = uploadDocumentMetadataSchema.safeParse({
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
    versionNotes: values.versionNotes ?? "",
  });

  if (parsed.success) {
    return { valid: true, fieldErrors: {} };
  }

  return {
    valid: false,
    fieldErrors: extractFieldErrors(parsed.error),
  };
}

export function deriveUploadStatusBeforeSubmit(params: {
  selectedFile: SelectedFileSummary | null;
  formValues: UploadFormValues;
  hasAttemptedSubmit: boolean;
}): DocumentUploadStatus {
  const { selectedFile, formValues, hasAttemptedSubmit } = params;

  if (!selectedFile) {
    return "no_file";
  }

  if (selectedFile.validationError) {
    return "validation_failed";
  }

  const metadataCheck = validateUploadFormValues(formValues);
  if (metadataCheck.valid) {
    return "ready_to_upload";
  }

  return hasAttemptedSubmit ? "validation_failed" : "file_selected";
}

export interface MappedUploadFailure {
  title: string;
  message: string;
  isAuthExpired: boolean;
  isMissingProfile: boolean;
  fieldErrors: Record<string, string>;
}

export function mapUploadFailureForPatient(input: {
  httpStatus?: number;
  code?: DocumentErrorCode;
  message?: string;
  fieldErrors?: Record<string, string>;
}): MappedUploadFailure {
  const code = input.code;
  const fieldErrors = input.fieldErrors ?? {};

  if (input.httpStatus === 401 || code === "authentication_failure") {
    return {
      title: "Session expired",
      message:
        "Your MedPass sign-in session has expired or needs verification. Sign in again to upload your document—your entered details are preserved on this page until you leave.",
      isAuthExpired: true,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (input.httpStatus === 404 || code === "patient_profile_not_found") {
    return {
      title: "Patient profile required",
      message:
        "We could not find your patient profile yet. Complete your baseline profile in onboarding or Personal Health Profile, then return here to upload.",
      isAuthExpired: false,
      isMissingProfile: true,
      fieldErrors,
    };
  }

  if (code === "file_too_large" || input.httpStatus === 413) {
    return {
      title: "File exceeds 10 MB limit",
      message:
        "The selected file is larger than 10 MB. Choose a smaller PDF, JPEG, PNG, or WEBP file and try again.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (code === "unsupported_file_format" || input.httpStatus === 415) {
    return {
      title: "Unsupported file format",
      message:
        "Only PDF (.pdf), JPEG (.jpg, .jpeg), PNG (.png), and WEBP (.webp) files are accepted.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (code === "invalid_file") {
    return {
      title: "Invalid document file",
      message:
        input.message ??
        "The selected file could not be validated. Confirm it is a non-empty, uncorrupted PDF or image file.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (code === "invalid_metadata") {
    return {
      title: "Please review document details",
      message:
        input.message ??
        "Some document information fields need correction before uploading.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (code === "ownership_failure" || input.httpStatus === 403) {
    return {
      title: "Record link unavailable",
      message:
        "The selected medical condition or allergy record could not be verified under your account. Choose another option or leave it unselected and retry.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (code === "storage_upload_failure") {
    return {
      title: "Private storage unavailable",
      message:
        "We could not save your document to private storage right now. Your form details are still here—please try again in a moment.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  if (code === "metadata_insertion_failure") {
    return {
      title: "Could not finish saving document",
      message:
        "Your document details could not be recorded, so the temporary file upload was cancelled safely. Please try uploading again.",
      isAuthExpired: false,
      isMissingProfile: false,
      fieldErrors,
    };
  }

  return {
    title: "Upload could not be completed",
    message:
      "Something interrupted the upload before your document could be saved privately. Your entered information has been preserved so you can retry.",
    isAuthExpired: false,
    isMissingProfile: false,
    fieldErrors,
  };
}
