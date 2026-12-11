import { describe, expect, it } from "vitest";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import { sanitizeRedirectPath } from "@/lib/supabase/env";

describe("evaluateRouteAccess", () => {
  it("allows unauthenticated users on welcome and guest auth routes", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateRouteAccess({
        pathname: "/login",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateRouteAccess({
        pathname: "/register",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateRouteAccess({
        pathname: "/signup",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({ action: "allow" });
  });

  it("blocks unauthenticated access to /portal and preserves safe next param", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({ action: "redirect", destination: "/login?next=%2Fportal" });

    expect(
      evaluateRouteAccess({
        pathname: "/portal/records",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Frecords",
    });
  });

  it("blocks unverified authenticated users from /portal", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal",
        isAuthenticated: true,
        isEmailVerified: false,
      })
    ).toEqual({ action: "redirect", destination: "/verify-email" });
  });

  it("allows verified authenticated users into /portal", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "allow" });
  });

  it("redirects verified users away from /verify-email unless viewing verification success", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/verify-email",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "redirect", destination: "/portal" });

    expect(
      evaluateRouteAccess({
        pathname: "/verify-email",
        isAuthenticated: true,
        isEmailVerified: true,
        isVerificationSuccessView: true,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateRouteAccess({
        pathname: "/login",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "redirect", destination: "/portal" });

    expect(
      evaluateRouteAccess({
        pathname: "/signup",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "redirect", destination: "/portal" });
  });

  it("allows unauthenticated /verify-email only with pending or error context", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/verify-email",
        isAuthenticated: false,
        isEmailVerified: false,
        hasPendingVerificationContext: false,
      })
    ).toEqual({ action: "redirect", destination: "/login" });

    expect(
      evaluateRouteAccess({
        pathname: "/verify-email",
        isAuthenticated: false,
        isEmailVerified: false,
        hasPendingVerificationContext: true,
      })
    ).toEqual({ action: "allow" });
  });

  it("allows /reset-password to render invalid-link or active-session views safely", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/reset-password",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({ action: "allow" });

    expect(
      evaluateRouteAccess({
        pathname: "/reset-password",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "allow" });
  });
});

describe("sanitizeRedirectPath", () => {
  it("allows relative in-app paths and blocks external, backslash, or protocol-relative URLs", () => {
    expect(sanitizeRedirectPath("/portal")).toBe("/portal");
    expect(sanitizeRedirectPath("/portal/profile?tab=1")).toBe(
      "/portal/profile?tab=1"
    );
    expect(sanitizeRedirectPath("/verify-email?status=verified")).toBe(
      "/verify-email?status=verified"
    );
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/portal");
    expect(sanitizeRedirectPath("//evil.example/phish")).toBe("/portal");
    expect(sanitizeRedirectPath("/\\evil.example/phish")).toBe("/portal");
    expect(sanitizeRedirectPath("/portal\r\nSet-Cookie: evil=1")).toBe("/portal");
    expect(sanitizeRedirectPath(undefined)).toBe("/portal");
  });
});
