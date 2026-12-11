"use client";

import { useActionState, useState, type FormEvent } from "react";
import {
  forgotPasswordAction,
  type AuthActionState,
} from "@/app/auth/actions";
import { Alert, Button, FormField, Input } from "@/components/ui";
import {
  extractFieldErrors,
  forgotPasswordSchema,
} from "@/lib/validations/auth";

const initialState: AuthActionState = { status: "idle" };

interface ForgotPasswordFormProps {
  initialError?: string;
}

export function ForgotPasswordForm({ initialError }: ForgotPasswordFormProps) {
  const [state, formAction, isPending] = useActionState(
    forgotPasswordAction,
    initialState
  );
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  const mergedErrors = {
    ...(state.fieldErrors ?? {}),
    ...clientErrors,
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    const parsed = forgotPasswordSchema.safeParse({
      email: String(formData.get("email") ?? ""),
    });

    if (!parsed.success) {
      event.preventDefault();
      setClientErrors(extractFieldErrors(parsed.error));
      return;
    }

    setClientErrors({});
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
      {initialError ? (
        <Alert variant="caution">{initialError}</Alert>
      ) : null}

      {state.status === "success" && state.message ? (
        <Alert variant="verified" title="Check your email">
          {state.message}
        </Alert>
      ) : null}

      {state.status === "error" && state.message ? (
        <Alert variant="error" title="Request could not be completed">
          {state.message}
        </Alert>
      ) : null}

      <FormField
        id="email"
        label="Email address"
        helperText="We will send a secure, time-limited link to reset your password."
        error={mergedErrors.email}
      >
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          hasError={Boolean(mergedErrors.email)}
          onChange={() => setClientErrors((prev) => ({ ...prev, email: "" }))}
          required
        />
      </FormField>

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isPending}
        loadingText="Sending reset link..."
      >
        Send Password Reset Link
      </Button>
    </form>
  );
}
