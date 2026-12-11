import type { ReactNode } from "react";
import { SessionWatcher } from "@/components/features/auth/SessionWatcher";
import { PortalShell } from "@/components/layout/PortalShell";
import { requireVerifiedPatientWithProfile } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { patient, profileResult } = await requireVerifiedPatientWithProfile();
  const onboardingCompleted = profileResult.ok
    ? profileResult.data.onboarding_completed
    : false;
  const displayName =
    profileResult.ok &&
    (profileResult.data.preferred_name ?? profileResult.data.full_legal_name)
      ? (profileResult.data.preferred_name ??
          profileResult.data.full_legal_name ??
          patient.fullName)
      : patient.fullName;

  return (
    <PortalShell
      patientName={displayName}
      patientEmail={patient.email}
      onboardingCompleted={onboardingCompleted}
    >
      <SessionWatcher />
      {children}
    </PortalShell>
  );
}
