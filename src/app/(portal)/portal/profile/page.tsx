import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock, ShieldCheck, UserRound } from "lucide-react";
import { EmergencyContactsManager } from "@/components/features/profile/EmergencyContactsManager";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import type { EmergencyContactRow } from "@/types/database";
import {
  Alert,
  Badge,
  buttonStyles,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ProvenanceBadges,
} from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  formatBiologicalSex,
  formatBloodGroup,
  formatDateValue,
  formatOnboardingStatus,
} from "@/lib/utils/format";
import { ensurePatientProfile } from "@/services/patient-profile.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Personal Health Profile",
};

function ProfileField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg border border-blue-accent bg-light-blue p-4">
      <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
        {label}
      </dt>
      <dd
        className={`mt-1 text-[14px] ${
          value
            ? mono
              ? "font-mono text-secondary break-all"
              : "font-medium text-primary"
            : "text-muted italic"
        }`}
      >
        {value ?? "Not recorded yet"}
      </dd>
    </div>
  );
}

export default async function MedicalProfilePage() {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const profileResult = await ensurePatientProfile(supabase, patient.id);

  const profile = profileResult.ok ? profileResult.data : null;

  let emergencyContacts: EmergencyContactRow[] = [];
  if (profile) {
    const { data: contactsData } = await supabase
      .from("emergency_contacts")
      .select("*")
      .eq("patient_id", profile.id)
      .order("is_secondary", { ascending: true })
      .order("created_at", { ascending: true });
    emergencyContacts = (contactsData ?? []) as EmergencyContactRow[];
  }

  return (
    <div className="space-y-8">
      <PortalPageHeader
        icon={<UserRound className="h-6 w-6" />}
        badges={
          <>
            <Badge variant="info" icon={<UserRound className="h-3.5 w-3.5" />}>
              Patient-Owned Record
            </Badge>
            {profile ? (
              <Badge
                variant={profile.onboarding_completed ? "verified" : "caution"}
                icon={
                  profile.onboarding_completed ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )
                }
              >
                Onboarding: {formatOnboardingStatus(profile.onboarding_status)}
              </Badge>
            ) : null}
          </>
        }
        title="Personal Health Profile"
        description="Review the baseline identity and physical details stored in your MedPass database record."
        actions={
          <>
            <Link
              href="/portal/onboarding"
              className={buttonStyles({ variant: "primary", size: "md" })}
            >
              <span>
                {profile?.onboarding_completed
                  ? "Edit Onboarding Details"
                  : "Resume Onboarding"}
              </span>
            </Link>
            <Link
              href="/portal"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Overview</span>
            </Link>
          </>
        }
      />

      {!profileResult.ok ? (
        <Alert variant="error" title="Could not load medical profile">
          {profileResult.error.message}
        </Alert>
      ) : null}

      {profile && !profile.onboarding_completed ? (
        <Alert variant="caution" title="Onboarding not yet completed">
          Your medical profile record is provisioned, and you still have
          required onboarding steps remaining.{" "}
          <Link
            href="/portal/onboarding"
            className="font-medium underline underline-offset-2"
          >
            Continue onboarding
          </Link>
          .
        </Alert>
      ) : null}

      {profile ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Personal Identity</CardTitle>
              <CardDescription>
                Core patient identity stored separately from authentication
                credentials.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <ProfileField
                  label="Full Legal Name"
                  value={profile.full_legal_name}
                />
                <ProfileField
                  label="Preferred Name"
                  value={profile.preferred_name}
                />
                <ProfileField
                  label="Date of Birth"
                  value={formatDateValue(profile.date_of_birth)}
                />
                <ProfileField
                  label="Biological Sex"
                  value={formatBiologicalSex(profile.biological_sex)}
                />
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Physical Baseline</CardTitle>
              <CardDescription>
                Blood group and baseline body measurements when recorded.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <ProfileField
                  label="Blood Group"
                  value={formatBloodGroup(profile.blood_group)}
                />
                <ProfileField
                  label="Height"
                  value={
                    profile.height_cm !== null
                      ? `${profile.height_cm} cm`
                      : null
                  }
                />
                <ProfileField
                  label="Weight"
                  value={
                    profile.weight_kg !== null
                      ? `${profile.weight_kg} kg`
                      : null
                  }
                />
                <ProfileField
                  label="Measurement Date"
                  value={formatDateValue(profile.measurements_recorded_at)}
                />
              </dl>

              {profile.height_cm !== null ||
              profile.weight_kg !== null ||
              profile.measurements_recorded_at !== null ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 px-4 py-3">
                  <span className="text-[13px] font-medium text-secondary">
                    Measurements Provenance
                  </span>
                  <ProvenanceBadges
                    source={profile.measurements_source}
                    verificationStatus={profile.measurements_verification_status}
                    verifiedAt={profile.measurements_verified_at}
                    verificationNotes={profile.measurements_verification_notes}
                  />
                </div>
              ) : null}
            </CardContent>
          </Card>

          <EmergencyContactsManager
            initialContacts={emergencyContacts}
            id="emergency-contacts"
          />

          <Card>
            <CardHeader>
              <CardTitle>Account &amp; Record Metadata</CardTitle>
              <CardDescription>
                Verified ownership and isolation status for this patient profile.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid gap-4 sm:grid-cols-2">
                <ProfileField label="Patient Profile ID" value={profile.id} mono />
                <ProfileField label="Account Email" value={patient.email} />
                <ProfileField
                  label="Profile Created"
                  value={formatDateValue(profile.created_at, true)}
                />
                <ProfileField
                  label="Last Updated"
                  value={formatDateValue(profile.updated_at, true)}
                />
              </dl>

              <div className="flex items-center gap-2 text-[13px] text-secondary pt-1">
                <ShieldCheck
                  className="h-4 w-4 shrink-0 text-brand"
                  aria-hidden="true"
                />
                <span>
                  Protected by PostgreSQL Row Level Security scoped to your
                  verified account.
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
