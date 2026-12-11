import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  Lock,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/PublicHeader";
import {
  Badge,
  buttonStyles,
  Card,
  CardContent,
} from "@/components/ui";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const pillars = [
  {
    code: "REMEMBER",
    title: "Preserve your medical history",
    status: "Patient Portal Foundation",
    badgeVariant: "verified" as const,
    icon: FileCheck2,
    description:
      "Keep conditions, allergies, medications, laboratory reports, vaccinations, and clinical documents organized in one longitudinal patient record.",
  },
  {
    code: "PROTECT",
    title: "Emergency readiness when it matters",
    status: "Planned Later Phase",
    badgeVariant: "info" as const,
    icon: ShieldCheck,
    description:
      "Future controlled emergency medical identity, critical allergy highlights, emergency contacts, and time-limited access tools.",
  },
  {
    code: "UNDERSTAND",
    title: "Clear context across care",
    status: "Future Doctor Portal",
    badgeVariant: "neutral" as const,
    icon: BookOpen,
    description:
      "Structured health summaries designed to help future clinical views interpret history cleanly without fragmented paper folders.",
  },
];

export default async function WelcomePage() {
  const user = await getCurrentUser();
  const isAuthenticated = Boolean(user);
  const isEmailVerified = Boolean(user?.email_confirmed_at);

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <PublicHeader
        isAuthenticated={isAuthenticated}
        isEmailVerified={isEmailVerified}
      />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-border-subtle bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
            <div className="max-w-3xl space-y-6">
              <Badge
                variant="info"
                icon={<ShieldCheck className="h-3.5 w-3.5" />}
              >
                Patient-Owned Digital Medical Identity
              </Badge>

              <h1 className="text-[32px] sm:text-[40px] font-semibold tracking-tight text-primary leading-[1.2]">
                Your lifelong medical history, organized with clarity and trust.
              </h1>

              <p className="max-w-[62ch] text-[16px] sm:text-[17px] leading-relaxed text-secondary">
                MedPass helps you keep vital health information in one calm,
                structured, and private patient account—so your medical story
                never gets lost across clinics, prescriptions, and paper files.
              </p>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
                {isAuthenticated ? (
                  <Link
                    href={isEmailVerified ? "/portal" : "/verify-email"}
                    className={buttonStyles({ variant: "primary", size: "lg" })}
                  >
                    <span>
                      {isEmailVerified
                        ? "Continue to Patient Portal"
                        : "Complete Email Verification"}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <>
                    <Link
                      href="/signup"
                      className={buttonStyles({ variant: "primary", size: "lg" })}
                    >
                      <span>Create Patient Account</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <Link
                      href="/login"
                      className={buttonStyles({ variant: "secondary", size: "lg" })}
                    >
                      Sign In to Your Account
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Three Pillars Overview */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="max-w-2xl space-y-2 mb-8">
            <h2 className="text-[22px] font-semibold text-primary">
              Built around three healthcare pillars
            </h2>
            <p className="text-[15px] text-secondary">
              We are building MedPass systematically, starting with verified
              patient authentication and private medical record ownership.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {pillars.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.code} className="flex flex-col">
                  <CardContent className="flex flex-1 flex-col justify-between space-y-5">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-sage-tint text-brand">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <Badge variant={pillar.badgeVariant}>
                          {pillar.status}
                        </Badge>
                      </div>
                      <p className="text-[12px] font-semibold tracking-wider text-muted uppercase">
                        {pillar.code}
                      </p>
                      <h3 className="text-[17px] font-semibold text-primary">
                        {pillar.title}
                      </h3>
                      <p className="text-[14px] leading-relaxed text-secondary">
                        {pillar.description}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Security & Privacy Assurance Strip */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <div className="rounded-xl border border-border-subtle bg-subtle p-6 sm:p-8">
            <div className="grid gap-6 md:grid-cols-3">
              <div className="flex items-start gap-3.5">
                <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface border border-border-subtle text-brand">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-primary">
                    Verified Account Gate
                  </h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-secondary">
                    Protected patient routes require server-verified sessions and
                    confirmed email ownership before opening medical spaces.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface border border-border-subtle text-brand">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-primary">
                    Strict Patient Isolation
                  </h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-secondary">
                    Every account is isolated so one patient can never inspect,
                    search, or modify another patient&apos;s records.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface border border-border-subtle text-brand">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-primary">
                    Clear Data Provenance
                  </h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-secondary">
                    MedPass separates patient-reported information from future
                    clinically verified entries for safe interpretation.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border-subtle bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-4 py-6 sm:px-6 text-[13px] text-muted">
          <p>MedPass — Patient-Centric Digital Medical Identity</p>
          <div className="flex items-center gap-5">
            <Link href="/terms" className="hover:text-primary transition-colors">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-primary transition-colors">
              Privacy Policy
            </Link>
            <Link href="/login" className="hover:text-primary transition-colors">
              Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
