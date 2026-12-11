import Link from "next/link";
import { AuthShell } from "@/components/layout/AuthShell";
import { LoginForm } from "@/components/features/auth/LoginForm";
import { sanitizeRedirectPath } from "@/lib/supabase/env";

export const metadata = {
  title: "Sign In",
};

const noticeMessages: Record<string, string> = {
  signed_out: "You have been securely signed out of MedPass.",
};

const errorMessages: Record<string, string> = {
  verification_link_invalid:
    "That verification link is invalid or has expired. Sign in or request a new verification email.",
  session_expired:
    "Your MedPass session has expired. Please sign in again to continue.",
  auth_not_configured:
    "Supabase credentials are not configured yet in .env.local.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; notice?: string; error?: string }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeRedirectPath(params.next, "/portal");
  const initialNotice = params.notice ? noticeMessages[params.notice] : undefined;
  const initialError = params.error ? errorMessages[params.error] : undefined;

  return (
    <AuthShell
      title="Sign in to MedPass"
      subtitle="Access your private patient account securely."
      footer={
        <>
          New to MedPass?{" "}
          <Link
            href="/signup"
            className="font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
          >
            Create a patient account
          </Link>
        </>
      }
    >
      <LoginForm
        nextPath={nextPath}
        initialNotice={initialNotice}
        initialError={initialError}
      />
    </AuthShell>
  );
}
