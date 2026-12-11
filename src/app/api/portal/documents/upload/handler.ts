import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_DOCUMENT_FILE_SIZE_BYTES } from "@/lib/validations/documents";
import {
  uploadMedicalDocument,
  type DocumentErrorCode,
  type DocumentResult,
  type MedicalDocumentSummary,
} from "@/services/medical-documents.service";
import type { Database } from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export interface DocumentUploadApiResponseBody {
  ok: boolean;
  data?: MedicalDocumentSummary;
  error?: {
    code: DocumentErrorCode;
    message: string;
    fieldErrors?: Record<string, string>;
  };
}

export interface DocumentUploadHttpResult {
  status: number;
  body: DocumentUploadApiResponseBody;
}

function mapErrorCodeToHttpStatus(code: DocumentErrorCode): number {
  switch (code) {
    case "authentication_failure":
      return 401;
    case "ownership_failure":
      return 403;
    case "patient_profile_not_found":
      return 404;
    case "file_too_large":
      return 413;
    case "unsupported_file_format":
      return 415;
    case "invalid_file":
    case "invalid_metadata":
      return 400;
    case "storage_upload_failure":
    case "metadata_insertion_failure":
    case "signed_url_failure":
    case "storage_deletion_failure":
    case "metadata_deletion_failure":
    default:
      return 500;
  }
}

interface UploadedFileLike {
  name?: string;
  type: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

function isUploadedFileLike(value: unknown): value is UploadedFileLike {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<UploadedFileLike>;
  return (
    typeof candidate.size === "number" &&
    typeof candidate.type === "string" &&
    typeof candidate.arrayBuffer === "function"
  );
}

/**
 * Processes a multipart/form-data document upload through the Stage 6A service layer.
 * Keeps authentication, profile lookup, validation, and Storage access strictly server-side.
 */
export async function handleDocumentUploadFormData(
  supabase: TypedSupabaseClient,
  formData: FormData
): Promise<DocumentUploadHttpResult> {
  const rawFile = formData.get("file");
  if (!isUploadedFileLike(rawFile)) {
    return {
      status: 400,
      body: {
        ok: false,
        error: {
          code: "invalid_file",
          message: "Select a PDF, JPEG, PNG, or WEBP document file to upload.",
        },
      },
    };
  }

  if (rawFile.size <= 0) {
    return {
      status: 400,
      body: {
        ok: false,
        error: {
          code: "invalid_file",
          message: "Empty files cannot be uploaded. Select a non-empty document file.",
        },
      },
    };
  }

  // Reject oversized files before buffering into server memory.
  if (rawFile.size > MAX_DOCUMENT_FILE_SIZE_BYTES) {
    return {
      status: 413,
      body: {
        ok: false,
        error: {
          code: "file_too_large",
          message: "File exceeds the maximum allowed size of 10 MB.",
        },
      },
    };
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await rawFile.arrayBuffer());
  } catch {
    return {
      status: 400,
      body: {
        ok: false,
        error: {
          code: "invalid_file",
          message: "Unable to read the uploaded file contents. Please select the file again.",
        },
      },
    };
  }

  const result: DocumentResult<MedicalDocumentSummary> =
    await uploadMedicalDocument(supabase, {
      file: {
        originalFilename: rawFile.name ?? "",
        mimeType: rawFile.type,
        size: bytes.byteLength,
        bytes,
      },
      metadata: {
        title: String(formData.get("title") ?? ""),
        category: String(formData.get("category") ?? ""),
        documentDate: String(formData.get("documentDate") ?? ""),
        issuingOrganization: String(formData.get("issuingOrganization") ?? ""),
        issuingAuthority: String(formData.get("issuingAuthority") ?? ""),
        description: String(formData.get("description") ?? ""),
        relatedConditionId: String(formData.get("relatedConditionId") ?? ""),
        relatedAllergyId: String(formData.get("relatedAllergyId") ?? ""),
        relatedMedicationId: String(formData.get("relatedMedicationId") ?? ""),
        ...(formData.get("relatedEncounterId") !== null
          ? { relatedEncounterId: String(formData.get("relatedEncounterId") ?? "") }
          : {}),
        ...(formData.get("relatedLabResultId") !== null
          ? { relatedLabResultId: String(formData.get("relatedLabResultId") ?? "") }
          : {}),
        ...(formData.get("relatedMeasurementId") !== null
          ? { relatedMeasurementId: String(formData.get("relatedMeasurementId") ?? "") }
          : {}),
        ...(formData.get("versionNotes")
          ? { versionNotes: String(formData.get("versionNotes")) }
          : {}),
        ...(formData.get("source")
          ? { source: String(formData.get("source")) }
          : {}),
        ...(formData.get("verification_status")
          ? { verification_status: String(formData.get("verification_status")) }
          : {}),
        ...(formData.get("verificationStatus")
          ? { verificationStatus: String(formData.get("verificationStatus")) }
          : {}),
      },
    });

  if (!result.ok) {
    return {
      status: mapErrorCodeToHttpStatus(result.error.code),
      body: {
        ok: false,
        error: {
          code: result.error.code,
          message: result.error.message,
          ...(result.error.fieldErrors
            ? { fieldErrors: result.error.fieldErrors }
            : {}),
        },
      },
    };
  }

  return {
    status: 201,
    body: {
      ok: true,
      data: result.data,
    },
  };
}
