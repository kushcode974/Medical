export interface SupabaseEnv {
  url: string;
  publishableKey: string;
}

/**
 * Checks whether required public Supabase environment variables are present.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
  );
}

/**
 * Returns validated Supabase public configuration or throws a safe configuration error.
 */
export function getSupabaseEnv(): SupabaseEnv {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    throw new Error(
      "Supabase environment variables are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local."
    );
  }

  return { url, publishableKey };
}

/**
 * Resolves the canonical application base URL for email verification and password recovery redirects.
 */
export function getAppBaseUrl(fallbackOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (fallbackOrigin) {
    return fallbackOrigin.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

/**
 * Prevents open-redirect attacks by permitting only relative in-app paths.
 */
export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = "/portal"
): string {
  if (!candidate) {
    return fallback;
  }
  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    /[\u0000-\u001F\u007F\\]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const resolved = new URL(trimmed, "http://medpass.local");
    if (resolved.origin !== "http://medpass.local") {
      return fallback;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}
