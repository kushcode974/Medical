import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { mapDatabaseError, type DbError } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  DOCUMENT_SIGNED_URL_TTL_SECONDS,
  MEDICAL_DOCUMENT_BUCKET,
  createDocumentLinkSchema,
  documentFilterSchema,
  updateDocumentMetadataSchema,
  uploadDocumentMetadataSchema,
  uploadDocumentVersionSchema,
  validateDocumentFile,
  type DocumentFileCandidate,
  type DocumentFilterInput,
  type UpdateDocumentMetadataInput,
  type UploadDocumentMetadataInput,
} from "@/lib/validations/documents";
import { getPatientProfileByUserId } from "@/services/patient-profile.service";
import type {
  Database,
  DocumentLinkTargetType,
  DocumentMimeType,
  MedicalDocumentLinkRow,
  MedicalDocumentRow,
  MedicalDocumentUpdate,
  MedicalDocumentVersionRow,
  PatientProfileRow,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

const SAFE_DOCUMENT_SELECT_COLUMNS =
  "id, patient_id, related_condition_id, related_allergy_id, related_medication_id, related_encounter_id, title, category, original_filename, mime_type, file_size, document_date, issuing_organization, issuing_authority, description, source, verification_status, verified_by, verified_at, verification_notes, created_at, updated_at";

const uuidSchema = z.string().uuid("Invalid identifier format.");

export type MedicalDocumentSummary = Omit<MedicalDocumentRow, "storage_path">;

export type SafeDocumentVersionSummary = Omit<
  MedicalDocumentVersionRow,
  "storage_path"
>;

function toSafeDocumentVersion(
  row: Omit<MedicalDocumentVersionRow, "storage_path"> & {
    storage_path?: string;
  }
): SafeDocumentVersionSummary {
  const { storage_path: _omitted, ...safe } = row;
  void _omitted;
  return safe;
}

export type DocumentErrorCode =
  | "authentication_failure"
  | "patient_profile_not_found"
  | "invalid_file"
  | "invalid_metadata"
  | "unsupported_file_format"
  | "file_too_large"
  | "storage_upload_failure"
  | "metadata_insertion_failure"
  | "ownership_failure"
  | "signed_url_failure"
  | "storage_deletion_failure"
  | "metadata_deletion_failure";

export interface DocumentServiceError {
  code: DocumentErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
  causeCode?: DbError["code"];
  cleanupAttempted?: boolean;
  cleanupSucceeded?: boolean;
  partialFailure?: boolean;
  documentId?: string;
}

export type DocumentResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DocumentServiceError };

export interface UploadMedicalDocumentInput {
  file: DocumentFileCandidate;
  metadata: UploadDocumentMetadataInput | Record<string, unknown>;
  expectedUserId?: string;
}

export interface ListMedicalDocumentsResult {
  items: MedicalDocumentSummary[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface SignedDocumentAccess {
  signedUrl: string;
  expiresInSeconds: number;
  mimeType: DocumentMimeType;
  originalFilename: string;
}

interface VerifiedPatientContext {
  userId: string;
  profile: PatientProfileRow;
}

function toSafeMedicalDocument(
  row: Omit<MedicalDocumentRow, "storage_path"> & { storage_path?: string }
): MedicalDocumentSummary {
  const { storage_path: _omitted, ...safe } = row;
  void _omitted;
  return safe;
}

function sanitizePostgrestIlikeTerm(raw: string): string {
  return raw
    .trim()
    .replace(/[(),]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/\s+/g, " ")
    .trim();
}

function generatePrivateStoragePath(
  verifiedUserId: string,
  extension: string
): string {
  const randomName = crypto.randomUUID();
  return `${verifiedUserId}/${randomName}.${extension}`;
}

async function resolveAuthenticatedPatientContext(
  supabase: TypedSupabaseClient,
  expectedUserId?: string
): Promise<DocumentResult<VerifiedPatientContext>> {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !user.email_confirmed_at) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "You must be signed in with a verified account to access medical documents.",
        },
      };
    }

    if (expectedUserId && user.id !== expectedUserId) {
      return {
        ok: false,
        error: {
          code: "authentication_failure",
          message: "Authenticated session does not match the active patient account.",
        },
      };
    }

    const profileResult = await getPatientProfileByUserId(supabase, user.id);
    if (!profileResult.ok) {
      return {
        ok: false,
        error: {
          code: "patient_profile_not_found",
          message:
            profileResult.error.code === "missing_record"
              ? "Patient profile was not found. Complete account provisioning before managing documents."
              : profileResult.error.message,
          causeCode: profileResult.error.code,
        },
      };
    }

    return {
      ok: true,
      data: {
        userId: user.id,
        profile: profileResult.data,
      },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "authentication_failure",
        message: "Unable to verify your authenticated session right now.",
        causeCode: mapped.code,
      },
    };
  }
}

async function verifyOwnedConditionId(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedConditionId: string
): Promise<DocumentResult<true>> {
  try {
    const { data, error } = await supabase
      .from("medical_conditions")
      .select("id, patient_id")
      .eq("id", relatedConditionId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Unable to verify ownership of the selected medical condition.",
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== patientId) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "The linked medical condition could not be found in your patient records.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Unable to verify ownership of the selected medical condition.",
        causeCode: mapped.code,
      },
    };
  }
}

