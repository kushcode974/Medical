"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DOCUMENT_SIGNED_URL_TTL_SECONDS,
  type DocumentFilterInput,
} from "@/lib/validations/documents";
import {
  addDocumentRecordLink,
  createDocumentVersionSignedUrl,
  listDocumentLinksAndVersions,
  removeDocumentRecordLink,
  type DocumentResult,
  type DocumentVaultEnhancementsData,
  type ListMedicalDocumentsResult,
  type MedicalDocumentSummary,
  type SignedDocumentAccess,
} from "@/services/medical-documents.service";
import type { MedicalDocumentLinkRow } from "@/types/database";
import {
  deleteDocumentCore,
  fetchDocumentsListCore,
  getSignedDocumentAccessCore,
  updateDocumentAssociationCore,
  updateDocumentMetadataCore,
} from "./document-actions";

async function requireVerifiedActionContext() {
  if (!isSupabaseConfigured()) {
    return {
      ok: false as const,
      error: {
        code: "authentication_failure" as const,
        message: "MedPass document storage is not configured in this environment.",
      },
    };
  }

  const user = await getCurrentUser();
  if (!user || !user.email_confirmed_at) {
    return {
      ok: false as const,
      error: {
        code: "authentication_failure" as const,
        message:
          "Your MedPass sign-in session has expired or needs verification. Sign in again to continue.",
      },
    };
  }

  const supabase = await createSupabaseServerClient();
  return {
    ok: true as const,
    supabase,
    userId: user.id,
  };
}

export async function listDocumentsAction(
  filter?: Partial<DocumentFilterInput>
): Promise<DocumentResult<ListMedicalDocumentsResult>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  return fetchDocumentsListCore(ctx.supabase, filter, ctx.userId);
}

export async function getDocumentPreviewUrlAction(
  documentId: string
): Promise<DocumentResult<SignedDocumentAccess>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  return getSignedDocumentAccessCore(ctx.supabase, documentId, {
    download: false,
    expiresInSeconds: DOCUMENT_SIGNED_URL_TTL_SECONDS,
    expectedUserId: ctx.userId,
  });
}

export async function getDocumentDownloadUrlAction(
  documentId: string
): Promise<DocumentResult<SignedDocumentAccess>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  return getSignedDocumentAccessCore(ctx.supabase, documentId, {
    download: true,
    expiresInSeconds: DOCUMENT_SIGNED_URL_TTL_SECONDS,
    expectedUserId: ctx.userId,
  });
}

export async function updateDocumentMetadataAction(
  documentId: string,
  input: Record<string, unknown>
): Promise<DocumentResult<MedicalDocumentSummary>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  const result = await updateDocumentMetadataCore(
    ctx.supabase,
    documentId,
    input,
    ctx.userId
  );

  if (result.ok) {
    revalidatePath("/portal/documents");
    revalidatePath("/portal");
    revalidatePath("/portal/health-passport");
    revalidatePath("/portal/medical-history");
    revalidatePath("/portal/allergies");
    revalidatePath("/portal/medications");
    revalidatePath("/portal/encounters");
    revalidatePath("/portal/measurements");
    revalidatePath("/portal/laboratory");
    revalidatePath("/portal/timeline");
  }

  return result;
}

export async function deleteDocumentAction(
  documentId: string
): Promise<DocumentResult<{ deletedId: string }>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  const result = await deleteDocumentCore(ctx.supabase, documentId, ctx.userId);

  if (result.ok) {
    revalidatePath("/portal/documents");
    revalidatePath("/portal");
    revalidatePath("/portal/health-passport");
    revalidatePath("/portal/medical-history");
    revalidatePath("/portal/allergies");
    revalidatePath("/portal/medications");
    revalidatePath("/portal/encounters");
    revalidatePath("/portal/measurements");
    revalidatePath("/portal/laboratory");
    revalidatePath("/portal/timeline");
    return result;
  }

  if (result.error.partialFailure) {
    // Log minimal non-sensitive reconciliation identifier server-side only.
    console.error("[MedPass] Partial document deletion requires reconciliation", {
      documentId: result.error.documentId ?? documentId,
      causeCode: result.error.causeCode ?? "unknown",
    });
  }

  // Strip internal causeCode / documentId before returning to the browser.
  return {
    ok: false,
    error: {
      code: result.error.code,
      message: result.error.message,
      ...(result.error.partialFailure ? { partialFailure: true } : {}),
    },
  };
}

export async function updateDocumentAssociationAction(
  documentId: string,
  targetType: "condition" | "allergy" | "medication" | "encounter",
  targetId: string | null
): Promise<DocumentResult<MedicalDocumentSummary>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  const result = await updateDocumentAssociationCore(
    ctx.supabase,
    documentId,
    { targetType, targetId },
    ctx.userId
  );

  if (result.ok) {
    revalidatePath("/portal/documents");
    revalidatePath("/portal");
    revalidatePath("/portal/health-passport");
    revalidatePath("/portal/medical-history");
    revalidatePath("/portal/allergies");
    revalidatePath("/portal/medications");
    revalidatePath("/portal/encounters");
    revalidatePath("/portal/measurements");
    revalidatePath("/portal/laboratory");
    revalidatePath("/portal/timeline");
  }

  return result;
}

function revalidateVaultAndClinicalRoutes() {
  revalidatePath("/portal/documents");
  revalidatePath("/portal");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/allergies");
  revalidatePath("/portal/medications");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/measurements");
  revalidatePath("/portal/laboratory");
  revalidatePath("/portal/timeline");
}

export async function getDocumentVaultEnhancementsAction(): Promise<
  DocumentResult<DocumentVaultEnhancementsData>
> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  return listDocumentLinksAndVersions(ctx.supabase, ctx.userId);
}

export async function addDocumentRecordLinkAction(input: {
  documentId: string;
  targetType: string;
  targetId: string;
  relationshipNote?: string | null;
}): Promise<DocumentResult<MedicalDocumentLinkRow>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  const result = await addDocumentRecordLink(ctx.supabase, input, ctx.userId);
  if (result.ok) {
    revalidateVaultAndClinicalRoutes();
  }
  return result;
}

export async function removeDocumentRecordLinkAction(
  linkId: string
): Promise<DocumentResult<{ deletedLinkId: string }>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  const result = await removeDocumentRecordLink(ctx.supabase, linkId, ctx.userId);
  if (result.ok) {
    revalidateVaultAndClinicalRoutes();
  }
  return result;
}

export async function getDocumentVersionPreviewUrlAction(
  versionId: string
): Promise<DocumentResult<SignedDocumentAccess>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  return createDocumentVersionSignedUrl(ctx.supabase, versionId, {
    download: false,
    expectedUserId: ctx.userId,
  });
}

export async function getDocumentVersionDownloadUrlAction(
  versionId: string
): Promise<DocumentResult<SignedDocumentAccess>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) {
    return ctx;
  }

  return createDocumentVersionSignedUrl(ctx.supabase, versionId, {
    download: true,
    expectedUserId: ctx.userId,
  });
}
