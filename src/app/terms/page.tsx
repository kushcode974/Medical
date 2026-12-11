import Link from "next/link";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { Alert, Card, CardContent } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Terms of Service",
};

export default async function TermsPage() {
  const user = await getCurrentUser();

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <PublicHeader
        isAuthenticated={Boolean(user)}
        isEmailVerified={Boolean(user?.email_confirmed_at)}
      />

      <main className="flex-1 mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <Card>
          <CardContent className="space-y-6 p-6 sm:p-8">
            <div className="space-y-2 border-b border-border-subtle pb-5">
              <h1 className="text-[26px] font-semibold text-primary">
                MedPass Terms of Service
              </h1>
              <p className="text-[14px] text-muted">
                Patient Portal Foundation Draft — Subject to legal review prior to
                clinical launch
              </p>
            </div>

            <Alert variant="info" title="Informational Medical Record Tool">
              MedPass is a personal health-record organization platform. It does
              not provide medical advice, diagnosis, or emergency dispatch. In
              a medical emergency, contact local emergency services immediately.
            </Alert>

            <section className="space-y-2 text-[15px] leading-relaxed text-secondary">
              <h2 className="text-[17px] font-semibold text-primary">
                1. Patient Account Ownership & Accuracy
              </h2>
              <p>
                You are responsible for maintaining the confidentiality of your
                login credentials and for verifying your email address. Information
                you enter directly is recorded as patient-reported unless marked
                otherwise by a verified clinical source in future releases.
              </p>
            </section>

            <section className="space-y-2 text-[15px] leading-relaxed text-secondary">
              <h2 className="text-[17px] font-semibold text-primary">
                2. Permitted Use
              </h2>
              <p>
                You may use MedPass solely to store, organize, and review your
                own personal medical identity and health records (or those for
                which you hold legal authorization). Unauthorized access attempts
                against other accounts are strictly prohibited.
              </p>
            </section>

            <div className="border-t border-border-subtle pt-4 text-[14px]">
              <Link
                href="/register"
                className="font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
              >
                Return to Create Account
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