async function verifyOwnedAllergyId(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedAllergyId: string
): Promise<DocumentResult<true>> {
  try {
    const { data, error } = await supabase
      .from("patient_allergies")
      .select("id, patient_id")
      .eq("id", relatedAllergyId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Unable to verify ownership of the selected allergy or reaction record.",
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== patientId) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "The linked allergy or reaction record could not be found in your patient records.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message:
          "Unable to verify ownership of the selected allergy or reaction record.",
        causeCode: mapped.code,
      },
    };
  }
}

async function verifyOwnedMedicationId(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedMedicationId: string
): Promise<DocumentResult<true>> {
  try {
    const { data, error } = await supabase
      .from("patient_medications")
      .select("id, patient_id")
      .eq("id", relatedMedicationId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Unable to verify ownership of the selected medication record.",
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== patientId) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "The linked medication record could not be found in your patient records.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Unable to verify ownership of the selected medication record.",
        causeCode: mapped.code,
      },
    };
  }
}

async function verifyOwnedEncounterId(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedEncounterId: string
): Promise<DocumentResult<true>> {
  try {
    const { data, error } = await supabase
      .from("medical_encounters")
      .select("id, patient_id")
      .eq("id", relatedEncounterId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Unable to verify ownership of the selected medical encounter.",
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== patientId) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "The linked medical encounter could not be found in your patient records.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Unable to verify ownership of the selected medical encounter.",
        causeCode: mapped.code,
      },
    };
  }
}

async function verifyOwnedLabResultId(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedLabResultId: string
): Promise<DocumentResult<true>> {
  try {
    const { data, error } = await supabase
      .from("patient_laboratory_results")
      .select("id, patient_id")
      .eq("id", relatedLabResultId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Unable to verify ownership of the selected laboratory result.",
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== patientId) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "The linked laboratory result could not be found in your patient records.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Unable to verify ownership of the selected laboratory result.",
        causeCode: mapped.code,
      },
    };
  }
}

async function verifyOwnedMeasurementId(
  supabase: TypedSupabaseClient,
  patientId: string,
  relatedMeasurementId: string
): Promise<DocumentResult<true>> {
  try {
    const { data, error } = await supabase
      .from("patient_measurements")
      .select("id, patient_id")
      .eq("id", relatedMeasurementId)
      .eq("patient_id", patientId)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Unable to verify ownership of the selected medical measurement.",
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== patientId) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "The linked medical measurement could not be found in your patient records.",
        },
      };
    }

    return { ok: true, data: true };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Unable to verify ownership of the selected medical measurement.",
        causeCode: mapped.code,
      },
    };
  }
}

/**
 * Validates file + metadata, verifies condition ownership, uploads to private Storage
 * using a server-generated `<auth_uid>/<random_uuid>.<ext>` path, and persists metadata.
 * Attempts Storage object cleanup if metadata insertion fails.
 */
