"use client";

import { useActionState, useState, type FormEvent } from "react";
import Link from "next/link";
import { registerAction, type AuthActionState } from "@/app/auth/actions";
import {
  Alert,
  Button,
  Checkbox,
  FormField,
  Input,
  PasswordInput,
} from "@/components/ui";
import {
  extractFieldErrors,
  PASSWORD_RULES_HINT,
  registerSchema,
} from "@/lib/validations/auth";

const initialState: AuthActionState = { status: "idle" };

export function RegisterForm() {
  const [state, formAction, isPending] = useActionState(
    registerAction,
    initialState
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  const mergedErrors = {
    ...(state.fieldErrors ?? {}),
    ...clientErrors,
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const formData = new FormData(event.currentTarget);
    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password: String(formData.get("password") ?? ""),
      confirmPassword: String(formData.get("confirmPassword") ?? ""),
      acceptTerms,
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
      {state.status === "error" && state.message ? (
        <Alert variant="error" title="Could not create account">
          {state.message}
        </Alert>
      ) : null}

      <FormField
        id="fullName"
        label="Full legal or preferred name"
        error={mergedErrors.fullName}
      >
        <Input
          id="fullName"
          name="fullName"
          type="text"
          autoComplete="name"
          placeholder="e.g., Maya Patel"
          value={fullName}
          hasError={Boolean(mergedErrors.fullName)}
          onChange={(event) => {
            setFullName(event.target.value);
            setClientErrors((prev) => ({ ...prev, fullName: "" }));
          }}
          required
        />
      </FormField>

      <FormField
        id="email"
        label="Email address"
        helperText="Used for verification, sign-in, and account recovery."
        error={mergedErrors.email}
      >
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

      <FormField
        id="password"
        label="Password"
        helperText={PASSWORD_RULES_HINT}
        error={mergedErrors.password}
      >
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          placeholder="Create a strong password"
          hasError={Boolean(mergedErrors.password)}
          onChange={() =>
            setClientErrors((prev) => ({ ...prev, password: "" }))
          }
          required
        />
      </FormField>

      <FormField
        id="confirmPassword"
        label="Confirm password"
        error={mergedErrors.confirmPassword}
      >
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          hasError={Boolean(mergedErrors.confirmPassword)}
          onChange={() =>
            setClientErrors((prev) => ({ ...prev, confirmPassword: "" }))
          }
          required
        />
      </FormField>

      <Checkbox
        id="acceptTerms"
        name="acceptTerms"
        checked={acceptTerms}
        error={mergedErrors.acceptTerms}
        onChange={(event) => {
          setAcceptTerms(event.target.checked);
          setClientErrors((prev) => ({ ...prev, acceptTerms: "" }));
        }}
        label={
          <>
            I agree to the{" "}
            <Link
              href="/terms"
              className="font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              className="font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
            >
              Privacy Policy
            </Link>
            .
          </>
        }
      />

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isPending}
        loadingText="Creating your account..."
      >
        Create MedPass Account
      </Button>
    </form>
  );
}
