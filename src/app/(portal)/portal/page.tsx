import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Bell,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  FlaskConical,
  HeartPulse,
  PhoneCall,
  Pill,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from "lucide-react";
import {
  Alert,
  Badge,
  buttonStyles,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ProvenanceBadges,
} from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import {
  buildMedicalHistoryOverviewSections,
  computeMedicalDataCompleteness,
} from "@/lib/portal/completeness";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  allergyDeclarationBadgeVariant,
  allergySeverityBadgeVariant,
  formatAllergyDeclarationStatus,
  formatAllergySeverity,
  formatBiologicalSex,
  formatBloodGroup,
  formatConditionStatus,
  formatDateValue,
  formatDocumentCategory,
  formatEncounterStatus,
  formatEncounterType,
  formatFileSize,
  encounterStatusBadgeVariant,
  formatLabAbnormalFlag,
  formatLabTestCategory,
  formatLabValueDisplay,
  formatMeasurementCategory,
  formatMeasurementType,
  formatMeasurementValueDisplay,
  formatMedicationRegimenSummary,
  formatMedicationStatus,
  formatOnboardingStatus,
  formatRecordSource,
  formatReminderCategory,
  formatReminderStatus,
  formatVerificationStatus,
  labAbnormalFlagBadgeVariant,
  medicationStatusBadgeVariant,
  reminderStatusBadgeVariant,
  verificationStatusBadgeVariant,
} from "@/lib/utils/format";
import { getPortalOverviewData } from "@/services/portal.service";
import { getPatientPortalReminderSummary } from "@/services/reminders.service";
import { getPatientTimelineData } from "@/services/timeline.service";
import { getPatientVerificationTrustSummary } from "@/services/verification-trust.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Patient Overview",
};