export async function uploadMedicalDocument(
  supabase: TypedSupabaseClient,
  input: UploadMedicalDocumentInput
): Promise<DocumentResult<MedicalDocumentSummary>> {
  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    input.expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const fileValidation = validateDocumentFile(input.file);
  if (!fileValidation.ok) {
    return { ok: false, error: fileValidation.error };
  }

  const provenanceCheck = validatePatientProvenanceInput(
    input.metadata as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceCheck.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceCheck.code === "unauthorized"
            ? "ownership_failure"
            : "invalid_metadata",
        message: provenanceCheck.message,
      },
    };
  }

  const parsedMetadata = uploadDocumentMetadataSchema.safeParse(input.metadata);
  if (!parsedMetadata.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Please review the highlighted document metadata fields.",
        fieldErrors: extractFieldErrors(parsedMetadata.error),
      },
    };
  }

  const { userId, profile } = contextResult.data;
  const validatedFile = fileValidation.data;
  const metadata = parsedMetadata.data;

  if (metadata.relatedConditionId) {
    const conditionCheck = await verifyOwnedConditionId(
      supabase,
      profile.id,
      metadata.relatedConditionId
    );
    if (!conditionCheck.ok) {
      return conditionCheck;
    }
  }

  if (metadata.relatedAllergyId) {
    const allergyCheck = await verifyOwnedAllergyId(
      supabase,
      profile.id,
      metadata.relatedAllergyId
    );
    if (!allergyCheck.ok) {
      return allergyCheck;
    }
  }

  if (metadata.relatedMedicationId) {
    const medicationCheck = await verifyOwnedMedicationId(
      supabase,
      profile.id,
      metadata.relatedMedicationId
    );
    if (!medicationCheck.ok) {
      return medicationCheck;
    }
  }

  if (metadata.relatedEncounterId) {
    const encounterCheck = await verifyOwnedEncounterId(
      supabase,
      profile.id,
      metadata.relatedEncounterId
    );
    if (!encounterCheck.ok) {
      return encounterCheck;
    }
  }

  if (metadata.relatedLabResultId) {
    const labCheck = await verifyOwnedLabResultId(
      supabase,
      profile.id,
      metadata.relatedLabResultId
    );
    if (!labCheck.ok) {
      return labCheck;
    }
  }

  if (metadata.relatedMeasurementId) {
    const measCheck = await verifyOwnedMeasurementId(
      supabase,
      profile.id,
      metadata.relatedMeasurementId
    );
    if (!measCheck.ok) {
      return measCheck;
    }
  }

  const storagePath = generatePrivateStoragePath(
    userId,
    validatedFile.extension
  );

  try {
    const { error: uploadError } = await supabase.storage
      .from(MEDICAL_DOCUMENT_BUCKET)
      .upload(storagePath, validatedFile.bytes, {
        contentType: validatedFile.mimeType,
        upsert: false,
      });

    if (uploadError) {
      return {
        ok: false,
        error: {
          code: "storage_upload_failure",
          message:
            "Unable to store the document file privately. Please try again.",
        },
      };
    }
  } catch {
    return {
      ok: false,
      error: {
        code: "storage_upload_failure",
        message:
          "Unable to store the document file privately. Please try again.",
      },
    };
  }

  try {
    const { data, error: insertError } = await supabase
      .from("medical_documents")
      .insert({
        patient_id: profile.id,
        related_condition_id: metadata.relatedConditionId,
        related_allergy_id: metadata.relatedAllergyId ?? null,
        related_medication_id: metadata.relatedMedicationId ?? null,
        related_encounter_id: metadata.relatedEncounterId ?? null,
        ...(metadata.relatedLabResultId !== undefined
          ? { related_lab_result_id: metadata.relatedLabResultId }
          : {}),
        ...(metadata.relatedMeasurementId !== undefined
          ? { related_measurement_id: metadata.relatedMeasurementId }
          : {}),
        title: metadata.title,
        category: metadata.category,
        original_filename: validatedFile.originalFilename,
        storage_path: storagePath,
        mime_type: validatedFile.mimeType,
        file_size: validatedFile.fileSize,
        document_date: metadata.documentDate,
        issuing_organization: metadata.issuingOrganization,
        issuing_authority: metadata.issuingAuthority,
        description: metadata.description,
        source: provenanceCheck.source,
        verification_status: "unverified",
      })
      .select(SAFE_DOCUMENT_SELECT_COLUMNS)
      .single();

    if (insertError || !data) {
      const mapped = mapDatabaseError(
        insertError ?? new Error("Metadata insert returned no row.")
      );
      let cleanupSucceeded = false;
      try {
        const { error: removeError } = await supabase.storage
          .from(MEDICAL_DOCUMENT_BUCKET)
          .remove([storagePath]);
        cleanupSucceeded = !removeError;
      } catch {
        cleanupSucceeded = false;
      }

      return {
        ok: false,
        error: {
          code: "metadata_insertion_failure",
          message:
            "Document details could not be saved after upload. Upload was rolled back.",
          causeCode: mapped.code,
          cleanupAttempted: true,
          cleanupSucceeded,
        },
      };
    }

    // Best-effort version v1 creation when Migration 0011 table is active
    try {
      await supabase.from("medical_document_versions").insert({
        patient_id: profile.id,
        document_id: data.id,
        version_number: 1,
        storage_path: storagePath,
        original_filename: validatedFile.originalFilename,
        mime_type: validatedFile.mimeType,
        file_size: validatedFile.fileSize,
        uploaded_by_user_id: userId,
        version_notes: metadata.versionNotes ?? "Initial uploaded version",
        is_latest: true,
      });
    } catch {
      // Migration 0011 optional before DB migration execution
    }

    return { ok: true, data: toSafeMedicalDocument(data) };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    let cleanupSucceeded = false;
    try {
      const { error: removeError } = await supabase.storage
        .from(MEDICAL_DOCUMENT_BUCKET)
        .remove([storagePath]);
      cleanupSucceeded = !removeError;
    } catch {
      cleanupSucceeded = false;
    }

    return {
      ok: false,
      error: {
        code: "metadata_insertion_failure",
        message:
          "Document details could not be saved after upload. Upload was rolled back.",
        causeCode: mapped.code,
        cleanupAttempted: true,
        cleanupSucceeded,
      },
    };
  }
}

/**
 * Lists documents strictly owned by the authenticated patient with search, category filter,
 * sorting (newest-first by default), and pagination.
 */
export async function listMedicalDocuments(
  supabase: TypedSupabaseClient,
  rawFilter?: Partial<DocumentFilterInput> | Record<string, unknown>,
  expectedUserId?: string
): Promise<DocumentResult<ListMedicalDocumentsResult>> {
  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const parsedFilter = documentFilterSchema.safeParse(rawFilter ?? {});
  if (!parsedFilter.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document search or filter parameters are invalid.",
        fieldErrors: extractFieldErrors(parsedFilter.error),
      },
    };
  }

  const { profile } = contextResult.data;
  const filter = parsedFilter.data;
  const from = (filter.page - 1) * filter.pageSize;
  const to = from + filter.pageSize - 1;

  try {
    let query = supabase
      .from("medical_documents")
      .select(SAFE_DOCUMENT_SELECT_COLUMNS, { count: "exact" })
      .eq("patient_id", profile.id);

    if (filter.category !== "all") {
      query = query.eq("category", filter.category);
    }

    if (filter.mimeType && filter.mimeType !== "all") {
      query = query.eq("mime_type", filter.mimeType);
    }

    if (filter.relatedEncounterId) {
      query = query.eq("related_encounter_id", filter.relatedEncounterId);
    }

    if (filter.relatedModule && filter.relatedModule !== "all") {
      const moduleColumnMap: Record<DocumentLinkTargetType, string> = {
        encounter: "related_encounter_id",
        medication: "related_medication_id",
        lab_result: "related_lab_result_id",
        measurement: "related_measurement_id",
        condition: "related_condition_id",
        allergy: "related_allergy_id",
      };
      query = query.not(moduleColumnMap[filter.relatedModule], "is", null);
    }

    if (filter.uploadedAfter) {
      query = query.gte("created_at", `${filter.uploadedAfter}T00:00:00Z`);
    }
    if (filter.uploadedBefore) {
      query = query.lte("created_at", `${filter.uploadedBefore}T23:59:59.999Z`);
    }
    if (filter.documentDateAfter) {
      query = query.gte("document_date", filter.documentDateAfter);
    }
    if (filter.documentDateBefore) {
      query = query.lte("document_date", filter.documentDateBefore);
    }

    if (filter.query.length > 0) {
      const sanitized = sanitizePostgrestIlikeTerm(filter.query);
      if (sanitized.length > 0) {
        const pattern = `%${sanitized}%`;
        query = query.or(
          `title.ilike.${pattern},original_filename.ilike.${pattern},issuing_organization.ilike.${pattern}`
        );
      }
    }

    switch (filter.sortBy) {
      case "uploaded_asc":
        query = query.order("created_at", { ascending: true });
        break;
      case "document_date_desc":
        query = query
          .order("document_date", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false });
        break;
      case "title_asc":
        query = query
          .order("title", { ascending: true })
          .order("created_at", { ascending: false });
        break;
      case "uploaded_desc":
      default:
        query = query.order("created_at", { ascending: false });
        break;
    }

    const { data, count, error } = await query.range(from, to);

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code:
            mapped.code === "unauthorized"
              ? "ownership_failure"
              : "invalid_metadata",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    const items = (data ?? []).map(toSafeMedicalDocument);
    return {
      ok: true,
      data: {
        items,
        totalCount: count ?? items.length,
        page: filter.page,
        pageSize: filter.pageSize,
      },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}

