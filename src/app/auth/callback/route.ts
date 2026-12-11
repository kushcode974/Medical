import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured, sanitizeRedirectPath } from "@/lib/supabase/env";
import { exchangeAuthCallback } from "@/services/auth.service";

/**
 * Exchanges PKCE auth codes or OTP token hashes for verified HTTP-only session cookies.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = sanitizeRedirectPath(
    searchParams.get("next"),
    "/verify-email?status=verified"
  );

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=auth_not_configured", origin)
    );
  }

  const supabase = await createSupabaseServerClient();
  const result = await exchangeAuthCallback(supabase, {
    code,
    tokenHash,
    type,
  });

  if (result.ok) {
    return NextResponse.redirect(new URL(next, origin));
  }

  if (next.startsWith("/reset-password") || type === "recovery") {
    return NextResponse.redirect(
      new URL("/reset-password?error=link_invalid", origin)
    );
  }

  return NextResponse.redirect(
    new URL("/verify-email?error=link_invalid", origin)
  );
}
