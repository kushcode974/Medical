import { describe, expect, it } from "vitest";
import {
  extractFieldErrors,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/lib/validations/auth";

describe("auth validation schemas", () => {
  it("validates a complete registration payload and normalizes email", () => {
    const result = registerSchema.safeParse({
      fullName: "  Maya Patel ",
      email: " Maya.Patel@Example.COM ",
      password: "SafePassword1",
      confirmPassword: "SafePassword1",
      acceptTerms: true,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.fullName).toBe("Maya Patel");
      expect(result.data.email).toBe("maya.patel@example.com");
    }
  });

  it("rejects weak passwords, invalid fields, and missing terms acceptance", () => {
    const result = registerSchema.safeParse({
      fullName: "M",
      email: "not-an-email",
      password: "weak",
      confirmPassword: "",
      acceptTerms: false,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = extractFieldErrors(result.error);
      expect(errors.fullName).toBeTruthy();
      expect(errors.email).toBeTruthy();
      expect(errors.password).toBeTruthy();
      expect(errors.confirmPassword).toBeTruthy();
      expect(errors.acceptTerms).toBeTruthy();
    }
  });

  it("rejects mismatched password confirmation on registration", () => {
    const result = registerSchema.safeParse({
      fullName: "Maya Patel",
      email: "maya@example.com",
      password: "SafePassword1",
      confirmPassword: "DifferentPassword1",
      acceptTerms: true,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = extractFieldErrors(result.error);
      expect(errors.confirmPassword).toBe("Passwords do not match.");
    }
  });

  it("validates login, forgot password, and reset password inputs", () => {
    expect(
      loginSchema.safeParse({
        email: "patient@example.com",
        password: "Password123",
        rememberSession: false,
      }).success
    ).toBe(true);

    expect(
      forgotPasswordSchema.safeParse({
        email: "patient@example.com",
      }).success
    ).toBe(true);

    const resetMismatch = resetPasswordSchema.safeParse({
      password: "NewPassword1",
      confirmPassword: "NewPassword2",
    });
    expect(resetMismatch.success).toBe(false);
    if (!resetMismatch.success) {
      expect(extractFieldErrors(resetMismatch.error).confirmPassword).toBe(
        "Passwords do not match."
      );
    }
  });
});