/**
 * Retrieves safe metadata for a single document owned by the authenticated patient.
 */
export async function getMedicalDocumentById(
  supabase: TypedSupabaseClient,
  documentId: string,
  expectedUserId?: string
): Promise<DocumentResult<MedicalDocumentSummary>> {
  const parsedId = uuidSchema.safeParse(documentId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document identifier is invalid.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { profile } = contextResult.data;

  try {
    const { data, error } = await supabase
      .from("medical_documents")
      .select(SAFE_DOCUMENT_SELECT_COLUMNS)
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (!data || data.patient_id !== profile.id) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Medical document was not found for your account.",
        },
      };
    }

    return { ok: true, data: toSafeMedicalDocument(data) };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}

/**
 * Generates a short-lived signed URL for preview or download after server-side ownership checks.
 * Never accepts arbitrary Storage paths from callers.
 */
export async function createDocumentSignedUrl(
  supabase: TypedSupabaseClient,
  documentId: string,
  options?: {
    download?: boolean;
    expiresInSeconds?: number;
    expectedUserId?: string;
  }
): Promise<DocumentResult<SignedDocumentAccess>> {
  const parsedId = uuidSchema.safeParse(documentId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document identifier is invalid.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    options?.expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { userId, profile } = contextResult.data;
  const rawTtl = options?.expiresInSeconds ?? DOCUMENT_SIGNED_URL_TTL_SECONDS;
  const expiresInSeconds = Math.min(300, Math.max(30, Math.floor(rawTtl)));

  try {
    const { data: doc, error: fetchError } = await supabase
      .from("medical_documents")
      .select("id, patient_id, storage_path, original_filename, mime_type")
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      const mapped = mapDatabaseError(fetchError);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (
      !doc ||
      doc.patient_id !== profile.id ||
      !doc.storage_path.startsWith(`${userId}/`)
    ) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Medical document was not found for your account.",
        },
      };
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from(MEDICAL_DOCUMENT_BUCKET)
      .createSignedUrl(
        doc.storage_path,
        expiresInSeconds,
        options?.download ? { download: doc.original_filename } : undefined
      );

    if (signedError || !signedData?.signedUrl) {
      return {
        ok: false,
        error: {
          code: "signed_url_failure",
          message: "Unable to create a temporary secure link for this document.",
        },
      };
    }

    return {
      ok: true,
      data: {
        signedUrl: signedData.signedUrl,
        expiresInSeconds,
        mimeType: doc.mime_type,
        originalFilename: doc.original_filename,
      },
    };
  } catch {
    return {
      ok: false,
      error: {
        code: "signed_url_failure",
        message: "Unable to create a temporary secure link for this document.",
      },
    };
  }
}

/**
 * Updates only the 7 permitted metadata fields on a patient-owned document,
 * matching Migration 0004 column-level UPDATE privileges.
 */