export default async function PortalOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const [overviewResult, timelineResult, trustResult, reminderSummary, params] =
    await Promise.all([
      getPortalOverviewData(supabase, patient.id),
      getPatientTimelineData(
        supabase,
        { page: 1, pageSize: 5 },
        { expectedUserId: patient.id }
      ),
      getPatientVerificationTrustSummary(supabase, patient.id),
      getPatientPortalReminderSummary(supabase, patient.id),
      searchParams,
    ]);

  const profile = overviewResult.ok ? overviewResult.data.profile : null;

  if (profile && !profile.onboarding_completed) {
    redirect("/portal/onboarding");
  }

  const displayName =
    profile?.preferred_name ?? profile?.full_legal_name ?? patient.fullName;

  const hasAnyClinicalProfileField = Boolean(
    profile &&
      (profile.full_legal_name ||
        profile.preferred_name ||
        profile.date_of_birth ||
        profile.biological_sex ||
        profile.blood_group ||
        profile.height_cm !== null ||
        profile.weight_kg !== null)
  );

  const completeness = overviewResult.ok
    ? computeMedicalDataCompleteness({
        profile: overviewResult.data.profile,
        conditionsCount: overviewResult.data.conditionsCount,
        familyHistoryCount: overviewResult.data.familyHistoryCount,
        allergiesCount: overviewResult.data.allergiesCount,
        allergyDeclarationStatus:
          overviewResult.data.profile.allergy_declaration_status,
        medicationsCount: overviewResult.data.medicationsCount,
        currentMedicationsCount: overviewResult.data.currentMedicationsCount,
        historicalMedicationsCount:
          overviewResult.data.historicalMedicationsCount,
        encountersCount: overviewResult.data.encountersCount,
        measurementsCount: overviewResult.data.measurementsCount,
        laboratoryResultsCount: overviewResult.data.laboratoryResultsCount,
        documentsCount: overviewResult.data.documentsCount,
        emergencyContactsCount: overviewResult.data.emergencyContactsCount,
      })
    : null;

  const historySummarySections = overviewResult.ok
    ? buildMedicalHistoryOverviewSections({
        conditionsCount: overviewResult.data.conditionsCount,
        activeConditionsCount: overviewResult.data.activeConditionsCount,
        allergiesCount: overviewResult.data.allergiesCount,
        allergyDeclarationStatus:
          overviewResult.data.profile.allergy_declaration_status,
        currentMedicationsCount: overviewResult.data.currentMedicationsCount,
        historicalMedicationsCount:
          overviewResult.data.historicalMedicationsCount,
        encountersCount: overviewResult.data.encountersCount,
        measurementsCount: overviewResult.data.measurementsCount,
        laboratoryResultsCount: overviewResult.data.laboratoryResultsCount,
        abnormalLabResultsCount: overviewResult.data.abnormalLabResultsCount,
        documentsCount: overviewResult.data.documentsCount,
        upcomingRemindersCount: reminderSummary.available
          ? reminderSummary.upcomingCount
          : 0,
        overdueRemindersCount: reminderSummary.available
          ? reminderSummary.overdueCount
          : 0,
      })
    : [];

  return (
    <div className="space-y-8">
      {params.notice === "onboarding_completed" ? (
        <Alert variant="verified" title="Onboarding complete">
          Your medical profile has been saved to your private MedPass account.
        </Alert>
      ) : null}

      {params.notice === "password_updated" ? (
        <Alert variant="verified" title="Password updated">
          Your MedPass password has been updated successfully.
        </Alert>
      ) : null}

      {!overviewResult.ok ? (
        <Alert
          variant={
            overviewResult.error.code === "schema_not_migrated"
              ? "caution"
              : "error"
          }
          title="Unable to load patient records"
        >
          {overviewResult.error.message}
        </Alert>
      ) : null}

      {overviewResult.ok && overviewResult.data.partialError ? (
        <Alert variant="caution" title="Some sections could not be loaded">
          {overviewResult.data.partialError.message}
        </Alert>
      ) : null}

      {/* Welcome Hero Card & Deep Medical Teal Clinical Summary Bar (SS.zip palette) */}
      <section className="rounded-xl border border-border-strong bg-surface p-6 shadow-[0_2px_8px_rgba(0,31,42,0.05)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="mt-0.5 hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-blue-accent bg-light-blue text-brand">
            <HeartPulse className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="verified"
                icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              >
                Verified Patient Account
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
                  Profile: {formatOnboardingStatus(profile.onboarding_status)}
                </Badge>
              ) : null}
            </div>

            <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-tight text-primary">
              Welcome back, {displayName}
            </h1>
            <p className="max-w-2xl text-[14px] leading-relaxed text-secondary">
              This is your private MedPass overview. Your medical profile,
              recorded conditions, emergency contacts, and uploaded medical
              documents stay isolated strictly to your verified account.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/portal/health-passport"
            className={buttonStyles({ variant: "primary", size: "md" })}
          >
            <HeartPulse className="h-4 w-4" aria-hidden="true" />
            <span>Health Passport</span>
          </Link>
          <Link
            href="/portal/timeline"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>Medical Timeline</span>
          </Link>
          <Link
            href="/portal/profile"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            <UserRound className="h-4 w-4" aria-hidden="true" />
            <span>Personal Health Profile</span>
          </Link>
        </div>
      </section>

      {overviewResult.ok ? (
        <section
          aria-label="Clinical snapshot strip"
          className="rounded-xl border border-brand-hover bg-brand px-5 py-4 text-white shadow-[0_2px_10px_rgba(0,79,69,0.18)]"
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/15 border border-white/20 text-white">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[14px] font-semibold text-white">
                  MedPass Clinical Identity Snapshot
                </p>
                <p className="text-[12px] text-light-blue">
                  Live summary across your authenticated health modules
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {profile?.blood_group ? (
                <span className="inline-flex items-center rounded-md border border-error-border bg-error-bg px-2.5 py-1 text-[12px] font-semibold text-error-text">
                  Blood Group: {formatBloodGroup(profile.blood_group)}
                </span>
              ) : null}
              <span className="inline-flex items-center rounded-md border border-verified-border bg-verified-bg px-2.5 py-1 text-[12px] font-semibold text-verified-text">
                {overviewResult.data.conditionsCount} Conditions
              </span>
              <span className="inline-flex items-center rounded-md border border-blue-accent bg-light-blue px-2.5 py-1 text-[12px] font-semibold text-primary">
                {overviewResult.data.currentMedicationsCount} Medications
              </span>
              <span className="inline-flex items-center rounded-md border border-caution-border bg-caution-bg px-2.5 py-1 text-[12px] font-semibold text-caution-text">
                {overviewResult.data.allergiesCount} Allergies
              </span>
              <span className="inline-flex items-center rounded-md border border-blue-accent bg-light-blue px-2.5 py-1 text-[12px] font-semibold text-primary">
                {overviewResult.data.documentsCount} Documents
              </span>
            </div>
          </div>
        </section>
      ) : null}

      {/* Profile Completion Status */}
      {profile ? (
        profile.onboarding_completed ? (
          <Alert variant="verified" title="Medical profile completed">
            Your baseline medical profile is complete. You can review your stored
            details anytime under Personal Health Profile.
          </Alert>
        ) : (
          <Alert variant="caution" title="Your medical profile is not yet complete">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p>
                Core patient identity, baseline measurements, and emergency
                contacts have not been completed yet. Complete guided onboarding
                to finish setting up your medical profile.
              </p>
              <Link
                href="/portal/onboarding"
                className={buttonStyles({
                  variant: "secondary",
                  size: "sm",
                  className: "shrink-0",
                })}
              >
                <span>
                  {profile.onboarding_status === "in_progress"
                    ? "Continue Onboarding"
                    : "Start Onboarding"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </Alert>
        )
      ) : null}

      {/* Medical Data Completeness & Documentation Coverage */}
      {completeness ? (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <CardTitle>Medical Record Coverage Indicators</CardTitle>
              <CardDescription>
                {completeness.completedOrReviewedCount} of{" "}
                {completeness.totalDomains} medical record areas have documented
                entries or a confirmed patient review.
              </CardDescription>
            </div>
            <Link
              href="/portal/health-passport"
              className={buttonStyles({ variant: "secondary", size: "sm" })}
            >
              <HeartPulse className="h-4 w-4" aria-hidden="true" />
              <span>Open Health Passport</span>
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {completeness.items.map((item) => (
                <div
                  key={item.key}
                  className="flex flex-col justify-between gap-2.5 rounded-lg border border-blue-accent bg-light-blue p-3.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-semibold text-primary">
                        {item.label}
                      </p>
                      <Badge
                        variant={
                          item.status === "recorded" ||
                          item.status === "reviewed_not_applicable"
                            ? "verified"
                            : item.status === "partial"
                              ? "caution"
                              : "neutral"
                        }
                        className="shrink-0"
                      >
                        {item.statusLabel}
                      </Badge>
                    </div>
                    <p className="text-[12px] text-secondary">{item.detail}</p>
                  </div>
                  <Link
                    href={item.href}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
            <p className="text-[12px] text-muted">{completeness.disclaimer}</p>
          </CardContent>
        </Card>
      ) : null}

      {/* Section Label: Current Medical Information */}
      <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
        <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
        <h2 className="text-[15px] font-semibold text-primary">
          Current Medical Information &amp; Core Records
        </h2>
      </div>

      {/* Dashboard Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Medical Profile Summary */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Personal Health Profile Summary</CardTitle>
              <CardDescription>
                Baseline identity and physical information stored in your profile.
              </CardDescription>
            </div>
            <Link
              href="/portal/profile"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              View profile
            </Link>
          </CardHeader>
          <CardContent>
            {profile && hasAnyClinicalProfileField ? (
              <dl className="grid gap-3 sm:grid-cols-2">
                {profile.full_legal_name ? (
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
                    <dt className="text-[12px] font-medium text-muted">
                      Full Legal Name
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-primary">
                      {profile.full_legal_name}
                    </dd>
                  </div>
                ) : null}

                {profile.preferred_name ? (
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
                    <dt className="text-[12px] font-medium text-muted">
                      Preferred Name
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-primary">
                      {profile.preferred_name}
                    </dd>
                  </div>
                ) : null}

                {profile.date_of_birth ? (
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
                    <dt className="text-[12px] font-medium text-muted">
                      Date of Birth
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-primary tabular-nums">
                      {formatDateValue(profile.date_of_birth)}
                    </dd>
                  </div>
                ) : null}

                {profile.biological_sex ? (
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
                    <dt className="text-[12px] font-medium text-muted">
                      Biological Sex
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-primary">
                      {formatBiologicalSex(profile.biological_sex)}
                    </dd>
                  </div>
                ) : null}

                {profile.blood_group ? (
                  <div className="rounded-lg border border-error-border bg-error-bg p-3.5">
                    <dt className="text-[12px] font-medium text-error-text">
                      Blood Group
                    </dt>
                    <dd className="mt-1 text-[14px] font-semibold text-error-text">
                      {formatBloodGroup(profile.blood_group)}
                    </dd>
                  </div>
                ) : null}

                {profile.height_cm !== null ? (
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
                    <dt className="text-[12px] font-medium text-muted">
                      Height
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-primary tabular-nums">
                      {profile.height_cm} cm
                    </dd>
                  </div>
                ) : null}

                {profile.weight_kg !== null ? (
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
                    <dt className="text-[12px] font-medium text-muted">
                      Weight
                    </dt>
                    <dd className="mt-1 text-[14px] font-medium text-primary tabular-nums">
                      {profile.weight_kg} kg
                    </dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <EmptyState
                icon={<UserRound className="h-5 w-5" aria-hidden="true" />}
                title="No medical profile details recorded yet"
                description="Your profile record is provisioned, and no personal health baseline fields have been added yet."
                action={
                  <Link
                    href="/portal/profile"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Inspect Medical Profile
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        {/* Medical History */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Health History</CardTitle>
              <CardDescription>
                Recorded medical conditions linked to your patient profile.
              </CardDescription>
            </div>
            <Link
              href="/portal/medical-history"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Manage history
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {overviewResult.ok ? (
              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
                  <dt className="text-[12px] font-medium text-muted">
                    Recorded Conditions
                  </dt>
                  <dd className="mt-1 text-[18px] font-semibold text-primary tabular-nums">
                    {overviewResult.data.conditionsCount}
                  </dd>
                </div>
                <div className="rounded-lg border border-verified-border bg-verified-bg p-3">
                  <dt className="text-[12px] font-medium text-verified-text">
                    Active Conditions
                  </dt>
                  <dd className="mt-1 text-[18px] font-semibold text-verified-text tabular-nums">
                    {overviewResult.data.activeConditionsCount}
                  </dd>
                </div>
              </dl>
            ) : null}

            {overviewResult.ok &&
            overviewResult.data.mostRecentlyUpdatedCondition ? (
              <div className="rounded-lg border border-info-border bg-info-bg px-3.5 py-2.5 text-[13px] text-info-text">
                <span className="font-medium">Most recently updated:</span>{" "}
                {
                  overviewResult.data.mostRecentlyUpdatedCondition
                    .condition_name
                }{" "}
                (
                {formatConditionStatus(
                  overviewResult.data.mostRecentlyUpdatedCondition.status
                )}
                ) •{" "}
                <span className="tabular-nums">
                  {formatDateValue(
                    overviewResult.data.mostRecentlyUpdatedCondition.updated_at,
                    true
                  )}
                </span>
              </div>
            ) : null}

            {overviewResult.ok && overviewResult.data.conditions.length > 0 ? (
              <div className="space-y-3">
                <ul className="divide-y divide-border-subtle">
                  {overviewResult.data.conditions.map((condition) => (
                    <li
                      key={condition.id}
                      className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-primary">
                          {condition.condition_name}
                        </p>
                        <p className="text-[12px] text-muted tabular-nums">
                          Status: {formatConditionStatus(condition.status)}
                          {" • "}
                          Source: {formatRecordSource(condition.source)}
                          {condition.diagnosis_date
                            ? ` • Diagnosed ${formatDateValue(condition.diagnosis_date)}`
                            : ""}
                        </p>
                      </div>
                      <Badge
                        variant={verificationStatusBadgeVariant(
                          condition.verification_status
                        )}
                      >
                        {formatVerificationStatus(condition.verification_status)}
                      </Badge>
                    </li>
                  ))}
                </ul>

                <Link
                  href="/portal/medical-history"
                  className={buttonStyles({
                    variant: "secondary",
                    size: "sm",
                    fullWidth: true,
                  })}
                >
                  <span>Open Full Health History &amp; Timeline</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" aria-hidden="true" />}
                title="No medical conditions recorded"
                description="Add conditions in Health History to track active or resolved diagnoses over time."
                action={
                  <Link
                    href="/portal/medical-history"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Go to Health History
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        {/* Allergies & Adverse Reactions */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Allergies &amp; Reactions</CardTitle>
              <CardDescription>
                Your explicit allergy declaration and active reaction records.
              </CardDescription>
            </div>
            <Link
              href="/portal/allergies"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Manage allergies
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {overviewResult.ok ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-accent bg-light-blue px-3.5 py-2.5">
                  <span className="text-[12px] font-medium text-muted">
                    Declaration status
                  </span>
                  <Badge
                    variant={allergyDeclarationBadgeVariant(
                      overviewResult.data.profile.allergy_declaration_status
                    )}
                  >
                    {formatAllergyDeclarationStatus(
                      overviewResult.data.profile.allergy_declaration_status
                    )}
                  </Badge>
                </div>

                <dl className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
                    <dt className="text-[12px] font-medium text-muted">
                      Active Reactions
                    </dt>
                    <dd className="mt-1 text-[18px] font-semibold text-primary tabular-nums">
                      {overviewResult.data.activeAllergiesCount}
                    </dd>
                  </div>
                  <div
                    className={`rounded-lg border p-3 ${
                      overviewResult.data.lifeThreateningAllergiesCount > 0
                        ? "border-error-border bg-error-bg"
                        : "border-blue-accent bg-light-blue"
                    }`}
                  >
                    <dt className="text-[12px] font-medium text-muted">
                      Life-Threatening
                    </dt>
                    <dd
                      className={`mt-1 text-[18px] font-semibold tabular-nums ${
                        overviewResult.data.lifeThreateningAllergiesCount > 0
                          ? "text-error-text"
                          : "text-primary"
                      }`}
                    >
                      {overviewResult.data.lifeThreateningAllergiesCount}
                    </dd>
                  </div>
                </dl>

                {overviewResult.data.allergies.length > 0 ? (
                  <div className="space-y-3">
                    <ul className="divide-y divide-border-subtle">
                      {overviewResult.data.allergies.map((allergy) => (
                        <li
                          key={allergy.id}
                          className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-primary">
                              {allergy.allergen_name}
                            </p>
                            <p className="text-[12px] text-muted">
                              Source: {formatRecordSource(allergy.source)}
                              {allergy.known_trigger
                                ? ` • Trigger: ${allergy.known_trigger}`
                                : ""}
                            </p>
                          </div>
                          <Badge
                            variant={allergySeverityBadgeVariant(
                              allergy.severity
                            )}
                          >
                            {formatAllergySeverity(allergy.severity)}
                          </Badge>
                        </li>
                      ))}
                    </ul>

                    <Link
                      href="/portal/allergies"
                      className={buttonStyles({
                        variant: "secondary",
                        size: "sm",
                        fullWidth: true,
                      })}
                    >
                      <span>Open Allergy Registry</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                ) : (
                  <EmptyState
                    icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
                    title="No allergy records added"
                    description="Record allergies or explicitly state No Known Allergies in your Allergy Registry."
                    action={
                      <Link
                        href="/portal/allergies"
                        className={buttonStyles({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        Go to Allergy Registry
                      </Link>
                    }
                  />
                )}
              </>
            ) : null}
          </CardContent>
        </Card>

        {/* Medications */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Medications</CardTitle>
              <CardDescription>
                Current and historical prescription, OTC, and supplement
                records.
              </CardDescription>
            </div>
            <Link
              href="/portal/medications"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Manage medications
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {overviewResult.ok ? (
              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-verified-border bg-verified-bg p-3">
                  <dt className="text-[12px] font-medium text-verified-text">
                    Current Treatments
                  </dt>
                  <dd className="mt-1 text-[18px] font-semibold text-verified-text tabular-nums">
                    {overviewResult.data.currentMedicationsCount}
                  </dd>
                </div>
                <div className="rounded-lg border border-blue-accent bg-light-blue p-3">
                  <dt className="text-[12px] font-medium text-muted">
                    Historical / Past
                  </dt>
                  <dd className="mt-1 text-[18px] font-semibold text-primary tabular-nums">
                    {overviewResult.data.historicalMedicationsCount}
                  </dd>
                </div>
              </dl>
            ) : null}

            {overviewResult.ok && overviewResult.data.medications.length > 0 ? (
              <div className="space-y-3">
                <ul className="divide-y divide-border-subtle">
                  {overviewResult.data.medications.map((med) => {
                    const regimen = formatMedicationRegimenSummary({
                      strength: med.strength,
                      strengthUnit: med.strength_unit,
                      dosageAmount: med.dosage_amount,
                      dosageUnit: med.dosage_unit,
                      frequency: med.frequency,
                      route: med.route,
                    });
                    return (
                      <li
                        key={med.id}
                        className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-primary">
                            {med.medication_name}
                          </p>
                          <p className="text-[12px] text-muted tabular-nums">
                            {regimen ? `${regimen} • ` : ""}
                            Source: {formatRecordSource(med.source)}
                            {med.start_date
                              ? ` • Started ${formatDateValue(med.start_date)}`
                              : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                          <Badge
                            variant={medicationStatusBadgeVariant(med.status)}
                          >
                            {formatMedicationStatus(med.status)}
                          </Badge>
                          <Badge
                            variant={verificationStatusBadgeVariant(
                              med.verification_status
                            )}
                          >
                            {formatVerificationStatus(med.verification_status)}
                          </Badge>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <Link
                  href="/portal/medications"
                  className={buttonStyles({
                    variant: "secondary",
                    size: "sm",
                    fullWidth: true,
                  })}
                >
                  <span>Open Medications Registry</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<Pill className="h-5 w-5" aria-hidden="true" />}
                title="No medications recorded"
                description="Add active prescriptions, over-the-counter medicines, supplements, or past treatment courses."
                action={
                  <Link
                    href="/portal/medications"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Go to Medications
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        {/* Emergency Contacts */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Visit Records</CardTitle>
              <CardDescription>
                {overviewResult.ok
                  ? `${overviewResult.data.encountersCount} active or planned ${
                      overviewResult.data.encountersCount === 1
                        ? "encounter"
                        : "encounters"
                    } recorded in your history.`
                  : "Hospital stays, clinic consultations, and emergency visits."}
              </CardDescription>
            </div>
            <Link
              href="/portal/encounters"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Details
            </Link>
          </CardHeader>
          <CardContent>
            {overviewResult.ok && overviewResult.data.encounters.length > 0 ? (
              <div className="space-y-4">
                <ul className="divide-y divide-border-subtle">
                  {overviewResult.data.encounters.map((enc) => (
                    <li
                      key={enc.id}
                      className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/portal/encounters?encounterId=${encodeURIComponent(enc.id)}`}
                          className="block text-[14px] font-medium text-primary hover:text-brand hover:underline truncate"
                        >
                          {enc.title}
                        </Link>
                        <p className="text-[12px] text-muted tabular-nums">
                          {formatEncounterType(enc.encounter_type)} •{" "}
                          {formatDateValue(enc.encounter_date)}
                          {enc.facility_name ? ` • ${enc.facility_name}` : ""}
                        </p>
                      </div>
                      <Badge
                        variant={encounterStatusBadgeVariant(enc.status)}
                        className="shrink-0"
                      >
                        {formatEncounterStatus(enc.status)}
                      </Badge>
                    </li>
                  ))}
                </ul>
                <Link
                  href="/portal/encounters"
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <span>Open Visit Records</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<Stethoscope className="h-5 w-5" aria-hidden="true" />}
                title="No medical encounters recorded"
                description="Log consultations, hospital admissions, emergency visits, and linked conditions, medications, and documents."
                action={
                  <Link
                    href="/portal/encounters"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <span>Open Visit Records</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        {/* Emergency Contacts */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Emergency Contacts</CardTitle>
              <CardDescription>
                Trusted contacts associated with your MedPass identity.
              </CardDescription>
            </div>
            <Link
              href="/portal/profile#emergency-contacts"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Manage in Profile
            </Link>
          </CardHeader>
          <CardContent>
            {overviewResult.ok &&
            overviewResult.data.emergencyContacts.length > 0 ? (
              <ul className="divide-y divide-border-subtle">
                {overviewResult.data.emergencyContacts.map((contact) => (
                  <li
                    key={contact.id}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-primary">
                        {contact.contact_name}
                      </p>
                      <p className="text-[12px] text-muted tabular-nums">
                        {contact.relationship} • {contact.phone_number}
                      </p>
                    </div>
                    <Badge variant={contact.is_secondary ? "neutral" : "info"}>
                      {contact.is_secondary ? "Secondary" : "Primary"}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<PhoneCall className="h-5 w-5" aria-hidden="true" />}
                title="No emergency contacts added yet"
                description="Add trusted family members or caregivers during guided onboarding so urgent contacts are on file."
                action={
                  <Link
                    href="/portal/profile#emergency-contacts"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <span>Add Emergency Contact</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        {/* Documents */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Medical Documents</CardTitle>
              <CardDescription>
                {overviewResult.ok
                  ? `${overviewResult.data.documentsCount} ${
                      overviewResult.data.documentsCount === 1
                        ? "document"
                        : "documents"
                    } stored privately in your vault.`
                  : "Prescriptions, lab reports, and discharge summaries."}
              </CardDescription>
            </div>
            <Link
              href="/portal/documents"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Details
            </Link>
          </CardHeader>
          <CardContent>
            {overviewResult.ok && overviewResult.data.documents.length > 0 ? (
              <div className="space-y-4">
                <ul className="divide-y divide-border-subtle">
                  {overviewResult.data.documents.map((doc) => {
                    const documentDateLabel = formatDateValue(doc.document_date);
                    const uploadDateLabel = formatDateValue(doc.created_at);

                    return (
                      <li
                        key={doc.id}
                        className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/portal/documents?documentId=${encodeURIComponent(doc.id)}`}
                            className="block text-[14px] font-medium text-primary hover:text-brand hover:underline truncate"
                          >
                            {doc.title}
                          </Link>
                          <p className="text-[12px] text-muted tabular-nums">
                            {formatFileSize(doc.file_size)}
                            {doc.issuing_organization
                              ? ` • ${doc.issuing_organization}`
                              : ""}
                            {documentDateLabel
                              ? ` • Dated ${documentDateLabel}`
                              : uploadDateLabel
                                ? ` • Uploaded ${uploadDateLabel}`
                                : ""}
                          </p>
                        </div>
                        <Badge variant="info" className="shrink-0">
                          {formatDocumentCategory(doc.category)}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
                <Link
                  href="/portal/documents"
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <span>Open Medical Documents</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<FileText className="h-5 w-5" aria-hidden="true" />}
                title="No medical documents uploaded yet"
                description="Upload laboratory reports, prescriptions, imaging summaries, and discharge files privately to your MedPass vault."
                action={
                  <Link
                    href="/portal/documents"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <span>Upload Document</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Measurements & Laboratory Results */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Measurements */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Health Measurements</CardTitle>
              <CardDescription>
                {overviewResult.ok
                  ? overviewResult.data.modulesAvailable.measurements
                    ? `${overviewResult.data.measurementsCount} longitudinal vital or body ${
                        overviewResult.data.measurementsCount === 1
                          ? "measurement"
                          : "measurements"
                      } recorded.`
                    : "Longitudinal vitals and body measurements."
                  : "Blood pressure, heart rate, weight, and vitals."}
              </CardDescription>
            </div>
            <Link
              href="/portal/measurements"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Details
            </Link>
          </CardHeader>
          <CardContent>
            {overviewResult.ok &&
            !overviewResult.data.modulesAvailable.measurements ? (
              <p className="text-[13px] text-secondary">
                Longitudinal measurements will activate after the measurements
                database migration is applied.
              </p>
            ) : overviewResult.ok &&
              overviewResult.data.measurements.length > 0 ? (
              <div className="space-y-4">
                <ul className="divide-y divide-border-subtle">
                  {overviewResult.data.measurements.map((meas) => (
                    <li
                      key={meas.id}
                      className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/portal/measurements?measurementId=${encodeURIComponent(meas.id)}`}
                            className="block text-[14px] font-medium text-primary hover:text-brand hover:underline truncate"
                          >
                            {meas.measurement_label ||
                              formatMeasurementType(meas.measurement_type)}
                            :{" "}
                            <span className="font-semibold tabular-nums">
                              {formatMeasurementValueDisplay({
                                measurement_type: meas.measurement_type,
                                numeric_value: meas.numeric_value,
                                secondary_value: meas.secondary_value,
                                unit: meas.unit,
                              })}
                            </span>
                          </Link>
                          <p className="text-[12px] text-muted tabular-nums">
                            {formatMeasurementCategory(meas.measurement_category)}{" "}
                            • Measured {formatDateValue(meas.measured_at)}
                            {meas.reference_range_text
                              ? ` • Ref: ${meas.reference_range_text}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <ProvenanceBadges
                        source={meas.source}
                        verificationStatus={meas.verification_status}
                      />
                    </li>
                  ))}
                </ul>
                <Link
                  href="/portal/measurements"
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <span>Open Health Measurements</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<Activity className="h-5 w-5" aria-hidden="true" />}
                title="No longitudinal measurements recorded"
                description="Track blood pressure, heart rate, temperature, SpO2, weight, and BMI over time."
                action={
                  <Link
                    href="/portal/measurements"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <span>Record Measurement</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        {/* Recent Laboratory Results */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Lab Results</CardTitle>
              <CardDescription>
                {overviewResult.ok
                  ? overviewResult.data.modulesAvailable.laboratory
                    ? `${overviewResult.data.laboratoryResultsCount} laboratory ${
                        overviewResult.data.laboratoryResultsCount === 1
                          ? "result"
                          : "results"
                      } recorded${
                        overviewResult.data.abnormalLabResultsCount > 0
                          ? ` (${overviewResult.data.abnormalLabResultsCount} outside reference range)`
                          : ""
                      }.`
                    : "Structured diagnostic blood tests and pathology panels."
                  : "Blood work, metabolic panels, and pathology reports."}
              </CardDescription>
            </div>
            <Link
              href="/portal/laboratory"
              className="text-[13px] font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2 shrink-0"
            >
              Details
            </Link>
          </CardHeader>
          <CardContent>
            {overviewResult.ok &&
            !overviewResult.data.modulesAvailable.laboratory ? (
              <p className="text-[13px] text-secondary">
                Laboratory records will activate after the laboratory database
                migration is applied.
              </p>
            ) : overviewResult.ok &&
              overviewResult.data.laboratoryResults.length > 0 ? (
              <div className="space-y-4">
                <ul className="divide-y divide-border-subtle">
                  {overviewResult.data.laboratoryResults.map((lab) => (
                    <li
                      key={lab.id}
                      className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/portal/laboratory?labResultId=${encodeURIComponent(lab.id)}`}
                            className="block text-[14px] font-medium text-primary hover:text-brand hover:underline truncate"
                          >
                            {lab.test_name}:{" "}
                            <span className="font-semibold tabular-nums">
                              {formatLabValueDisplay({
                                result_type: lab.result_type,
                                numeric_value: lab.numeric_value,
                                qualitative_value: lab.qualitative_value,
                                result_text: lab.result_text,
                                unit: lab.unit,
                              })}
                            </span>
                          </Link>
                          <p className="text-[12px] text-muted tabular-nums">
                            {formatLabTestCategory(lab.test_category)} • Tested{" "}
                            {formatDateValue(lab.test_date)}
                            {lab.reference_range_text
                              ? ` • Ref: ${lab.reference_range_text}`
                              : ""}
                          </p>
                        </div>
                        <Badge
                          variant={labAbnormalFlagBadgeVariant(lab.abnormal_flag)}
                          className="shrink-0"
                        >
                          {formatLabAbnormalFlag(lab.abnormal_flag)}
                        </Badge>
                      </div>
                      <ProvenanceBadges
                        source={lab.source}
                        verificationStatus={lab.verification_status}
                      />
                    </li>
                  ))}
                </ul>
                <Link
                  href="/portal/laboratory"
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <span>Open Lab Results</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<FlaskConical className="h-5 w-5" aria-hidden="true" />}
                title="No laboratory results recorded"
                description="Log numeric or qualitative lab results with reference ranges and link supporting PDF reports."
                action={
                  <Link
                    href="/portal/laboratory"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    <span>Open Lab Results</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Longitudinal Medical History Overview */}
      {historySummarySections.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle>Longitudinal Medical History Overview</CardTitle>
              <CardDescription>
                Structured non-diagnostic summary of records currently stored
                across each MedPass clinical module.
              </CardDescription>
            </div>
            <Link
              href="/portal/health-passport"
              className={buttonStyles({ variant: "secondary", size: "sm" })}
            >
              <span>Full Health Passport</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {historySummarySections.map((sec) => (
                <div
                  key={sec.key}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/35 p-3.5"
                >
                  <div className="space-y-1">
                    <p className="text-[13px] font-semibold text-primary">
                      {sec.title}
                    </p>
                    <p
                      className={`text-[12px] ${
                        sec.hasRecords ? "text-secondary" : "text-muted italic"
                      }`}
                    >
                      {sec.summary}
                    </p>
                  </div>
                  <Link
                    href={sec.href}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
                  >
                    <span>{sec.linkLabel}</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Section Label: Recent Activity, Reminders & Trust */}
      <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
        <Clock className="h-4 w-4 text-brand" aria-hidden="true" />
        <h2 className="text-[15px] font-semibold text-primary">
          Recent Medical Activity, Reminders &amp; Verification
        </h2>
      </div>

      {/* Recent Medical Activity (Unified Medical Timeline Preview) */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle>Recent Medical Activity</CardTitle>
            <CardDescription>
              Latest chronological events normalized across your encounters,
              medications, conditions, allergies, measurements, and documents.
            </CardDescription>
          </div>
          <Link
            href="/portal/timeline"
            className={buttonStyles({ variant: "secondary", size: "sm" })}
          >
            <span>Open Complete Timeline</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent>
          {timelineResult.ok && timelineResult.data.events.length > 0 ? (
            <ul className="divide-y divide-border-subtle">
              {timelineResult.data.events.map((evt) => (
                <li
                  key={evt.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info">{evt.eventTypeLabel}</Badge>
                      {evt.statusBadge ? (
                        <Badge variant={evt.statusBadge.variant}>
                          {evt.statusBadge.label}
                        </Badge>
                      ) : null}
                      <span className="text-[12px] text-muted tabular-nums">
                        {evt.occurredAt
                          ? formatDateValue(evt.occurredAt)
                          : "Date not recorded"}{" "}
                        ({evt.dateKindLabel})
                      </span>
                    </div>
                    <Link
                      href={evt.navigationHref}
                      className="block text-[14px] font-medium text-primary hover:text-brand hover:underline truncate"
                    >
                      {evt.title}
                    </Link>
                    {evt.summary ? (
                      <p className="text-[12px] text-secondary truncate">
                        {evt.summary}
                      </p>
                    ) : null}
                  </div>
                  <Link
                    href={evt.navigationHref}
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline shrink-0"
                  >
                    <span>{evt.navigationLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<Clock className="h-5 w-5" aria-hidden="true" />}
              title="No recent medical activity yet"
              description="Record an encounter, medication, condition, allergy, or document upload to see your chronological MedPass activity here."
              action={
                <Link
                  href="/portal/timeline"
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <span>Go to Medical Timeline</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Data Provenance & Verification Overview */}
      {trustResult.ok ? (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle>Record Verification Overview</CardTitle>
              <CardDescription>
                Verification indicates clinical or source review status—unverified
                patient-reported entries remain valid parts of your personal
                health history.
              </CardDescription>
            </div>
            <Link
              href="/portal/verification"
              className={buttonStyles({ variant: "secondary", size: "sm" })}
            >
              <span>Inspect Verification Status</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-[13px]">
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                <p className="text-[12px] text-muted">Total Tracked Records</p>
                <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                  {trustResult.data.totalRecordsCount}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                <p className="text-[12px] text-muted">Clinically Verified</p>
                <p className="mt-0.5 text-[18px] font-semibold text-brand tabular-nums">
                  {trustResult.data.verifiedCount}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                <p className="text-[12px] text-muted">Awaiting Verification</p>
                <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                  {trustResult.data.needsVerificationCount}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                <p className="text-[12px] text-muted">Document-Supported</p>
                <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                  {trustResult.data.linkedToDocumentCount}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Medical Reminders & Upcoming Follow-Ups */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <CardTitle>Reminders &amp; Upcoming Follow-Ups</CardTitle>
              <CardDescription>
                Personal reminders for follow-ups, expected medication refills,
                and laboratory re-tests.
              </CardDescription>
            </div>
          </div>
          <Link
            href="/portal/reminders"
            className={buttonStyles({ variant: "secondary", size: "sm" })}
          >
            <span>Open Reminders</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </CardHeader>
        <CardContent className="space-y-4">
          {!reminderSummary.available ? (
            <p className="text-[13px] text-secondary">
              Medical reminders will activate once the reminders database
              migration is applied.
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-[13px]">
                <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                  <p className="text-[12px] text-muted">Past Due</p>
                  <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                    {reminderSummary.overdueCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                  <p className="text-[12px] text-muted">Upcoming Total</p>
                  <p className="mt-0.5 text-[18px] font-semibold text-brand tabular-nums">
                    {reminderSummary.upcomingCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                  <p className="text-[12px] text-muted">Follow-Ups</p>
                  <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                    {reminderSummary.upcomingFollowUpsCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                  <p className="text-[12px] text-muted">Medication Refills</p>
                  <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                    {reminderSummary.upcomingRefillsCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3">
                  <p className="text-[12px] text-muted">Lab Reminders</p>
                  <p className="mt-0.5 text-[18px] font-semibold text-primary tabular-nums">
                    {reminderSummary.upcomingLabRemindersCount}
                  </p>
                </div>
              </div>

              {reminderSummary.nextReminder ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-accent bg-light-blue/40 p-3.5 text-[13px]">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="info">Next Reminder</Badge>
                      <Badge variant="neutral">
                        {formatReminderCategory(
                          reminderSummary.nextReminder.category
                        )}
                      </Badge>
                      <Badge
                        variant={reminderStatusBadgeVariant(
                          reminderSummary.nextReminder.effectiveStatus
                        )}
                      >
                        {formatReminderStatus(
                          reminderSummary.nextReminder.effectiveStatus
                        )}
                      </Badge>
                    </div>
                    <p className="font-semibold text-primary">
                      {reminderSummary.nextReminder.title}
                    </p>
                    <p className="text-[12px] text-secondary tabular-nums">
                      Scheduled{" "}
                      {formatDateValue(
                        reminderSummary.nextReminder.scheduled_date
                      )}
                      {reminderSummary.nextReminder.scheduled_time
                        ? ` at ${reminderSummary.nextReminder.scheduled_time}`
                        : ""}
                    </p>
                  </div>
                  <Link
                    href="/portal/reminders"
                    className={buttonStyles({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Manage
                  </Link>
                </div>
              ) : (
                <p className="text-[13px] text-secondary">
                  No upcoming reminders scheduled yet. Create reminders for
                  follow-ups, medication refills, or lab re-tests.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
