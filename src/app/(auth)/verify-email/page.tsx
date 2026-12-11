import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/AuthShell";
import { VerifyEmailCard } from "@/components/features/auth/VerifyEmailCard";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Verify Email",
};

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{
    email?: string;
    pending?: string;
    status?: string;
    error?: string;
  }>;
}) {
  const params = await searchParams;
  const user = await getCurrentUser();

  const isVerifiedSuccess =
    params.status === "verified" && Boolean(user?.email_confirmed_at);
  const hasInvalidLinkError = params.error === "link_invalid";

  if (user?.email_confirmed_at && !isVerifiedSuccess) {
    redirect("/portal");
  }

  const email = user?.email ?? params.email?.trim();
  const hasPendingContext = Boolean(
    email || params.pending === "1" || hasInvalidLinkError
  );

  if (!user && !hasPendingContext) {
    redirect("/login");
  }

  return (
    <AuthShell
      title={
        isVerifiedSuccess
          ? "Email address verified"
          : "Verify your email address"
      }
      subtitle={
        isVerifiedSuccess
          ? "Your MedPass account is now confirmed and ready."
          : "Confirming your email protects your medical identity and unlocks patient access."
      }
    >
      <VerifyEmailCard
        email={email}
        isSignedIn={Boolean(user)}
        isVerifiedSuccess={isVerifiedSuccess}
        hasInvalidLinkError={hasInvalidLinkError}
      />
    </AuthShell>
  );
}
