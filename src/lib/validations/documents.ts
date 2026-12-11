import { z } from "zod";
import { patientSelectableSourceSchema } from "@/lib/provenance/provenance";
import { isValidPastOrTodayDate } from "@/lib/validations/onboarding";
import type { DocumentCategory, DocumentMimeType } from "@/types/database";

export const MEDICAL_DOCUMENT_BUCKET = "medical-documents" as const;

/** 10 MB in bytes (matches Migration 0004 file_size_limit = 10485760). */
export const MAX_DOCUMENT_FILE_SIZE_BYTES = 10 * 1024 * 1024;

/** Default short-lived signed URL lifetime (2 minutes). */
export const DOCUMENT_SIGNED_URL_TTL_SECONDS = 120;

export const DOCUMENT_CATEGORIES = [
  "laboratory_reports",
  "diagnostic_reports",
  "imaging_reports",
  "health_checkup_reports",
  "prescriptions",
  "consultation_reports",
  "hospital_records",
  "discharge_summaries",
  "surgical_records",
  "referral_letters",
  "vaccination_records",
  "allergy_documentation",
  "medical_history_documents",
  "other",
] as const satisfies readonly DocumentCategory[];

export type DocumentCategoryGroup =
  | "Medical Reports"
  | "Prescriptions"
  | "Clinical Records"
  | "Personal Medical Records"
  | "Other";

export const DOCUMENT_CATEGORY_OPTIONS: ReadonlyArray<{
  value: DocumentCategory;
  label: string;
  group: DocumentCategoryGroup;
  description: string;
}> = [
  {
    value: "laboratory_reports",
    label: "Laboratory Reports",
    group: "Medical Reports",
    description: "Blood tests, pathology, urinalysis, and lab panels.",
  },
  {
    value: "diagnostic_reports",
    label: "Diagnostic Reports",
    group: "Medical Reports",
    description: "ECG, pathology, pulmonary function, and diagnostic evaluations.",
  },
  {
    value: "imaging_reports",
    label: "Imaging Reports",
    group: "Medical Reports",
    description: "X-ray, MRI, CT scan, ultrasound, and radiology reports.",
  },
  {
    value: "health_checkup_reports",
    label: "Health Check-Up Reports",
    group: "Medical Reports",
    description: "Annual check-up and medical examination reports.",
  },
  {
    value: "prescriptions",
    label: "Prescriptions",
    group: "Prescriptions",
    description: "Doctor prescriptions, medication instructions, and treatment plans.",
  },
  {
    value: "consultation_reports",
    label: "Consultation Reports",
    group: "Clinical Records",
    description: "Clinic visit summaries and specialist consultation notes.",
  },
  {
    value: "hospital_records",
    label: "Hospital Records",
    group: "Clinical Records",
    description: "Emergency room, inpatient care, and hospital stay records.",
  },
  {
    value: "discharge_summaries",
    label: "Discharge Summaries",
    group: "Clinical Records",
    description: "Post-admission discharge instructions and summaries.",
  },
  {
    value: "surgical_records",
    label: "Surgical Records",
    group: "Clinical Records",
    description: "Operative notes, procedure summaries, and post-op records.",
  },
  {
    value: "referral_letters",
    label: "Referral Letters",
    group: "Clinical Records",
    description: "Specialist referral letters and encounter summaries.",
  },
  {
    value: "vaccination_records",
    label: "Vaccination Records",
    group: "Personal Medical Records",
    description: "Immunization certificates and vaccine administration cards.",
  },
  {
    value: "allergy_documentation",
    label: "Allergy Documentation",
    group: "Personal Medical Records",
    description: "Allergy test panels and adverse reaction documentation.",
  },
  {
    value: "medical_history_documents",
    label: "Medical History Documents",
    group: "Personal Medical Records",
    description: "Longitudinal health summaries and personal medical history files.",
  },
  {
    value: "other",
    label: "Other",
    group: "Other",
    description: "Other personal health or clinical documentation.",
  },
];

export const SUPPORTED_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const satisfies readonly DocumentMimeType[];

export interface SupportedDocumentFormatSpec {
  mimeType: DocumentMimeType;
  label: string;
  extensions: readonly string[];
  canonicalExtension: string;
}