export async function updateMedicalDocumentMetadata(
  supabase: TypedSupabaseClient,
  documentId: string,
  input: UpdateDocumentMetadataInput | Record<string, unknown>,
  expectedUserId?: string
): Promise<DocumentResult<MedicalDocumentSummary>> {
  const parsedId = uuidSchema.safeParse(documentId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document identifier is invalid.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const parsedInput = updateDocumentMetadataSchema.safeParse(input);
  if (!parsedInput.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Please review the highlighted document metadata fields.",
        fieldErrors: extractFieldErrors(parsedInput.error),
      },
    };
  }

  if (parsedInput.data.source) {
    const provenanceCheck = validatePatientProvenanceInput(
      { source: parsedInput.data.source },
      { defaultSource: "patient_reported" }
    );
    if (!provenanceCheck.ok) {
      return {
        ok: false,
        error: {
          code:
            provenanceCheck.code === "unauthorized"
              ? "ownership_failure"
              : "invalid_metadata",
          message: provenanceCheck.message,
        },
      };
    }
  }

  const { profile } = contextResult.data;
  const validated = parsedInput.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_documents")
      .select("id, patient_id, source, verification_status")
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      const mapped = mapDatabaseError(fetchError);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (!existing || existing.patient_id !== profile.id) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Medical document was not found for your account.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "edit",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mutationPolicy.message,
        },
      };
    }

    if (validated.relatedConditionId) {
      const conditionCheck = await verifyOwnedConditionId(
        supabase,
        profile.id,
        validated.relatedConditionId
      );
      if (!conditionCheck.ok) {
        return conditionCheck;
      }
    }

    if (validated.relatedAllergyId) {
      const allergyCheck = await verifyOwnedAllergyId(
        supabase,
        profile.id,
        validated.relatedAllergyId
      );
      if (!allergyCheck.ok) {
        return allergyCheck;
      }
    }

    if (validated.relatedMedicationId) {
      const medicationCheck = await verifyOwnedMedicationId(
        supabase,
        profile.id,
        validated.relatedMedicationId
      );
      if (!medicationCheck.ok) {
        return medicationCheck;
      }
    }

    if (validated.relatedEncounterId) {
      const encounterCheck = await verifyOwnedEncounterId(
        supabase,
        profile.id,
        validated.relatedEncounterId
      );
      if (!encounterCheck.ok) {
        return encounterCheck;
      }
    }

    if (validated.relatedLabResultId) {
      const labCheck = await verifyOwnedLabResultId(
        supabase,
        profile.id,
        validated.relatedLabResultId
      );
      if (!labCheck.ok) {
        return labCheck;
      }
    }

    if (validated.relatedMeasurementId) {
      const measCheck = await verifyOwnedMeasurementId(
        supabase,
        profile.id,
        validated.relatedMeasurementId
      );
      if (!measCheck.ok) {
        return measCheck;
      }
    }

    const whitelistedUpdate: MedicalDocumentUpdate = {
      title: validated.title,
      category: validated.category,
      document_date: validated.documentDate,
      issuing_organization: validated.issuingOrganization,
      issuing_authority: validated.issuingAuthority,
      description: validated.description,
      related_condition_id: validated.relatedConditionId,
      ...(validated.relatedAllergyId !== undefined
        ? { related_allergy_id: validated.relatedAllergyId }
        : {}),
      ...(validated.relatedMedicationId !== undefined
        ? { related_medication_id: validated.relatedMedicationId }
        : {}),
      ...(validated.relatedEncounterId !== undefined
        ? { related_encounter_id: validated.relatedEncounterId }
        : {}),
      ...(validated.relatedLabResultId !== undefined
        ? { related_lab_result_id: validated.relatedLabResultId }
        : {}),
      ...(validated.relatedMeasurementId !== undefined
        ? { related_measurement_id: validated.relatedMeasurementId }
        : {}),
      ...(validated.source
        ? {
            source: resolvePreservedSourceOnUpdate(
              existing.source,
              validated.source,
              validated.source
            ),
          }
        : {}),
    };

    const { data: updated, error: updateError } = await supabase
      .from("medical_documents")
      .update(whitelistedUpdate)
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .select(SAFE_DOCUMENT_SELECT_COLUMNS)
      .single();

    if (updateError || !updated) {
      const mapped = mapDatabaseError(
        updateError ?? new Error("Metadata update returned no row.")
      );
      return {
        ok: false,
        error: {
          code:
            mapped.code === "unauthorized"
              ? "ownership_failure"
              : "invalid_metadata",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    return { ok: true, data: toSafeMedicalDocument(updated) };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}

/**
 * Deletes the private Storage object first, then deletes its metadata row.
 * Never deletes metadata if Storage deletion fails, and reports partial failure clearly
 * if metadata deletion fails after Storage deletion succeeded.
 */
export async function deleteMedicalDocument(
  supabase: TypedSupabaseClient,
  documentId: string,
  expectedUserId?: string
): Promise<DocumentResult<{ deletedId: string }>> {
  const parsedId = uuidSchema.safeParse(documentId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document identifier is invalid.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { userId, profile } = contextResult.data;

  let targetDoc: {
    id: string;
    patient_id: string;
    storage_path: string;
    source?: string | null;
    verification_status?: string | null;
  } | null = null;

  try {
    const { data, error: fetchError } = await supabase
      .from("medical_documents")
      .select("id, patient_id, storage_path, source, verification_status")
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      const mapped = mapDatabaseError(fetchError);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    targetDoc = data;
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }

  if (
    !targetDoc ||
    targetDoc.patient_id !== profile.id ||
    !targetDoc.storage_path.startsWith(`${userId}/`)
  ) {
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Medical document was not found for your account.",
      },
    };
  }

  const mutationPolicy = evaluatePatientRecordMutationPolicy({
    existingSource: targetDoc.source,
    existingVerificationStatus: targetDoc.verification_status,
    operation: "delete",
  });
  if (!mutationPolicy.allowed) {
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: mutationPolicy.message,
      },
    };
  }

  // Protect documents with multi-version history or multi-record vault links unless unlinked first
  try {
    const [linksRes, versionsRes] = await Promise.all([
      supabase
        .from("medical_document_links")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profile.id)
        .eq("document_id", parsedId.data),
      supabase
        .from("medical_document_versions")
        .select("id", { count: "exact", head: true })
        .eq("patient_id", profile.id)
        .eq("document_id", parsedId.data),
    ]);

    if (!linksRes.error && (linksRes.count ?? 0) > 0) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "This document is linked to one or more medical records. Remove those record associations before deleting it.",
        },
      };
    }

    if (!versionsRes.error && (versionsRes.count ?? 0) > 1) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message:
            "Documents with multiple historical versions cannot be deleted directly so version history stays preserved.",
        },
      };
    }
  } catch {
    // Graceful when Migration 0011 tables are not present yet
  }

  try {
    const { error: storageError } = await supabase.storage
      .from(MEDICAL_DOCUMENT_BUCKET)
      .remove([targetDoc.storage_path]);

    if (storageError) {
      return {
        ok: false,
        error: {
          code: "storage_deletion_failure",
          message:
            "Unable to remove the stored document file. Your document record was preserved.",
          documentId: parsedId.data,
        },
      };
    }
  } catch {
    return {
      ok: false,
      error: {
        code: "storage_deletion_failure",
        message:
          "Unable to remove the stored document file. Your document record was preserved.",
        documentId: parsedId.data,
      },
    };
  }

  try {
    const { data: deletedRows, error: deleteError } = await supabase
      .from("medical_documents")
      .delete()
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .select("id");

    if (deleteError || !deletedRows || deletedRows.length === 0) {
      const mapped = mapDatabaseError(
        deleteError ?? new Error("Metadata delete affected 0 rows.")
      );
      return {
        ok: false,
        error: {
          code: "metadata_deletion_failure",
          message:
            "The stored document file was removed, but its metadata record could not be deleted.",
          causeCode: mapped.code,
          partialFailure: true,
          documentId: parsedId.data,
        },
      };
    }

    return { ok: true, data: { deletedId: parsedId.data } };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "metadata_deletion_failure",
        message:
          "The stored document file was removed, but its metadata record could not be deleted.",
        causeCode: mapped.code,
        partialFailure: true,
        documentId: parsedId.data,
      },
    };
  }
}

