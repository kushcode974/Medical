"use client";

import { useActionState, useState, type FormEvent } from "react";
import Link from "next/link";
import { loginAction, type AuthActionState } from "@/app/auth/actions";
import {
  Alert,
  Button,
  Checkbox,
  FormField,
  Input,
  PasswordInput,
} from "@/components/ui";
import { extractFieldErrors, loginSchema } from "@/lib/validations/auth";

const initialState: AuthActionState = { status: "idle" };

interface LoginFormProps {
  nextPath?: string;
  initialNotice?: string;
  initialError?: string;
}

export function LoginForm({
  nextPath = "/portal",
  initialNotice,
  initialError,
}: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    loginAction,
    initialState
  );
  const [email, setEmail] = useState("");
  const [rememberSession, setRememberSession] = useState(true);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  const mergedErrors = {
    ...(state.fieldErrors ?? {}),
    ...clientErrors,
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    const parsed = loginSchema.safeParse({
      email,
      password: String(formData.get("password") ?? ""),
      rememberSession,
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
      <input type="hidden" name="next" value={nextPath} />

      {initialNotice ? (
        <Alert variant="verified">{initialNotice}</Alert>
      ) : null}

      {initialError ? (
        <Alert variant="caution">{initialError}</Alert>
      ) : null}

      {state.status === "error" && state.message ? (
        <Alert
          variant={state.unverifiedEmail ? "caution" : "error"}
          title={
            state.unverifiedEmail
              ? "Email verification required"
              : "Sign-in unsuccessful"
          }
        >
          <p>{state.message}</p>
          {state.unverifiedEmail ? (
            <p className="mt-2">
              <Link
                href={`/verify-email?email=${encodeURIComponent(state.unverifiedEmail)}&pending=1`}
                className="font-medium underline underline-offset-2"
              >
                Go to email verification
              </Link>
            </p>
          ) : null}
        </Alert>
      ) : null}

      <FormField id="email" label="Email address" error={mergedErrors.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          hasError={Boolean(mergedErrors.email)}
          onChange={(event) => {
            setEmail(event.target.value);
            setClientErrors((prev) => ({ ...prev, email: "" }));
          }}
          required
        />
      </FormField>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="password"
            className="block text-[14px] font-medium text-primary"
          >
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          hasError={Boolean(mergedErrors.password)}
          onChange={() =>
            setClientErrors((prev) => ({ ...prev, password: "" }))
          }
          required
        />
        {mergedErrors.password ? (
          <p role="alert" className="text-[13px] text-error-text">
            {mergedErrors.password}
          </p>
        ) : null}
      </div>

      <Checkbox
        id="rememberSession"
        name="rememberSession"
        checked={rememberSession}
        onChange={(event) => setRememberSession(event.target.checked)}
        label="Keep me signed in on this trusted device"
      />

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isPending}
        loadingText="Signing in..."
      >
        Sign In
      </Button>
    </form>
  );
}