export const SUPPORTED_DOCUMENT_FORMATS: Record<
  DocumentMimeType,
  SupportedDocumentFormatSpec
> = {
  "application/pdf": {
    mimeType: "application/pdf",
    label: "PDF",
    extensions: [".pdf"],
    canonicalExtension: "pdf",
  },
  "image/jpeg": {
    mimeType: "image/jpeg",
    label: "JPEG",
    extensions: [".jpg", ".jpeg"],
    canonicalExtension: "jpg",
  },
  "image/png": {
    mimeType: "image/png",
    label: "PNG",
    extensions: [".png"],
    canonicalExtension: "png",
  },
  "image/webp": {
    mimeType: "image/webp",
    label: "WEBP",
    extensions: [".webp"],
    canonicalExtension: "webp",
  },
};

export const documentCategorySchema = z.enum(DOCUMENT_CATEGORIES, {
  message: "Select a valid document category.",
});

export const documentMimeTypeSchema = z.enum(SUPPORTED_DOCUMENT_MIME_TYPES, {
  message: "Supported formats are PDF, JPEG, PNG, and WEBP only.",
});

export const documentDateSchema = z
  .string()
  .trim()
  .nullish()
  .transform((val) => {
    if (typeof val !== "string") {
      return null;
    }
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  })
  .refine((val) => val === null || isValidPastOrTodayDate(val), {
    message: "Document date must be between 1900-01-01 and today.",
  });

function optionalNullableTextSchema(maxLen: number, label: string) {
  return z
    .string()
    .trim()
    .max(maxLen, `${label} must be ${maxLen} characters or fewer.`)
    .nullish()
    .transform((val) => {
      if (typeof val !== "string") {
        return null;
      }
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    });
}

const optionalConditionIdSchema = z
  .union([
    z.string().trim().length(0),
    z.string().trim().uuid("Select a valid linked medical condition."),
  ])
  .nullish()
  .transform((val) => (typeof val === "string" && val.length > 0 ? val : null));

const optionalAllergyIdSchema = z
  .union([
    z.string().trim().length(0),
    z.string().trim().uuid("Select a valid linked allergy or reaction record."),
  ])
  .nullish()
  .transform((val) => (typeof val === "string" && val.length > 0 ? val : null));

const optionalMedicationIdSchema = z
  .union([
    z.string().trim().length(0),
    z.string().trim().uuid("Select a valid linked medication record."),
  ])
  .nullish()
  .transform((val) => (typeof val === "string" && val.length > 0 ? val : null));

const optionalEncounterIdSchema = z
  .union([
    z.string().trim().length(0),
    z.string().trim().uuid("Select a valid linked medical encounter."),
  ])
  .nullish()
  .transform((val) => (typeof val === "string" && val.length > 0 ? val : null));

const optionalLabResultIdSchema = z
  .union([
    z.string().trim().length(0),
    z.string().trim().uuid("Select a valid linked laboratory result."),
  ])
  .nullish()
  .transform((val) =>
    val === undefined
      ? undefined
      : typeof val === "string" && val.length > 0
        ? val
        : null
  );

const optionalMeasurementIdSchema = z
  .union([
    z.string().trim().length(0),
    z.string().trim().uuid("Select a valid linked measurement record."),
  ])
  .nullish()
  .transform((val) =>
    val === undefined
      ? undefined
      : typeof val === "string" && val.length > 0
        ? val
        : null
  );

const editableDocumentFields = {
  title: z
    .string()
    .trim()
    .min(2, "Enter a document title (at least 2 characters).")
    .max(160, "Document title must be 160 characters or fewer."),
  category: documentCategorySchema,
  documentDate: documentDateSchema,
  issuingOrganization: optionalNullableTextSchema(
    160,
    "Hospital or laboratory name"
  ),
  issuingAuthority: optionalNullableTextSchema(
    160,
    "Doctor or issuing authority"
  ),
  description: optionalNullableTextSchema(1000, "Description"),
  relatedConditionId: optionalConditionIdSchema,
  relatedAllergyId: optionalAllergyIdSchema,
  relatedMedicationId: optionalMedicationIdSchema,
  relatedEncounterId: optionalEncounterIdSchema,
  relatedLabResultId: optionalLabResultIdSchema,
  relatedMeasurementId: optionalMeasurementIdSchema,
  source: patientSelectableSourceSchema.optional(),
};