export async function updateMedicalDocumentAssociation(
  supabase: TypedSupabaseClient,
  documentId: string,
  association:
    | { targetType: "condition"; targetId: string | null }
    | { targetType: "allergy"; targetId: string | null }
    | { targetType: "medication"; targetId: string | null }
    | { targetType: "encounter"; targetId: string | null },
  expectedUserId?: string
): Promise<DocumentResult<MedicalDocumentSummary>> {
  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const parsedDocId = uuidSchema.safeParse(documentId);
  if (!parsedDocId.success) {
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: "Invalid medical document identifier.",
      },
    };
  }

  if (association.targetId !== null) {
    const parsedTargetId = uuidSchema.safeParse(association.targetId);
    if (!parsedTargetId.success) {
      return {
        ok: false,
        error: {
          code: "invalid_metadata",
          message:
            association.targetType === "condition"
              ? "Invalid medical condition identifier."
              : association.targetType === "allergy"
                ? "Invalid allergy record identifier."
                : association.targetType === "medication"
                  ? "Invalid medication record identifier."
                  : "Invalid medical encounter identifier.",
        },
      };
    }
  }

  const { profile } = contextResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("medical_documents")
      .select("id, patient_id")
      .eq("id", parsedDocId.data)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      const mapped = mapDatabaseError(fetchError);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (!existing || existing.patient_id !== profile.id) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Medical document was not found for your account.",
        },
      };
    }

    if (association.targetId !== null) {
      if (association.targetType === "condition") {
        const check = await verifyOwnedConditionId(
          supabase,
          profile.id,
          association.targetId
        );
        if (!check.ok) {
          return check;
        }
      } else if (association.targetType === "allergy") {
        const check = await verifyOwnedAllergyId(
          supabase,
          profile.id,
          association.targetId
        );
        if (!check.ok) {
          return check;
        }
      } else if (association.targetType === "medication") {
        const check = await verifyOwnedMedicationId(
          supabase,
          profile.id,
          association.targetId
        );
        if (!check.ok) {
          return check;
        }
      } else {
        const check = await verifyOwnedEncounterId(
          supabase,
          profile.id,
          association.targetId
        );
        if (!check.ok) {
          return check;
        }
      }
    }

    const updatePayload: MedicalDocumentUpdate =
      association.targetType === "condition"
        ? { related_condition_id: association.targetId }
        : association.targetType === "allergy"
          ? { related_allergy_id: association.targetId }
          : association.targetType === "medication"
            ? { related_medication_id: association.targetId }
            : { related_encounter_id: association.targetId };

    const { data: updated, error: updateError } = await supabase
      .from("medical_documents")
      .update(updatePayload)
      .eq("id", parsedDocId.data)
      .eq("patient_id", profile.id)
      .select(SAFE_DOCUMENT_SELECT_COLUMNS)
      .single();

    if (updateError || !updated) {
      const mapped = mapDatabaseError(
        updateError ?? new Error("Association update returned no row.")
      );
      return {
        ok: false,
        error: {
          code:
            mapped.code === "unauthorized"
              ? "ownership_failure"
              : "invalid_metadata",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    return { ok: true, data: toSafeMedicalDocument(updated) };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}

export interface DocumentVaultEnhancementsData {
  linksByDocument: Record<string, MedicalDocumentLinkRow[]>;
  versionsByDocument: Record<string, SafeDocumentVersionSummary[]>;
  enhancedTablesAvailable: {
    links: boolean;
    versions: boolean;
  };
}

/**
 * Loads patient-scoped multi-record document links and version history safely.
 * Degrades cleanly if Migration 0011 has not yet been applied remotely.
 */
export async function listDocumentLinksAndVersions(
  supabase: TypedSupabaseClient,
  expectedUserId?: string
): Promise<DocumentResult<DocumentVaultEnhancementsData>> {
  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { profile } = contextResult.data;
  const linksByDocument: Record<string, MedicalDocumentLinkRow[]> = {};
  const versionsByDocument: Record<string, SafeDocumentVersionSummary[]> = {};
  let linksAvailable = false;
  let versionsAvailable = false;

  try {
    const linksRes = await supabase
      .from("medical_document_links")
      .select("*")
      .eq("patient_id", profile.id)
      .order("created_at", { ascending: false });

    if (!linksRes.error) {
      linksAvailable = true;
      for (const link of linksRes.data ?? []) {
        const list = linksByDocument[link.document_id] ?? [];
        list.push(link);
        linksByDocument[link.document_id] = list;
      }
    }
  } catch {
    linksAvailable = false;
  }

  try {
    const versionsRes = await supabase
      .from("medical_document_versions")
      .select(
        "id, patient_id, document_id, version_number, original_filename, mime_type, file_size, uploaded_by_user_id, version_notes, is_latest, created_at"
      )
      .eq("patient_id", profile.id)
      .order("version_number", { ascending: false });

    if (!versionsRes.error) {
      versionsAvailable = true;
      for (const ver of versionsRes.data ?? []) {
        const safeVer = toSafeDocumentVersion(ver);
        const list = versionsByDocument[safeVer.document_id] ?? [];
        list.push(safeVer);
        versionsByDocument[safeVer.document_id] = list;
      }
    }
  } catch {
    versionsAvailable = false;
  }

  return {
    ok: true,
    data: {
      linksByDocument,
      versionsByDocument,
      enhancedTablesAvailable: {
        links: linksAvailable,
        versions: versionsAvailable,
      },
    },
  };
}

/**
 * Adds a same-patient multi-record supporting link without duplicating stored files.
 */
export async function addDocumentRecordLink(
  supabase: TypedSupabaseClient,
  rawInput: Record<string, unknown>,
  expectedUserId?: string
): Promise<DocumentResult<MedicalDocumentLinkRow>> {
  const parsed = createDocumentLinkSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message:
          parsed.error.issues[0]?.message ??
          "Invalid document link parameters.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { profile } = contextResult.data;
  const { documentId, targetType, targetId, relationshipNote } = parsed.data;

  try {
    const { data: doc, error: docError } = await supabase
      .from("medical_documents")
      .select("id, patient_id")
      .eq("id", documentId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (docError) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapDatabaseError(docError).message,
        },
      };
    }

    if (!doc || doc.patient_id !== profile.id) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Medical document was not found for your account.",
        },
      };
    }

    const ownershipCheck =
      targetType === "condition"
        ? await verifyOwnedConditionId(supabase, profile.id, targetId)
        : targetType === "allergy"
          ? await verifyOwnedAllergyId(supabase, profile.id, targetId)
          : targetType === "medication"
            ? await verifyOwnedMedicationId(supabase, profile.id, targetId)
            : targetType === "encounter"
              ? await verifyOwnedEncounterId(supabase, profile.id, targetId)
              : targetType === "lab_result"
                ? await verifyOwnedLabResultId(supabase, profile.id, targetId)
                : await verifyOwnedMeasurementId(supabase, profile.id, targetId);

    if (!ownershipCheck.ok) {
      return ownershipCheck;
    }

    const { data, error } = await supabase
      .from("medical_document_links")
      .insert({
        patient_id: profile.id,
        document_id: documentId,
        target_type: targetType,
        target_id: targetId,
        relationship_note: relationshipNote,
      })
      .select("*")
      .single();

    if (error || !data) {
      const mapped = mapDatabaseError(error ?? new Error("Link insert failed."));
      return {
        ok: false,
        error: {
          code:
            mapped.code === "unauthorized"
              ? "ownership_failure"
              : "invalid_metadata",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    return { ok: true, data };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}

export async function removeDocumentRecordLink(
  supabase: TypedSupabaseClient,
  linkId: string,
  expectedUserId?: string
): Promise<DocumentResult<{ deletedLinkId: string }>> {
  const parsedId = uuidSchema.safeParse(linkId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document link identifier is invalid.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { profile } = contextResult.data;

  try {
    const { data, error } = await supabase
      .from("medical_document_links")
      .delete()
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .select("id")
      .maybeSingle();

    if (error) {
      const mapped = mapDatabaseError(error);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (!data) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Document relationship could not be found in your account.",
        },
      };
    }

    return { ok: true, data: { deletedLinkId: parsedId.data } };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }
}

/**
 * Uploads an updated file version for an existing document while keeping every prior version
 * and original Storage object preserved cleanly inside the private bucket.
 */
export async function uploadMedicalDocumentVersion(
  supabase: TypedSupabaseClient,
  input: {
    documentId: string;
    file: DocumentFileCandidate;
    versionNotes?: string | null;
    expectedUserId?: string;
  }
): Promise<DocumentResult<SafeDocumentVersionSummary>> {
  const parsedMeta = uploadDocumentVersionSchema.safeParse({
    documentId: input.documentId,
    versionNotes: input.versionNotes,
  });
  if (!parsedMeta.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message:
          parsedMeta.error.issues[0]?.message ?? "Invalid version metadata.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    input.expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const fileValidation = validateDocumentFile(input.file);
  if (!fileValidation.ok) {
    return { ok: false, error: fileValidation.error };
  }

  const { userId, profile } = contextResult.data;
  const validatedFile = fileValidation.data;
  const { documentId, versionNotes } = parsedMeta.data;

  try {
    const { data: doc, error: docError } = await supabase
      .from("medical_documents")
      .select("id, patient_id")
      .eq("id", documentId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (docError) {
      const mapped = mapDatabaseError(docError);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (!doc || doc.patient_id !== profile.id) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Target medical document was not found for your account.",
        },
      };
    }
  } catch (err) {
    const mapped = mapDatabaseError(err);
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: mapped.message,
        causeCode: mapped.code,
      },
    };
  }

  const storagePath = generatePrivateStoragePath(
    userId,
    validatedFile.extension
  );

  try {
    const { error: uploadError } = await supabase.storage
      .from(MEDICAL_DOCUMENT_BUCKET)
      .upload(storagePath, validatedFile.bytes, {
        contentType: validatedFile.mimeType,
        upsert: false,
      });

    if (uploadError) {
      return {
        ok: false,
        error: {
          code: "storage_upload_failure",
          message:
            "Unable to upload the new document version privately. Please try again.",
        },
      };
    }
  } catch {
    return {
      ok: false,
      error: {
        code: "storage_upload_failure",
        message:
          "Unable to upload the new document version privately. Please try again.",
      },
    };
  }

  try {
    const { data, error: insertError } = await supabase
      .from("medical_document_versions")
      .insert({
        patient_id: profile.id,
        document_id: documentId,
        storage_path: storagePath,
        original_filename: validatedFile.originalFilename,
        mime_type: validatedFile.mimeType,
        file_size: validatedFile.fileSize,
        uploaded_by_user_id: userId,
        version_notes: versionNotes,
      })
      .select(
        "id, patient_id, document_id, version_number, original_filename, mime_type, file_size, uploaded_by_user_id, version_notes, is_latest, created_at"
      )
      .single();

    if (insertError || !data) {
      const mapped = mapDatabaseError(
        insertError ?? new Error("Version metadata insert returned no row.")
      );
      let cleanupSucceeded = false;
      try {
        const { error: removeError } = await supabase.storage
          .from(MEDICAL_DOCUMENT_BUCKET)
          .remove([storagePath]);
        cleanupSucceeded = !removeError;
      } catch {
        cleanupSucceeded = false;
      }

      return {
        ok: false,
        error: {
          code: "metadata_insertion_failure",
          message:
            "Unable to record the new version metadata. Uploaded file was cleaned up safely.",
          causeCode: mapped.code,
          cleanupAttempted: true,
          cleanupSucceeded,
        },
      };
    }

    return { ok: true, data: toSafeDocumentVersion(data) };
  } catch (err) {
    const mapped = mapDatabaseError(err);
    let cleanupSucceeded = false;
    try {
      const { error: removeError } = await supabase.storage
        .from(MEDICAL_DOCUMENT_BUCKET)
        .remove([storagePath]);
      cleanupSucceeded = !removeError;
    } catch {
      cleanupSucceeded = false;
    }

    return {
      ok: false,
      error: {
        code: "metadata_insertion_failure",
        message: mapped.message,
        causeCode: mapped.code,
        cleanupAttempted: true,
        cleanupSucceeded,
      },
    };
  }
}

