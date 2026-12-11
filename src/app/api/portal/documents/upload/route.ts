import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { handleDocumentUploadFormData } from "./handler";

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
            "You must be signed in with a verified account to access medical documents.",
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
          message:
            "Unable to process the uploaded form data. Please select your document and try again.",
        },
      },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const result = await handleDocumentUploadFormData(supabase, formData);

  if (result.status === 201) {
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

  return NextResponse.json(result.body, { status: result.status });
}
