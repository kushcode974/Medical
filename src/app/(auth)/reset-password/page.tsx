import Link from "next/link";
import { AuthShell } from "@/components/layout/AuthShell";
import { ResetPasswordForm } from "@/components/features/auth/ResetPasswordForm";
import { Alert, buttonStyles } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Set New Password",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; status?: string }>;
}) {
  const params = await searchParams;

  if (params.status === "updated") {
    return (
      <AuthShell
        title="Password updated"
        subtitle="Your MedPass password has been updated securely."
      >
        <div className="space-y-5">
          <Alert variant="verified" title="Password reset complete">
            Your password has been updated. Please sign in with your new
            password to access your account.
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
      </AuthShell>
    );
  }

  const user = await getCurrentUser();
  const isInvalidLink = params.error === "link_invalid" || !user;

  return (
    <AuthShell
      title={
        isInvalidLink
          ? "Recovery link invalid or expired"
          : "Choose a new password"
      }
      subtitle={
        isInvalidLink
          ? "For your protection, password resets require an active, unexpired recovery link."
          : "Set a strong password to secure your MedPass account."
      }
      footer={
        <Link
          href="/login"
          className="font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
        >
          Return to Sign In
        </Link>
      }
    >
      {isInvalidLink ? (
        <div className="space-y-5">
          <Alert variant="caution" title="Valid recovery session required">
            Your password reset link is missing, invalid, or has expired. Request
            a fresh reset email to continue.
          </Alert>
          <Link
            href="/forgot-password"
            className={buttonStyles({
              variant: "primary",
              size: "md",
              fullWidth: true,
            })}
          >
            Request New Reset Link
          </Link>
        </div>
      ) : (
        <ResetPasswordForm />
      )}
    </AuthShell>
  );
}
