import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { MAX_DOCUMENT_FILE_SIZE_BYTES } from "@/lib/validations/documents";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { uploadMedicalDocumentVersion } from "@/services/medical-documents.service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "authentication_failure",
          message:
            "MedPass document storage is not configured in this environment.",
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
          message:
            "You must be signed in with a verified account to upload document versions.",
        },
      },
      { status: 401 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "invalid_file",
          message: "Unable to process uploaded version form data.",
        },
      },
      { status: 400 }
    );
  }

  const rawFile = formData.get("file");
  if (
    !rawFile ||
    typeof rawFile !== "object" ||
    typeof (rawFile as { arrayBuffer?: unknown }).arrayBuffer !== "function"
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "invalid_file",
          message: "Select a PDF, JPEG, PNG, or WEBP file for this version.",
        },
      },
      { status: 400 }
    );
  }

  const fileObj = rawFile as File;
  if (fileObj.size <= 0) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "invalid_file",
          message: "Empty files cannot be uploaded as document versions.",
        },
      },
      { status: 400 }
    );
  }

  if (fileObj.size > MAX_DOCUMENT_FILE_SIZE_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "file_too_large",
          message: "File exceeds the maximum allowed size of 10 MB.",
        },
      },
      { status: 413 }
    );
  }

  const bytes = new Uint8Array(await fileObj.arrayBuffer());
  const supabase = await createSupabaseServerClient();

  const result = await uploadMedicalDocumentVersion(supabase, {
    documentId: String(formData.get("documentId") ?? ""),
    versionNotes: String(formData.get("versionNotes") ?? ""),
    expectedUserId: user.id,
    file: {
      originalFilename: fileObj.name ?? "",
      mimeType: fileObj.type,
      size: bytes.byteLength,
      bytes,
    },
  });

  if (!result.ok) {
    const status =
      result.error.code === "ownership_failure"
        ? 403
        : result.error.code === "file_too_large"
          ? 413
          : result.error.code === "unsupported_file_format"
            ? 415
            : result.error.code === "invalid_file" ||
                result.error.code === "invalid_metadata"
              ? 400
              : 500;
    return NextResponse.json(result, { status });
  }

  revalidatePath("/portal/documents");
  revalidatePath("/portal");
  revalidatePath("/portal/timeline");
  revalidatePath("/portal/health-passport");

  return NextResponse.json(result, { status: 201 });
}
