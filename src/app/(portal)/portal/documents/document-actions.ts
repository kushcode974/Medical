import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentFilterInput } from "@/lib/validations/documents";
import {
  createDocumentSignedUrl,
  deleteMedicalDocument,
  listMedicalDocuments,
  updateMedicalDocumentAssociation,
  updateMedicalDocumentMetadata,
  type DocumentResult,
  type ListMedicalDocumentsResult,
  type MedicalDocumentSummary,
  type SignedDocumentAccess,
} from "@/services/medical-documents.service";
import type { Database } from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export async function fetchDocumentsListCore(
  supabase: TypedSupabaseClient,
  rawFilter?: Partial<DocumentFilterInput> | Record<string, unknown>,
  expectedUserId?: string
): Promise<DocumentResult<ListMedicalDocumentsResult>> {
  return listMedicalDocuments(supabase, rawFilter, expectedUserId);
}

export async function getSignedDocumentAccessCore(
  supabase: TypedSupabaseClient,
  documentId: string,
  options?: {
    download?: boolean;
    expiresInSeconds?: number;
    expectedUserId?: string;
  }
): Promise<DocumentResult<SignedDocumentAccess>> {
  return createDocumentSignedUrl(supabase, documentId, options);
}

export async function updateDocumentMetadataCore(
  supabase: TypedSupabaseClient,
  documentId: string,
  input: Record<string, unknown>,
  expectedUserId?: string
): Promise<DocumentResult<MedicalDocumentSummary>> {
  return updateMedicalDocumentMetadata(
    supabase,
    documentId,
    input,
    expectedUserId
  );
}

export async function deleteDocumentCore(
  supabase: TypedSupabaseClient,
  documentId: string,
  expectedUserId?: string
): Promise<DocumentResult<{ deletedId: string }>> {
  return deleteMedicalDocument(supabase, documentId, expectedUserId);
}

export async function updateDocumentAssociationCore(
  supabase: TypedSupabaseClient,
  documentId: string,
  association:
    | { targetType: "condition"; targetId: string | null }
    | { targetType: "allergy"; targetId: string | null }
    | { targetType: "medication"; targetId: string | null }
    | { targetType: "encounter"; targetId: string | null },
  expectedUserId?: string
): Promise<DocumentResult<MedicalDocumentSummary>> {
  return updateMedicalDocumentAssociation(
    supabase,
    documentId,
    association,
    expectedUserId
  );
}
