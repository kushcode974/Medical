"use client";

import { useActionState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Mail } from "lucide-react";
import {
  resendVerificationAction,
  signOutAction,
  type AuthActionState,
} from "@/app/auth/actions";
import {
  Alert,
  Badge,
  Button,
  buttonStyles,
  FormField,
  Input,
} from "@/components/ui";

const initialState: AuthActionState = { status: "idle" };

interface VerifyEmailCardProps {
  email?: string;
  isSignedIn: boolean;
  isVerifiedSuccess?: boolean;
  hasInvalidLinkError?: boolean;
}

export function VerifyEmailCard({
  email,
  isSignedIn,
  isVerifiedSuccess = false,
  hasInvalidLinkError = false,
}: VerifyEmailCardProps) {
  const [state, formAction, isPending] = useActionState(
    resendVerificationAction,
    initialState
  );

  if (isVerifiedSuccess) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-verified-border bg-verified-bg px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-verified-text"
              aria-hidden="true"
            />
            <span className="truncate text-[14px] font-medium text-verified-text">
              {email || "Email address confirmed"}
            </span>
          </div>
          <Badge variant="verified">Verified</Badge>
        </div>

        <Alert variant="verified" title="Email verification complete">
          Your MedPass email address has been verified. You can now access your
          protected patient account.
        </Alert>

        <div className="space-y-3">
          <Link
            href={isSignedIn ? "/portal" : "/login"}
            className={buttonStyles({
              variant: "primary",
              size: "md",
              fullWidth: true,
            })}
          >
            {isSignedIn ? "Continue to Patient Portal" : "Sign In to MedPass"}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {hasInvalidLinkError ? (
        <Alert variant="caution" title="Verification link invalid or expired">
          That verification link is no longer valid. Request a fresh verification
          email below or return to sign in.
        </Alert>
      ) : null}

      <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-subtle px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Mail className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span className="truncate text-[14px] font-medium text-primary">
            {email || "Registered email address"}
          </span>
        </div>
        <Badge variant="caution" icon={<Clock className="h-3.5 w-3.5" />}>
          Pending
        </Badge>
      </div>

      <p className="text-[14px] leading-relaxed text-secondary">
        Patient portal access stays locked until your email address is confirmed.
        Open the verification link sent to your inbox to activate your account.
      </p>

      {state.status === "success" && state.message ? (
        <Alert variant="verified" title="Verification email sent">
          {state.message}
        </Alert>
      ) : null}

      {state.status === "error" && state.message ? (
        <Alert variant="error" title="Could not resend email">
          {state.message}
        </Alert>
      ) : null}

      <form action={formAction} className="space-y-4">
        {email ? (
          <input type="hidden" name="email" value={email} />
        ) : (
          <FormField
            id="email"
            label="Email address"
            helperText="Enter the email you used to register."
          >
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              required
            />
          </FormField>
        )}

        <Button
          type="submit"
          variant="primary"
          fullWidth
          loading={isPending}
          loadingText="Sending verification email..."
        >
          Resend Verification Email
        </Button>
      </form>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border-subtle pt-4 text-[14px]">
        <Link
          href="/login"
          className="font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
        >
          Return to Sign In
        </Link>

        {isSignedIn ? (
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
