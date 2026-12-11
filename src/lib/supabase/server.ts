import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { getSupabaseEnv } from "./env";

export const SESSION_MODE_COOKIE = "medpass_session_mode";

export function applySessionCookiePolicy(
  options: CookieOptions | undefined,
  sessionOnly: boolean
): CookieOptions | undefined {
  if (!sessionOnly || !options) {
    return options;
  }
  const isDeletion =
    options.maxAge === 0 ||
    (options.expires instanceof Date && options.expires.getTime() <= Date.now());
  if (isDeletion) {
    return options;
  }
  const { maxAge: _maxAge, expires: _expires, ...rest } = options;
  void _maxAge;
  void _expires;
  return rest;
}

/**
 * Creates a request-scoped typed Supabase server client using HTTP-only cookies.
 */
export async function createSupabaseServerClient(options?: {
  sessionOnlyOverride?: boolean;
}) {
  const { url, publishableKey } = getSupabaseEnv();
  const cookieStore = await cookies();
  const sessionOnly =
    options?.sessionOnlyOverride ??
    cookieStore.get(SESSION_MODE_COOKIE)?.value === "session";

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options: cookieOpts }) => {
            cookieStore.set(
              name,
              value,
              applySessionCookiePolicy(cookieOpts, sessionOnly)
            );
          });
        } catch {
          // Server Components cannot mutate response cookies directly; proxy handles refresh writes.
        }
      },
    },
  });
}
