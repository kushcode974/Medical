import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import type { Database } from "@/types/database";
import { isSupabaseConfigured, getSupabaseEnv } from "./env";
import { applySessionCookiePolicy, SESSION_MODE_COOKIE } from "./server";

/**
 * Refreshes the user's Supabase session cookie and enforces server-side route authorization.
 */
export async function updateSessionAndAuthorize(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  if (!isSupabaseConfigured()) {
    // Fail closed for protected routes if Supabase isn't configured yet, while keeping public pages accessible.
    if (pathname === "/portal" || pathname.startsWith("/portal/")) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("error", "auth_not_configured");
      return NextResponse.redirect(url);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });
  const { url, publishableKey } = getSupabaseEnv();
  const sessionOnly =
    request.cookies.get(SESSION_MODE_COOKIE)?.value === "session";

  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(
            name,
            value,
            applySessionCookiePolicy(options, sessionOnly)
          );
        });
      },
    },
  });

  // Always call getUser() rather than getSession() so the JWT is validated with Supabase Auth.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const searchParams = request.nextUrl.searchParams;
  const hasPendingVerificationContext =
    searchParams.get("pending") === "1" ||
    Boolean(searchParams.get("email")) ||
    Boolean(searchParams.get("error"));
  const isVerificationSuccessView = searchParams.get("status") === "verified";

  const decision = evaluateRouteAccess({
    pathname,
    isAuthenticated: Boolean(user),
    isEmailVerified: Boolean(user?.email_confirmed_at),
    hasPendingVerificationContext,
    isVerificationSuccessView,
  });

  if (decision.action === "redirect") {
    const redirectUrl = new URL(decision.destination, request.url);
    const redirectResponse = NextResponse.redirect(redirectUrl);
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  }

  return supabaseResponse;
}
