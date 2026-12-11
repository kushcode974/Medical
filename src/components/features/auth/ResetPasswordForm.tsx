"use client";

import { useActionState, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  resetPasswordAction,
  type AuthActionState,
} from "@/app/auth/actions";
import {
  Alert,
  Button,
  buttonStyles,
  FormField,
  PasswordInput,
} from "@/components/ui";
import {
  extractFieldErrors,
  PASSWORD_RULES_HINT,
  resetPasswordSchema,
} from "@/lib/validations/auth";

const initialState: AuthActionState = { status: "idle" };

export function ResetPasswordForm() {
  const [state, formAction, isPending] = useActionState(
    resetPasswordAction,
    initialState
  );
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  const mergedErrors = {
    ...(state.fieldErrors ?? {}),
    ...clientErrors,
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    const parsed = resetPasswordSchema.safeParse({
      password: String(formData.get("password") ?? ""),
      confirmPassword: String(formData.get("confirmPassword") ?? ""),
    });

    if (!parsed.success) {
      event.preventDefault();
      setClientErrors(extractFieldErrors(parsed.error));
      return;
    }

    setClientErrors({});
  }

  if (state.status === "success" && state.message) {
    return (
      <div className="space-y-5">
        <Alert variant="verified" title="Password updated">
          {state.message}
        </Alert>
        <Link
          href="/login"
          className={buttonStyles({
            variant: "primary",
            size: "md",
            fullWidth: true,
          })}
        >
          Continue to Sign In
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
      {state.status === "error" && state.message ? (
        <Alert variant="error" title="Password update failed">
          {state.message}
        </Alert>
      ) : null}

      <FormField
        id="password"
        label="New password"
        helperText={PASSWORD_RULES_HINT}
        error={mergedErrors.password}
      >
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          placeholder="Create a new strong password"
          hasError={Boolean(mergedErrors.password)}
          onChange={() =>
            setClientErrors((prev) => ({ ...prev, password: "" }))
          }
          required
        />
      </FormField>

      <FormField
        id="confirmPassword"
        label="Confirm new password"
        error={mergedErrors.confirmPassword}
      >
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Re-enter your new password"
          hasError={Boolean(mergedErrors.confirmPassword)}
          onChange={() =>
            setClientErrors((prev) => ({ ...prev, confirmPassword: "" }))
          }
          required
        />
      </FormField>

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isPending}
        loadingText="Updating password..."
      >
        Update Password
      </Button>
    </form>
  );
}
