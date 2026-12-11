import Link from "next/link";
import { AuthShell } from "@/components/layout/AuthShell";
import { ForgotPasswordForm } from "@/components/features/auth/ForgotPasswordForm";

export const metadata = {
  title: "Forgot Password",
};

const errorMessages: Record<string, string> = {
  recovery_session_required:
    "Please request a password reset email first and open the link sent to your inbox.",
  recovery_link_invalid:
    "That password reset link is invalid or has expired. Please request a new one below.",
};

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const initialError = params.error ? errorMessages[params.error] : undefined;

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email address associated with your MedPass account."
      footer={
        <>
          Remembered your password?{" "}
          <Link
            href="/login"
            className="font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
          >
            Back to Sign In
          </Link>
        </>
      }
    >
      <ForgotPasswordForm initialError={initialError} />
    </AuthShell>
  );
}
