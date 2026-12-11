"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  confirmExtractionCandidate,
  dismissExtractionCandidate,
  getPatientDocumentIntelligenceData,
  processDocumentForPatient,
  type ConfirmCandidateOutcome,
  type DismissCandidateOutcome,
  type DocumentIntelligenceOverviewData,
  type DocumentIntelligenceResult,
  type ProcessDocumentOutcome,
} from "@/services/document-intelligence.service";
import {
  createDocumentSignedUrl,
  type SignedDocumentAccess,
} from "@/services/medical-documents.service";

async function requireVerifiedActionContext() {
  if (!isSupabaseConfigured()) {
    return {
      ok: false as const,
      error: {
        code: "authentication_failure" as const,
        message: "MedPass document intelligence is not configured in this environment.",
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

function revalidateExtractionAffectedRoutes() {
  revalidatePath("/portal/health-records");
  revalidatePath("/portal/documents");
  revalidatePath("/portal");
  revalidatePath("/portal/health-passport");
  revalidatePath("/portal/timeline");
  revalidatePath("/portal/laboratory");
  revalidatePath("/portal/measurements");
  revalidatePath("/portal/medications");
  revalidatePath("/portal/encounters");
  revalidatePath("/portal/medical-history");
  revalidatePath("/portal/allergies");
  revalidatePath("/portal/verification");
}

export async function loadExtractionReviewDataAction(
  documentId?: string
): Promise<DocumentIntelligenceResult<DocumentIntelligenceOverviewData>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) return ctx;

  return getPatientDocumentIntelligenceData(ctx.supabase, ctx.userId, documentId);
}

export async function processDocumentExtractionAction(input: {
  documentId: string;
  documentVersionId?: string | null;
  forceRetry?: boolean;
}): Promise<DocumentIntelligenceResult<ProcessDocumentOutcome>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) return ctx;

  const res = await processDocumentForPatient(ctx.supabase, {
    documentId: input.documentId,
    documentVersionId: input.documentVersionId ?? null,
    expectedUserId: ctx.userId,
    forceRetry: input.forceRetry,
  });

  if (res.ok) {
    revalidatePath("/portal/health-records");
    revalidatePath("/portal/documents");
  }

  return res;
}

export async function confirmExtractionCandidateAction(input: {
  candidateId: string;
  editedPayload?: Record<string, unknown> | null;
  fallbackDocumentDate?: string | null;
}): Promise<DocumentIntelligenceResult<ConfirmCandidateOutcome>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) return ctx;

  const res = await confirmExtractionCandidate(ctx.supabase, {
    candidateId: input.candidateId,
    editedPayload: input.editedPayload ?? null,
    expectedUserId: ctx.userId,
    fallbackDocumentDate: input.fallbackDocumentDate ?? null,
  });

  if (res.ok) {
    revalidateExtractionAffectedRoutes();
  }

  return res;
}

export async function dismissExtractionCandidateAction(input: {
  candidateId: string;
  reviewStatus?: "rejected" | "duplicate_skipped";
}): Promise<DocumentIntelligenceResult<DismissCandidateOutcome>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) return ctx;

  const res = await dismissExtractionCandidate(ctx.supabase, {
    candidateId: input.candidateId,
    reviewStatus: input.reviewStatus ?? "rejected",
    expectedUserId: ctx.userId,
  });

  if (res.ok) {
    revalidatePath("/portal/health-records");
    revalidatePath("/portal/documents");
  }

  return res;
}

export async function getDocumentReviewPreviewAction(
  documentId: string
): Promise<DocumentIntelligenceResult<SignedDocumentAccess>> {
  const ctx = await requireVerifiedActionContext();
  if (!ctx.ok) return ctx;

  const signedRes = await createDocumentSignedUrl(ctx.supabase, documentId, {
    download: false,
    expectedUserId: ctx.userId,
  });

  if (!signedRes.ok) {
    return {
      ok: false,
      error: {
        code: "ownership_failure",
        message: signedRes.error.message,
      },
    };
  }

  return { ok: true, data: signedRes.data };
}