/**
 * Generates a short-lived signed URL for a specific historical document version
 * after strict patient ownership and path prefix validation.
 */
export async function createDocumentVersionSignedUrl(
  supabase: TypedSupabaseClient,
  versionId: string,
  options?: {
    download?: boolean;
    expiresInSeconds?: number;
    expectedUserId?: string;
  }
): Promise<DocumentResult<SignedDocumentAccess>> {
  const parsedId = uuidSchema.safeParse(versionId);
  if (!parsedId.success) {
    return {
      ok: false,
      error: {
        code: "invalid_metadata",
        message: "Document version identifier is invalid.",
      },
    };
  }

  const contextResult = await resolveAuthenticatedPatientContext(
    supabase,
    options?.expectedUserId
  );
  if (!contextResult.ok) {
    return contextResult;
  }

  const { userId, profile } = contextResult.data;
  const rawTtl = options?.expiresInSeconds ?? DOCUMENT_SIGNED_URL_TTL_SECONDS;
  const expiresInSeconds = Math.min(300, Math.max(30, Math.floor(rawTtl)));

  try {
    const { data: ver, error: fetchError } = await supabase
      .from("medical_document_versions")
      .select("id, patient_id, storage_path, original_filename, mime_type")
      .eq("id", parsedId.data)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      const mapped = mapDatabaseError(fetchError);
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: mapped.message,
          causeCode: mapped.code,
        },
      };
    }

    if (
      !ver ||
      ver.patient_id !== profile.id ||
      !ver.storage_path.startsWith(`${userId}/`)
    ) {
      return {
        ok: false,
        error: {
          code: "ownership_failure",
          message: "Document version was not found for your account.",
        },
      };
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from(MEDICAL_DOCUMENT_BUCKET)
      .createSignedUrl(
        ver.storage_path,
        expiresInSeconds,
        options?.download ? { download: ver.original_filename } : undefined
      );

    if (signedError || !signedData?.signedUrl) {
      return {
        ok: false,
        error: {
          code: "signed_url_failure",
          message:
            "Unable to create a temporary secure link for this document version.",
        },
      };
    }

    return {
      ok: true,
      data: {
        signedUrl: signedData.signedUrl,
        expiresInSeconds,
        mimeType: ver.mime_type,
        originalFilename: ver.original_filename,
      },
    };
  } catch {
    return {
      ok: false,
      error: {
        code: "signed_url_failure",
        message:
          "Unable to create a temporary secure link for this document version.",
      },
    };
  }
}
