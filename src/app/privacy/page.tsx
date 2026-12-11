import Link from "next/link";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { Alert, Card, CardContent } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Privacy Policy",
};

export default async function PrivacyPage() {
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
                MedPass Privacy Policy
              </h1>
              <p className="text-[14px] text-muted">
                Patient Portal Foundation Draft — Subject to regional compliance
                review prior to production launch
              </p>
            </div>

            <Alert variant="verified" title="Account Isolation by Design">
              Patient records are isolated per authenticated account. MedPass
              never sells personal health information or exposes patient files
              through public links.
            </Alert>

            <section className="space-y-2 text-[15px] leading-relaxed text-secondary">
              <h2 className="text-[17px] font-semibold text-primary">
                1. Authentication & Security Data
              </h2>
              <p>
                During account registration, MedPass collects your full name,
                email address, and a securely hashed password handled exclusively
                by the authentication provider. Plaintext passwords are never
                stored or logged.
              </p>
            </section>

            <section className="space-y-2 text-[15px] leading-relaxed text-secondary">
              <h2 className="text-[17px] font-semibold text-primary">
                2. Session Cookies
              </h2>
              <p>
                MedPass uses HTTP-only cookies strictly to maintain your
                authenticated session and honor your trusted-device preference. No
                third-party advertising trackers are used.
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
