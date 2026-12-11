import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getPatientDocumentIntelligenceData,
  processDocumentForPatient,
  type DocumentIntelligenceErrorCode,
} from "@/services/document-intelligence.service";

export const dynamic = "force-dynamic";

const processRequestSchema = z.object({
  documentId: z.string().uuid("Valid documentId is required."),
  documentVersionId: z.string().uuid().nullish(),
  forceRetry: z.boolean().optional(),
});

function mapErrorStatus(code: DocumentIntelligenceErrorCode): number {
  switch (code) {
    case "authentication_failure":
      return 401;
    case "ownership_failure":
      return 403;
    case "patient_profile_not_found":
      return 404;
    case "invalid_request":
    case "invalid_file":
      return 400;
    case "file_too_large":
      return 413;
    case "unsupported_file_format":
      return 415;
    case "retry_backoff_active":
    case "retry_limit_exceeded":
      return 429;
    case "processing_timeout":
      return 504;
    case "worker_credentials_missing":
      return 503;
    case "worker_permission_denied":
      return 500;
    case "schema_not_migrated":
    case "processing_failure":
    case "confirmation_rejected":
    default:
      return 500;
  }
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "authentication_failure",
          message: "MedPass document storage is not configured in this environment.",
        },
      },
      { status: 503 }
    );
  }

  const user = await getCurrentUser();
  if (!user || !user.email_confirmed_at) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "authentication_failure",
          message: "Authenticated verified patient session required.",
        },
      },
      { status: 401 }
    );
  }

  const url = new URL(request.url);
  const documentId = url.searchParams.get("documentId") ?? undefined;
  const supabase = await createSupabaseServerClient();
  const result = await getPatientDocumentIntelligenceData(
    supabase,
    user.id,
    documentId
  );

  if (!result.ok) {
    return NextResponse.json(result, {
      status: mapErrorStatus(result.error.code),
    });
  }

  return NextResponse.json(result, { status: 200 });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "authentication_failure",
          message: "MedPass document storage is not configured in this environment.",
        },
      },
      { status: 503 }
    );
  }

  const user = await getCurrentUser();
  if (!user || !user.email_confirmed_at) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "authentication_failure",
          message: "Authenticated verified patient session required.",
        },
      },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "invalid_request",
          message: "Invalid JSON request body.",
        },
      },
      { status: 400 }
    );
  }

  const parsed = processRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "invalid_request",
          message: parsed.error.issues[0]?.message ?? "Invalid request parameters.",
        },
      },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const result = await processDocumentForPatient(supabase, {
    documentId: parsed.data.documentId,
    documentVersionId: parsed.data.documentVersionId ?? null,
    expectedUserId: user.id,
    forceRetry: parsed.data.forceRetry,
  });

  if (!result.ok) {
    return NextResponse.json(result, {
      status: mapErrorStatus(result.error.code),
    });
  }

  revalidatePath("/portal/health-records");
  revalidatePath("/portal/documents");
  revalidatePath("/portal");

  return NextResponse.json(result, { status: 200 });
}