export const uploadDocumentMetadataSchema = z
  .object({
    ...editableDocumentFields,
    versionNotes: optionalNullableTextSchema(500, "Version notes"),
  })
  .strict();

/**
 * Strictly rejects any extra keys beyond the columns permitted by Migrations 0004-0011.
 */
export const updateDocumentMetadataSchema = z
  .object(editableDocumentFields)
  .strict();

export const documentSortOptions = [
  "uploaded_desc",
  "uploaded_asc",
  "document_date_desc",
  "title_asc",
] as const;

export const DOCUMENT_LINK_TARGET_TYPES = [
  "encounter",
  "medication",
  "lab_result",
  "measurement",
  "condition",
  "allergy",
] as const;

export const documentFilterSchema = z.object({
  query: z
    .string()
    .trim()
    .max(120, "Search query must be 120 characters or fewer.")
    .optional()
    .default(""),
  category: z
    .enum([...DOCUMENT_CATEGORIES, "all"])
    .optional()
    .default("all"),
  sortBy: z.enum(documentSortOptions).optional().default("uploaded_desc"),
  mimeType: z.enum([...SUPPORTED_DOCUMENT_MIME_TYPES, "all"]).optional(),
  relatedEncounterId: z.string().trim().uuid().optional(),
  relatedModule: z.enum([...DOCUMENT_LINK_TARGET_TYPES, "all"]).optional(),
  uploadedAfter: z
    .string()
    .trim()
    .refine((v) => !v || isValidPastOrTodayDate(v), "Invalid upload start date.")
    .optional(),
  uploadedBefore: z
    .string()
    .trim()
    .refine((v) => !v || isValidPastOrTodayDate(v), "Invalid upload end date.")
    .optional(),
  documentDateAfter: z
    .string()
    .trim()
    .refine((v) => !v || isValidPastOrTodayDate(v), "Invalid document start date.")
    .optional(),
  documentDateBefore: z
    .string()
    .trim()
    .refine((v) => !v || isValidPastOrTodayDate(v), "Invalid document end date.")
    .optional(),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export const createDocumentLinkSchema = z
  .object({
    documentId: z.string().uuid("Select a valid medical document."),
    targetType: z.enum(DOCUMENT_LINK_TARGET_TYPES),
    targetId: z.string().uuid("Select a valid linked medical record."),
    relationshipNote: optionalNullableTextSchema(240, "Relationship note"),
  })
  .strict();

export const uploadDocumentVersionSchema = z
  .object({
    documentId: z.string().uuid("Select a valid medical document."),
    versionNotes: optionalNullableTextSchema(500, "Version notes"),
  })
  .strict();

export type UploadDocumentMetadataInput = z.infer<
  typeof uploadDocumentMetadataSchema
>;
export type UpdateDocumentMetadataInput = z.infer<
  typeof updateDocumentMetadataSchema
>;
export type DocumentSortOption = (typeof documentSortOptions)[number];
export type DocumentFilterInput = z.infer<typeof documentFilterSchema>;

export interface DocumentFileCandidate {
  originalFilename: string;
  mimeType: string;
  size: number;
  bytes: Uint8Array;
}

export interface ValidatedDocumentFile {
  originalFilename: string;
  mimeType: DocumentMimeType;
  extension: string;
  fileSize: number;
  bytes: Uint8Array;
}

export type FileValidationErrorCode =
  | "invalid_file"
  | "unsupported_file_format"
  | "file_too_large";

export type FileValidationResult =
  | { ok: true; data: ValidatedDocumentFile }
  | { ok: false; error: { code: FileValidationErrorCode; message: string } };

function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.byteLength < signature.length) {
    return false;
  }
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Verifies actual magic bytes against the expected format signature.
 */
export function hasMatchingFileSignature(
  mimeType: DocumentMimeType,
  bytes: Uint8Array
): boolean {
  switch (mimeType) {
    case "application/pdf":
      // %PDF-
      return startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case "image/jpeg":
      // JPEG SOI + marker prefix
      return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
    case "image/png":
      // PNG signature
      return startsWithBytes(
        bytes,
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      );
    case "image/webp":
      // RIFF....WEBP
      if (bytes.byteLength < 12) {
        return false;
      }
      return (
        startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    default:
      return false;
  }
}

export function isValidDocumentFilename(filename: string): boolean {
  const trimmed = filename.trim();
  if (trimmed.length < 1 || trimmed.length > 255) {
    return false;
  }
  if (trimmed === "." || trimmed === ".." || trimmed.includes("..")) {
    return false;
  }
  if (/[/\\\0\x00-\x1f\x7f]/.test(trimmed)) {
    return false;
  }
  return true;
}

export interface DocumentFileHeaderCandidate {
  originalFilename: string;
  mimeType: string;
  size: number;
  headerBytes: Uint8Array;
}

/**
 * Validates filename, size, declared MIME type, file extension, and magic-byte header
 * without requiring the entire file buffer (used for client pre-checks and shared server checks).
 */
export function validateDocumentFileHeader(
  candidate: DocumentFileHeaderCandidate
):
  | {
      ok: true;
      data: {
        originalFilename: string;
        mimeType: DocumentMimeType;
        extension: string;
        fileSize: number;
      };
    }
  | { ok: false; error: { code: FileValidationErrorCode; message: string } } {
  const filename = (candidate.originalFilename ?? "").trim();
  if (!isValidDocumentFilename(filename)) {
    return {
      ok: false,
      error: {
        code: "invalid_file",
        message:
          "Provide a valid document filename (1 to 255 characters, without path separators).",
      },
    };
  }

  if (
    !Number.isFinite(candidate.size) ||
    candidate.size <= 0 ||
    candidate.headerBytes.byteLength <= 0
  ) {
    return {
      ok: false,
      error: {
        code: "invalid_file",
        message:
          "Empty files cannot be uploaded. Select a non-empty document file.",
      },
    };
  }

  if (candidate.size > MAX_DOCUMENT_FILE_SIZE_BYTES) {
    return {
      ok: false,
      error: {
        code: "file_too_large",
        message: "File exceeds the maximum allowed size of 10 MB.",
      },
    };
  }

  const normalizedMime = (candidate.mimeType ?? "").trim().toLowerCase();
  const parsedMime = documentMimeTypeSchema.safeParse(normalizedMime);
  if (!parsedMime.success) {
    return {
      ok: false,
      error: {
        code: "unsupported_file_format",
        message:
          "Unsupported file format. Upload a PDF, JPEG, PNG, or WEBP file.",
      },
    };
  }

  const mimeType = parsedMime.data;
  const formatSpec = SUPPORTED_DOCUMENT_FORMATS[mimeType];
  const lastDot = filename.lastIndexOf(".");
  const ext = lastDot > 0 ? filename.slice(lastDot).toLowerCase() : "";

  if (!ext || !formatSpec.extensions.includes(ext)) {
    return {
      ok: false,
      error: {
        code: "unsupported_file_format",
        message: `File extension does not match the declared ${formatSpec.label} format.`,
      },
    };
  }

  if (!hasMatchingFileSignature(mimeType, candidate.headerBytes)) {
    return {
      ok: false,
      error: {
        code: "invalid_file",
        message: `File contents do not match a valid ${formatSpec.label} signature.`,
      },
    };
  }

  return {
    ok: true,
    data: {
      originalFilename: filename,
      mimeType,
      extension: formatSpec.canonicalExtension,
      fileSize: candidate.size,
    },
  };
}

/**
 * Validates filename, size, declared MIME type, file extension, and magic-byte signature
 * across the complete received file buffer.
 */
export function validateDocumentFile(
  candidate: DocumentFileCandidate
): FileValidationResult {
  const headerResult = validateDocumentFileHeader({
    originalFilename: candidate.originalFilename,
    mimeType: candidate.mimeType,
    size: candidate.size,
    headerBytes: candidate.bytes,
  });

  if (!headerResult.ok) {
    return headerResult;
  }

  if (candidate.size !== candidate.bytes.byteLength) {
    return {
      ok: false,
      error: {
        code: "invalid_file",
        message:
          "Uploaded file size does not match the received file contents.",
      },
    };
  }

  return {
    ok: true,
    data: {
      ...headerResult.data,
      bytes: candidate.bytes,
    },
  };
}
