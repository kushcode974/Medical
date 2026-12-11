export interface RouteAccessContext {
  pathname: string;
  isAuthenticated: boolean;
  isEmailVerified: boolean;
  hasPendingVerificationContext?: boolean;
  isVerificationSuccessView?: boolean;
}

export type RouteAccessDecision =
  | { action: "allow" }
  | { action: "redirect"; destination: string };

const GUEST_ONLY_AUTH_ROUTES = new Set([
  "/login",
  "/register",
  "/signup",
  "/forgot-password",
]);

/**
 * Central, deterministic authorization policy for MedPass routes.
 * Enforces unauthenticated, unverified, and verified-patient access boundaries.
 */
export function evaluateRouteAccess({
  pathname,
  isAuthenticated,
  isEmailVerified,
  hasPendingVerificationContext = false,
  isVerificationSuccessView = false,
}: RouteAccessContext): RouteAccessDecision {
  // Always allow auth callback and signout route handlers to complete.
  if (pathname.startsWith("/auth/")) {
    return { action: "allow" };
  }

  // Protected patient portal routes require both authentication and verified email.
  if (pathname === "/portal" || pathname.startsWith("/portal/")) {
    if (!isAuthenticated) {
      const nextParam = encodeURIComponent(pathname);
      return { action: "redirect", destination: `/login?next=${nextParam}` };
    }
    if (!isEmailVerified) {
      return { action: "redirect", destination: "/verify-email" };
    }
    return { action: "allow" };
  }

  // Verification status page supports pending verification, invalid-link errors, and verified confirmation.
  if (pathname === "/verify-email") {
    if (isAuthenticated && isEmailVerified && !isVerificationSuccessView) {
      return { action: "redirect", destination: "/portal" };
    }
    if (!isAuthenticated && !hasPendingVerificationContext) {
      return { action: "redirect", destination: "/login" };
    }
    return { action: "allow" };
  }

  // Password reset renders either the reset form (with an active session) or an invalid/expired link state.
  if (pathname === "/reset-password") {
    return { action: "allow" };
  }

  // Prevent already signed-in users from landing back on login/register/forgot-password.
  if (GUEST_ONLY_AUTH_ROUTES.has(pathname) && isAuthenticated) {
    return {
      action: "redirect",
      destination: isEmailVerified ? "/portal" : "/verify-email",
    };
  }

  return { action: "allow" };
}
