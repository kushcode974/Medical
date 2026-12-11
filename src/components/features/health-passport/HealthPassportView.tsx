import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  FlaskConical,
  HeartPulse,
  Pencil,
  PhoneCall,
  Pill,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Users,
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
  RecordAuditHistoryCard,
} from "@/components/ui";
import {
  buildMedicalHistoryOverviewSections,
  computeMedicalDataCompleteness,
} from "@/lib/portal/completeness";
import {
  allergyDeclarationBadgeVariant,
  allergySeverityBadgeVariant,
  allergyStatusBadgeVariant,
  conditionSeverityBadgeVariant,
  conditionStatusBadgeVariant,
  encounterStatusBadgeVariant,
  formatAllergenCategory,
  formatAllergyDeclarationStatus,
  formatAllergyReactionType,
  formatAllergySeverity,
  formatAllergyStatus,
  formatBiologicalSex,
  formatBloodGroup,
  formatConditionCategory,
  formatConditionSeverity,
  formatConditionStatus,
  formatDateValue,
  formatDocumentCategory,
  formatEncounterStatus,
  formatEncounterType,
  formatFamilyHistoryStatus,
  formatFileSize,
  formatLabAbnormalFlag,
  formatLabTestCategory,
  formatLabValueDisplay,
  formatMeasurementCategory,
  formatMeasurementType,
  formatMeasurementValueDisplay,
  formatMedicationCategory,
  formatMedicationRegimenSummary,
  formatMedicationStatus,
  formatMedicationType,
  formatOnboardingStatus,
  formatReminderCategory,
  formatReminderStatus,
  isActiveEncounterStatus,
  isCurrentMedicationStatus,
  labAbnormalFlagBadgeVariant,
  medicationStatusBadgeVariant,
  reminderStatusBadgeVariant,
} from "@/lib/utils/format";
import type { HealthPassportData } from "@/services/health-passport.service";
import type { PortalReminderOverviewSummary } from "@/services/reminders.service";
import type {
  FamilyHistoryStatus,
  MedicalEncounterRow,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
} from "@/types/database";
import { HealthPassportTimelineSection } from "./HealthPassportTimelineSection";

interface HealthPassportViewProps {
  data: HealthPassportData;
  encounters?: MedicalEncounterRow[];
  measurements?: PatientMeasurementRow[];
  laboratoryResults?: PatientLaboratoryResultRow[];
  measurementsAvailable?: boolean;
  laboratoryAvailable?: boolean;
  reminderSummary?: PortalReminderOverviewSummary | null;
}

function IdentityField({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  const display = value && value.trim().length > 0 ? value : null;
  return (
    <div className="rounded-lg border border-blue-accent bg-light-blue p-3.5">
      <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
        {label}
      </dt>
      <dd
        className={`mt-1 text-[14px] ${
          display ? "font-medium text-primary" : "text-muted italic"
        }`}
      >
        {display ?? "Not provided"}
      </dd>
    </div>
  );
}

function familyStatusVariant(status: FamilyHistoryStatus) {
  switch (status) {
    case "reported":
      return "info" as const;
    default:
      return "neutral" as const;
  }
}

export function HealthPassportView({
  data,
  encounters = [],
  measurements = [],
  laboratoryResults = [],
  measurementsAvailable = true,
  laboratoryAvailable = true,
  reminderSummary = null,
}: HealthPassportViewProps) {
  const activeEncounters = encounters.filter((item) =>
    isActiveEncounterStatus(item.status)
  );
  const {
    profile,
    ageYears,
    completeness,
    conditions,
    allergies,
    medications,
    allergyDeclarationConflict,
    familyHistory,
    emergencyContacts,
    documentsSummary,
    timeline,
    timelinePagination,
    overview,
  } = data;

  const abnormalLabsCount = laboratoryResults.filter((lab) =>
    ["low", "high", "critical_low", "critical_high", "abnormal"].includes(
      lab.abnormal_flag
    )
  ).length;

  const medicalCoverage = computeMedicalDataCompleteness({
    profile,
    conditionsCount: overview.totalConditions,
    familyHistoryCount: overview.totalFamilyHistory,
    allergiesCount: overview.totalAllergies,
    allergyDeclarationStatus: overview.allergyDeclarationStatus,
    medicationsCount: overview.totalMedications,
    currentMedicationsCount: overview.currentMedications,
    historicalMedicationsCount: overview.historicalMedications,
    encountersCount: activeEncounters.length,
    measurementsCount: measurements.length,
    laboratoryResultsCount: laboratoryResults.length,
    documentsCount: overview.totalDocuments,
    emergencyContactsCount: overview.totalEmergencyContacts,
  });

  const historySummarySections = buildMedicalHistoryOverviewSections({
    conditionsCount: overview.totalConditions,
    activeConditionsCount: overview.activeConditions,
    allergiesCount: overview.totalAllergies,
    allergyDeclarationStatus: overview.allergyDeclarationStatus,
    currentMedicationsCount: overview.currentMedications,
    historicalMedicationsCount: overview.historicalMedications,
    encountersCount: activeEncounters.length,
    measurementsCount: measurements.length,
    laboratoryResultsCount: laboratoryResults.length,
    abnormalLabResultsCount: abnormalLabsCount,
    documentsCount: overview.totalDocuments,
    upcomingRemindersCount:
      reminderSummary?.available ? reminderSummary.upcomingCount : 0,
    overdueRemindersCount:
      reminderSummary?.available ? reminderSummary.overdueCount : 0,
  });

  const displayName =
    profile.preferred_name?.trim() ||
    profile.full_legal_name?.trim() ||
    "Not provided";

  return (
    <div className="space-y-8">
      {/* Document-style Header Card (SS.zip palette) */}
      <header className="rounded-xl border border-border-strong bg-surface p-6 shadow-[0_2px_8px_rgba(0,31,42,0.05)] flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="mt-0.5 hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-blue-accent bg-light-blue text-brand">
            <HeartPulse className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="info"
                icon={<HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Patient Health Passport
              </Badge>
              <Badge
                variant={profile.onboarding_completed ? "verified" : "caution"}
                icon={
                  profile.onboarding_completed ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  )
                }
              >
                Profile: {formatOnboardingStatus(profile.onboarding_status)}
              </Badge>
            </div>

            <h1 className="text-[24px] sm:text-[30px] font-semibold tracking-tight text-primary">
              Personal Medical Identity &amp; Health Record
            </h1>
            <p className="max-w-3xl text-[14px] leading-relaxed text-secondary">
              A consolidated summary of the identity, baseline physical details,
              recorded conditions, family history, emergency contacts, and medical
              documents stored in your private MedPass account.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/portal/verification"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Verification Center</span>
          </Link>
          <Link
            href="/portal/onboarding?step=1"
            className={buttonStyles({ variant: "primary", size: "md" })}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            <span>
              {profile.onboarding_completed
                ? "Edit Profile"
                : "Complete Onboarding"}
            </span>
          </Link>
          <Link
            href="/portal"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            <span>Back to Overview</span>
          </Link>
        </div>
      </header>

      {/* Deep Medical Teal Passport Summary Banner */}
      <section
        aria-label="Passport status summary"
        className="rounded-xl border border-brand-hover bg-brand px-5 py-4 text-white shadow-[0_2px_10px_rgba(0,79,69,0.18)]"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/15 border border-white/20 text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[14px] font-semibold text-white">
                {displayName} — Health Passport Summary
              </p>
              <p className="text-[12px] text-light-blue">
                {completeness.completedRequiredCount} of{" "}
                {completeness.totalRequiredCount} core identity checks populated
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {profile.blood_group ? (
              <span className="inline-flex items-center rounded-md border border-error-border bg-error-bg px-2.5 py-1 text-[12px] font-semibold text-error-text">
                Blood Type: {formatBloodGroup(profile.blood_group)}
              </span>
            ) : null}
            <span className="inline-flex items-center rounded-md border border-verified-border bg-verified-bg px-2.5 py-1 text-[12px] font-semibold text-verified-text">
              {overview.activeConditions} Active Conditions
            </span>
            <span className="inline-flex items-center rounded-md border border-caution-border bg-caution-bg px-2.5 py-1 text-[12px] font-semibold text-caution-text">
              {overview.totalAllergies} Allergies Logged
            </span>
            <span className="inline-flex items-center rounded-md border border-blue-accent bg-light-blue px-2.5 py-1 text-[12px] font-semibold text-primary">
              {overview.currentMedications} Active Meds
            </span>
            <span className="inline-flex items-center rounded-md border border-blue-accent bg-light-blue px-2.5 py-1 text-[12px] font-semibold text-primary">
              {overview.totalDocuments} Documents
            </span>
          </div>
        </div>
      </section>

      {/* Required Accuracy & Completeness Notice */}
      <Alert variant="info" title="Record accuracy &amp; verification notice">
        Your Health Passport reflects the information currently recorded in your
        MedPass account. It may not represent your complete medical history.
        Patient-reported information is clearly distinguished from
        clinician-verified entries.
      </Alert>

      {/* 1. Patient Identity */}
      <section aria-labelledby="passport-identity-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-accent bg-light-blue text-brand">
                <UserRound className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-identity-heading">
                  1. Patient Identity
                </CardTitle>
                <CardDescription>
                  Baseline personal identity and physical attributes sourced
                  directly from your patient profile.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/portal/onboarding?step=1"
                className={buttonStyles({ variant: "secondary", size: "sm" })}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit Profile</span>
              </Link>
              <Link
                href="/portal/profile"
                className="text-[13px] font-medium text-brand hover:underline underline-offset-2 px-1"
              >
                View full profile
              </Link>
            </div>
          </CardHeader>

          <CardContent>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <IdentityField
                label="Full Legal Name"
                value={profile.full_legal_name}
              />
              <IdentityField
                label="Preferred Name"
                value={profile.preferred_name}
              />
              <IdentityField
                label="Date of Birth"
                value={formatDateValue(profile.date_of_birth)}
              />
              <IdentityField
                label="Age"
                value={ageYears !== null ? `${ageYears} years` : null}
              />
              <IdentityField
                label="Biological Sex"
                value={formatBiologicalSex(profile.biological_sex)}
              />
              <IdentityField
                label="Blood Group"
                value={formatBloodGroup(profile.blood_group)}
              />
              <IdentityField
                label="Height"
                value={
                  profile.height_cm !== null ? `${profile.height_cm} cm` : null
                }
              />
              <IdentityField
                label="Weight"
                value={
                  profile.weight_kg !== null ? `${profile.weight_kg} kg` : null
                }
              />
              <IdentityField
                label="Profile Completion Status"
                value={formatOnboardingStatus(profile.onboarding_status)}
              />
            </dl>

            {profile.height_cm !== null ||
            profile.weight_kg !== null ||
            profile.measurements_recorded_at !== null ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 px-4 py-3">
                <span className="text-[13px] font-medium text-secondary">
                  Measurements Provenance
                  {profile.measurements_recorded_at
                    ? ` (recorded ${formatDateValue(profile.measurements_recorded_at)})`
                    : ""}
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
      </section>

      {/* 2. Health Overview & Profile Completeness */}
      <section aria-labelledby="passport-overview-heading">
        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-overview-heading">
                  2. Health Passport Overview
                </CardTitle>
                <CardDescription>
                  Factual summary of records currently stored in your MedPass
                  account.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Patient Identity
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary">
                  {displayName}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Blood Group
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary">
                  {formatBloodGroup(profile.blood_group) ?? "Not provided"}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Recorded Conditions
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
                  {overview.totalConditions}
                  <span className="ml-2 text-[13px] font-normal text-secondary">
                    ({overview.activeConditions} active
                    {overview.underInvestigationConditions > 0
                      ? `, ${overview.underInvestigationConditions} investigating`
                      : ""}
                    )
                  </span>
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Allergies &amp; Declaration
                </dt>
                <dd className="mt-1 flex flex-wrap items-center gap-2 text-[15px] font-semibold text-primary">
                  <Badge
                    variant={allergyDeclarationBadgeVariant(
                      overview.allergyDeclarationStatus
                    )}
                  >
                    {formatAllergyDeclarationStatus(
                      overview.allergyDeclarationStatus
                    )}
                  </Badge>
                  <span className="text-[13px] font-normal text-secondary tabular-nums">
                    {overview.totalAllergies} recorded
                    {overview.severeOrLifeThreateningAllergies > 0
                      ? ` • ${overview.severeOrLifeThreateningAllergies} severe/life-threatening`
                      : ""}
                  </span>
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Medications
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
                  {overview.totalMedications}
                  <span className="ml-2 text-[13px] font-normal text-secondary">
                    ({overview.currentMedications} current
                    {overview.historicalMedications > 0
                      ? `, ${overview.historicalMedications} past`
                      : ""}
                    )
                  </span>
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Medical Documents
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
                  {overview.totalDocuments}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Emergency Contacts
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
                  {overview.totalEmergencyContacts}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Visit Records
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
                  {activeEncounters.length}
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Measurements &amp; Labs
                </dt>
                <dd className="mt-1 text-[16px] font-semibold text-primary tabular-nums">
                  {measurements.length + laboratoryResults.length}
                  <span className="ml-2 text-[13px] font-normal text-secondary">
                    ({measurements.length} vitals, {laboratoryResults.length} labs)
                  </span>
                </dd>
              </div>

              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4">
                <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Last Record Update
                </dt>
                <dd className="mt-1 text-[14px] font-medium text-primary tabular-nums">
                  {formatDateValue(overview.lastUpdatedAt, true) ??
                    "Not available"}
                </dd>
              </div>
            </dl>

            {/* Required Onboarding Completeness Indicator (not a health score) */}
            <div className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold text-primary">
                    Required Profile Information Completeness
                  </h3>
                  <p className="text-[13px] text-secondary">
                    Tracks required baseline identity, measurements, and
                    emergency contact details only (not a measure of health;
                    optional history and documents are not required).
                  </p>
                </div>

                <Badge
                  variant={
                    completeness.missingItems.length === 0 &&
                    completeness.onboardingCompleted
                      ? "verified"
                      : "caution"
                  }
                >
                  {completeness.completedRequiredCount} of{" "}
                  {completeness.totalRequiredCount} required fields (
                  {completeness.percentage}%)
                </Badge>
              </div>

              <div
                role="progressbar"
                aria-label="Required profile completeness"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completeness.percentage}
                className="h-2 w-full overflow-hidden rounded-full border border-border-subtle bg-subtle"
              >
                <div
                  className="h-full bg-brand"
                  style={{ width: `${completeness.percentage}%` }}
                />
              </div>

              {completeness.missingItems.length > 0 ? (
                <div className="space-y-2 pt-1">
                  <p className="text-[13px] font-medium text-primary">
                    Missing required profile details:
                  </p>
                  <ul className="flex flex-wrap gap-2">
                    {completeness.missingItems.map((item) => (
                      <li key={item.key}>
                        <Link
                          href={item.editHref}
                          className="inline-flex items-center gap-1.5 rounded-md border border-caution-border bg-caution-bg/50 px-2.5 py-1 text-[13px] font-medium text-caution-text hover:underline underline-offset-2"
                        >
                          <span>{item.label}</span>
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : !completeness.onboardingCompleted ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[13px] text-secondary">
                  <span>
                    All required profile fields are present, but onboarding review
                    confirmation has not been finalized yet.
                  </span>
                  <Link
                    href="/portal/onboarding?step=6"
                    className="font-medium text-brand hover:underline underline-offset-2"
                  >
                    Finalize onboarding review
                  </Link>
                </div>
              ) : null}
            </div>

            {/* Medical History Summaries & Cross-Module Completeness */}
            <div className="rounded-lg border border-border-subtle bg-surface p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold text-primary">
                    Medical History Summary &amp; Module Coverage
                  </h3>
                  <p className="text-[13px] text-secondary">
                    {medicalCoverage.completedOrReviewedCount} of{" "}
                    {medicalCoverage.totalDomains} clinical areas contain
                    recorded or patient-reviewed information.
                  </p>
                </div>
                <Badge variant="neutral">
                  {medicalCoverage.completedOrReviewedCount} /{" "}
                  {medicalCoverage.totalDomains} areas documented
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {historySummarySections.map((sec) => (
                  <div
                    key={sec.key}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 p-3"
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
              <p className="text-[12px] text-muted">{medicalCoverage.disclaimer}</p>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 3. Medical Conditions */}
      <section aria-labelledby="passport-conditions-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <ClipboardList className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-conditions-heading">
                  3. Medical Conditions
                </CardTitle>
                <CardDescription>
                  Recorded diagnoses and patient-reported health conditions.
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/medical-history"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Manage Health History</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            {conditions.length > 0 ? (
              <>
                <div className="flex items-start gap-2 rounded-lg border border-border-subtle bg-subtle/45 px-3.5 py-2.5 text-[13px] text-secondary">
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-brand"
                    aria-hidden="true"
                  />
                  <span>
                    Patient-reported conditions reflect your own entries and are
                    distinct from clinician-verified diagnoses.
                  </span>
                </div>

                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {conditions.map((condition) => (
                    <li key={condition.id} className="p-4 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <h3 className="text-[15px] font-semibold text-primary">
                          {condition.condition_name}
                          {condition.medical_code
                            ? ` (${condition.medical_code})`
                            : ""}
                        </h3>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <Badge
                            variant={conditionStatusBadgeVariant(
                              condition.status
                            )}
                          >
                            {formatConditionStatus(condition.status)}
                          </Badge>
                          <Badge variant="info">
                            {formatConditionCategory(condition.category)}
                          </Badge>
                          {condition.severity !== "unknown" ? (
                            <Badge
                              variant={conditionSeverityBadgeVariant(
                                condition.severity
                              )}
                            >
                              {formatConditionSeverity(condition.severity)}
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <ProvenanceBadges
                        source={condition.source}
                        verificationStatus={condition.verification_status}
                        verifiedAt={condition.verified_at}
                        verificationNotes={condition.verification_notes}
                      />

                      {condition.description ? (
                        <p className="text-[14px] text-secondary leading-relaxed">
                          {condition.description}
                        </p>
                      ) : null}

                      <p className="text-[12px] text-muted">
                        Diagnosis date:{" "}
                        {condition.diagnosis_date
                          ? formatDateValue(condition.diagnosis_date)
                          : "Not provided"}{" "}
                        • Last updated{" "}
                        {formatDateValue(condition.updated_at, true)}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" aria-hidden="true" />}
                title="No medical conditions recorded yet"
                description="You have not added any current or past medical conditions to your MedPass history."
                action={
                  <Link
                    href="/portal/medical-history"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Manage Health History
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* 4. Allergies & Adverse Reactions */}
      <section aria-labelledby="passport-allergies-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-allergies-heading">
                  4. Allergies &amp; Reactions
                </CardTitle>
                <CardDescription>
                  Explicit patient allergy declaration and recorded allergic or
                  adverse drug reactions.
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/allergies"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Manage Allergies</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border-subtle bg-subtle/50 p-4">
              <div className="space-y-1">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Patient Allergy Declaration
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={allergyDeclarationBadgeVariant(
                      profile.allergy_declaration_status
                    )}
                  >
                    {formatAllergyDeclarationStatus(
                      profile.allergy_declaration_status
                    )}
                  </Badge>
                  {profile.allergy_declaration_updated_at ? (
                    <span className="text-[12px] text-muted tabular-nums">
                      Updated{" "}
                      {formatDateValue(
                        profile.allergy_declaration_updated_at,
                        true
                      )}
                    </span>
                  ) : null}
                </div>
              </div>
              <p className="text-[12px] text-secondary max-w-md">
                {profile.allergy_declaration_status === "not_recorded"
                  ? "No allergy declaration has been recorded yet. An empty list does not confirm no known allergies."
                  : profile.allergy_declaration_status === "no_known_allergies"
                    ? "Patient explicitly confirmed No Known Allergies."
                    : profile.allergy_declaration_status === "unknown"
                      ? "Patient indicated allergy history is currently unknown or unsure."
                      : "Patient indicated known allergies or adverse reactions."}
              </p>
            </div>

            {allergyDeclarationConflict.hasConflict &&
            allergyDeclarationConflict.message ? (
              <Alert variant="caution" title="Allergy declaration review needed">
                {allergyDeclarationConflict.message}
              </Alert>
            ) : null}

            {allergies.length > 0 ? (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {allergies.map((allergy) => {
                  const isLifeThreatening =
                    allergy.severity === "life_threatening";
                  return (
                    <li
                      key={allergy.id}
                      className={`p-4 space-y-2 ${
                        isLifeThreatening ? "bg-error-bg/35" : ""
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {isLifeThreatening ? (
                            <AlertTriangle
                              className="h-4 w-4 text-error-text shrink-0"
                              aria-label="Life-threatening reaction"
                            />
                          ) : null}
                          <h3 className="text-[15px] font-semibold text-primary">
                            {allergy.allergen_name}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <Badge
                            variant={allergySeverityBadgeVariant(
                              allergy.severity
                            )}
                          >
                            {formatAllergySeverity(allergy.severity)}
                          </Badge>
                          <Badge
                            variant={allergyStatusBadgeVariant(allergy.status)}
                          >
                            {formatAllergyStatus(allergy.status)}
                          </Badge>
                          <Badge variant="info">
                            {formatAllergenCategory(allergy.allergen_category)}
                          </Badge>
                          <Badge variant="neutral">
                            {formatAllergyReactionType(allergy.reaction_type)}
                          </Badge>
                        </div>
                      </div>

                      <ProvenanceBadges
                        source={allergy.source}
                        verificationStatus={allergy.verification_status}
                        verifiedAt={allergy.verified_at}
                        verificationNotes={allergy.verification_notes}
                      />

                      {allergy.known_trigger || allergy.symptoms ? (
                        <p className="text-[13px] text-secondary">
                          {allergy.known_trigger
                            ? `Known trigger: ${allergy.known_trigger}`
                            : null}
                          {allergy.known_trigger && allergy.symptoms
                            ? " • "
                            : null}
                          {allergy.symptoms
                            ? `Symptoms: ${allergy.symptoms}`
                            : null}
                        </p>
                      ) : null}

                      <p className="text-[12px] text-muted tabular-nums">
                        First reaction:{" "}
                        {allergy.first_reaction_date
                          ? formatDateValue(allergy.first_reaction_date)
                          : "Not provided"}{" "}
                        • Last updated{" "}
                        {formatDateValue(allergy.updated_at, true)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState
                icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
                title="No allergy or reaction records stored"
                description="Use your Allergy Registry to declare No Known Allergies explicitly or record any medication, food, or environmental reactions."
                action={
                  <Link
                    href="/portal/allergies"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Open Allergy Registry
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* 5. Medications Summary */}
      <section aria-labelledby="passport-medications-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <Pill className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-medications-heading">
                  5. Medications Summary
                </CardTitle>
                <CardDescription>
                  Current active, prescribed, modified, or on-hold medications
                  separated from completed and discontinued treatments.
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/medications"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Manage Medications</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            {medications.length > 0 ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-border-subtle bg-subtle/45 px-4 py-3">
                    <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                      Current Medications
                    </p>
                    <p className="mt-0.5 text-[20px] font-semibold text-primary tabular-nums">
                      {
                        medications.filter((m) =>
                          isCurrentMedicationStatus(m.status)
                        ).length
                      }
                    </p>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-subtle/45 px-4 py-3">
                    <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                      Completed &amp; Discontinued
                    </p>
                    <p className="mt-0.5 text-[20px] font-semibold text-primary tabular-nums">
                      {
                        medications.filter(
                          (m) => !isCurrentMedicationStatus(m.status)
                        ).length
                      }
                    </p>
                  </div>
                </div>

                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {medications.map((med) => {
                    const regimen = formatMedicationRegimenSummary({
                      strength: med.strength,
                      strengthUnit: med.strength_unit,
                      dosageAmount: med.dosage_amount,
                      dosageUnit: med.dosage_unit,
                      frequency: med.frequency,
                      route: med.route,
                    });
                    return (
                      <li key={med.id} className="p-4 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div>
                            <h3 className="text-[15px] font-semibold text-primary">
                              {med.medication_name}
                              {med.generic_name &&
                              med.generic_name.toLowerCase() !==
                                med.medication_name.toLowerCase()
                                ? ` (${med.generic_name})`
                                : ""}
                            </h3>
                            {regimen ? (
                              <p className="text-[13px] text-secondary mt-0.5">
                                {regimen}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <Badge
                              variant={medicationStatusBadgeVariant(med.status)}
                            >
                              {formatMedicationStatus(med.status)}
                            </Badge>
                            <Badge variant="neutral">
                              {formatMedicationType(med.medication_type)}
                            </Badge>
                            <Badge variant="info">
                              {formatMedicationCategory(
                                med.medication_category
                              )}
                            </Badge>
                          </div>
                        </div>

                        <ProvenanceBadges
                          source={med.source}
                          verificationStatus={med.verification_status}
                          verifiedAt={med.verified_at}
                          verificationNotes={med.verification_notes}
                        />

                        {med.instructions || med.indication ? (
                          <p className="text-[13px] text-secondary">
                            {med.indication ? `Indication: ${med.indication}` : ""}
                            {med.indication && med.instructions ? " • " : ""}
                            {med.instructions ? `Instructions: ${med.instructions}` : ""}
                          </p>
                        ) : null}

                        {med.discontinuation_reason ? (
                          <p className="text-[13px] text-secondary">
                            Discontinuation / stop note:{" "}
                            {med.discontinuation_reason}
                          </p>
                        ) : null}

                        <p className="text-[12px] text-muted tabular-nums">
                          Start date:{" "}
                          {med.start_date
                            ? formatDateValue(med.start_date)
                            : "Not provided"}
                          {med.end_date
                            ? ` • End date: ${formatDateValue(med.end_date)}`
                            : ""}{" "}
                          • Last updated {formatDateValue(med.updated_at, true)}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <EmptyState
                icon={<Pill className="h-5 w-5" aria-hidden="true" />}
                title="No medication records stored"
                description="Use your Medications Registry to record current prescriptions, over-the-counter medicines, supplements, or completed courses."
                action={
                  <Link
                    href="/portal/medications"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Open Medications Registry
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* 6. Family Medical History */}
      <section aria-labelledby="passport-family-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-family-heading">
                  6. Family Medical History
                </CardTitle>
                <CardDescription>
                  Voluntarily recorded family medical conditions, unknown, or
                  undisclosed statuses.
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/onboarding?step=4"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Update Family History</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            {familyHistory.length > 0 ? (
              <>
                <p className="text-[13px] text-secondary">
                  Family medical history is recorded for reference only and does
                  not represent a patient diagnosis or genetic risk assessment.
                </p>

                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {familyHistory.map((entry) => (
                    <li key={entry.id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="text-[15px] font-semibold text-primary">
                            {entry.medical_condition}
                          </h3>
                          <p className="text-[13px] text-secondary">
                            Family relationship: {entry.family_relationship}
                          </p>
                        </div>

                        <Badge variant={familyStatusVariant(entry.status)}>
                          Status: {formatFamilyHistoryStatus(entry.status)}
                        </Badge>
                      </div>

                      <ProvenanceBadges
                        source={entry.source}
                        verificationStatus={entry.verification_status}
                        verifiedAt={entry.verified_at}
                        verificationNotes={entry.verification_notes}
                      />

                      {entry.notes ? (
                        <p className="text-[13px] text-secondary">
                          Notes: {entry.notes}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                title="No family medical history recorded yet"
                description="You may voluntarily record relevant family history, or mark history as unknown or undisclosed."
                action={
                  <Link
                    href="/portal/onboarding?step=4"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Add Family History
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* 5. Emergency Contacts */}
      <section aria-labelledby="passport-contacts-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <PhoneCall className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-contacts-heading">
                  7. Emergency Contacts
                </CardTitle>
                <CardDescription>
                  Designated primary and secondary contacts stored privately in
                  your MedPass account.
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/onboarding?step=3"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Manage Emergency Contacts</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            {emergencyContacts.length > 0 ? (
              <>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {emergencyContacts.map((contact) => (
                    <li
                      key={contact.id}
                      className={`rounded-lg border p-4 space-y-2 ${
                        contact.is_secondary
                          ? "border-border-subtle bg-subtle/40"
                          : "border-info-border bg-info-bg/35"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[15px] font-semibold text-primary">
                          {contact.contact_name}
                        </h3>
                        <Badge
                          variant={contact.is_secondary ? "neutral" : "info"}
                        >
                          {contact.is_secondary
                            ? "Secondary Contact"
                            : "Primary Emergency Contact"}
                        </Badge>
                      </div>
                      <dl className="space-y-1 text-[13px] text-secondary">
                        <div>
                          <dt className="inline text-muted">Relationship: </dt>
                          <dd className="inline font-medium text-primary">
                            {contact.relationship}
                          </dd>
                        </div>
                        <div>
                          <dt className="inline text-muted">Phone: </dt>
                          <dd className="inline font-medium text-primary tabular-nums">
                            {contact.phone_number}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>

                <p className="flex items-center gap-1.5 text-[12px] text-muted">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-brand shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Emergency contacts remain private to your account; public
                    sharing or QR/NFC emergency links are not active.
                  </span>
                </p>
              </>
            ) : (
              <EmptyState
                icon={<PhoneCall className="h-5 w-5" aria-hidden="true" />}
                title="No emergency contacts recorded yet"
                description="Add at least one trusted primary contact so your Health Passport identifies who to contact in urgent situations."
                action={
                  <Link
                    href="/portal/onboarding?step=3"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Add Emergency Contact
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* Medical Encounters */}
      <section aria-labelledby="passport-encounters-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <Stethoscope className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-encounters-heading">
                  Visit Records
                </CardTitle>
                <CardDescription>
                  Recorded hospital stays, clinic consultations, emergency
                  visits, and follow-ups ({activeEncounters.length} active or
                  planned).
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/encounters"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Manage Visit Records</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent>
            {activeEncounters.length > 0 ? (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {activeEncounters.slice(0, 8).map((enc) => (
                  <li key={enc.id} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/portal/encounters?encounterId=${encodeURIComponent(enc.id)}`}
                          className="text-[15px] font-semibold text-primary hover:text-brand hover:underline"
                        >
                          {enc.title}
                        </Link>
                        <Badge variant="info">
                          {formatEncounterType(enc.encounter_type)}
                        </Badge>
                        <Badge variant={encounterStatusBadgeVariant(enc.status)}>
                          {formatEncounterStatus(enc.status)}
                        </Badge>
                      </div>
                      <span className="text-[12px] font-medium text-muted tabular-nums">
                        {formatDateValue(enc.encounter_date)}
                      </span>
                    </div>
                    {enc.facility_name || enc.clinician_name ? (
                      <p className="text-[13px] text-secondary">
                        {[enc.facility_name, enc.clinician_name]
                          .filter(Boolean)
                          .join(" • ")}
                      </p>
                    ) : null}
                    <ProvenanceBadges
                      source={enc.source}
                      verificationStatus={enc.verification_status}
                      verifiedAt={enc.verified_at}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Stethoscope className="h-5 w-5" aria-hidden="true" />}
                title="No medical encounters recorded yet"
                description="Document consultations, hospitalizations, or urgent care visits in Visit Records."
                action={
                  <Link
                    href="/portal/encounters"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Open Visit Records
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* 6. Medical Documents */}
      <section aria-labelledby="passport-documents-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-documents-heading">
                  8. Medical Documents
                </CardTitle>
                <CardDescription>
                  Overview of files stored in your private MedPass document
                  vault.
                </CardDescription>
              </div>
            </div>

            <Link
              href="/portal/documents"
              className={buttonStyles({
                variant: "secondary",
                size: "sm",
                className: "shrink-0 self-start sm:self-auto",
              })}
            >
              <span>Open Document Library</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-5">
            {documentsSummary.totalCount > 0 ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border-subtle bg-subtle/50 p-4">
                  <div>
                    <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                      Total Uploaded Documents
                    </p>
                    <p className="mt-0.5 text-[22px] font-semibold text-primary tabular-nums">
                      {documentsSummary.totalCount}
                    </p>
                  </div>

                  {documentsSummary.categoryCounts.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {documentsSummary.categoryCounts.map((cat) => (
                        <Badge key={cat.category} variant="info">
                          {cat.label} ({cat.count})
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-[14px] font-semibold text-primary">
                    Most Recently Uploaded Documents
                  </h3>
                  <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                    {documentsSummary.recentDocuments.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/portal/documents?documentId=${encodeURIComponent(doc.id)}`}
                              className="text-[14px] font-semibold text-primary hover:text-brand hover:underline break-words"
                            >
                              {doc.title}
                            </Link>
                            <Badge variant="neutral">
                              {formatDocumentCategory(doc.category)}
                            </Badge>
                          </div>
                          <ProvenanceBadges
                            source={doc.source}
                            verificationStatus={doc.verification_status}
                            verifiedAt={doc.verified_at}
                          />
                          <p className="text-[12px] text-secondary break-all">
                            {doc.original_filename} •{" "}
                            {formatFileSize(doc.file_size)}
                            {doc.issuing_organization
                              ? ` • ${doc.issuing_organization}`
                              : ""}
                          </p>
                        </div>

                        <div className="text-[12px] text-muted sm:text-right shrink-0 space-y-0.5">
                          <p>
                            Document date:{" "}
                            {doc.document_date
                              ? formatDateValue(doc.document_date)
                              : "Not provided"}
                          </p>
                          <p>
                            Uploaded {formatDateValue(doc.created_at, true)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <EmptyState
                icon={<FileText className="h-5 w-5" aria-hidden="true" />}
                title="No medical documents uploaded yet"
                description="Upload laboratory reports, prescriptions, imaging summaries, or vaccination records in your private document vault."
                action={
                  <Link
                    href="/portal/documents"
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Open Document Library
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* 8B. Measurements & Laboratory History */}
      <section aria-labelledby="passport-vitals-labs-heading">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                <FlaskConical className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle id="passport-vitals-labs-heading">
                  Health Measurements &amp; Lab Results
                </CardTitle>
                <CardDescription>
                  Recorded vital signs, longitudinal body measurements, and
                  laboratory investigations ({measurements.length} measurements,{" "}
                  {laboratoryResults.length} lab results).
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
              <Link
                href="/portal/measurements"
                className={buttonStyles({ variant: "secondary", size: "sm" })}
              >
                <span>Health Measurements</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/portal/laboratory"
                className={buttonStyles({ variant: "secondary", size: "sm" })}
              >
                <span>Lab Results</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </CardHeader>

          <CardContent className="grid gap-6 lg:grid-cols-2">
            {/* Measurements column */}
            <div className="space-y-3">
              <h3 className="text-[14px] font-semibold text-primary">
                Recent Vital &amp; Body Measurements
              </h3>
              {!measurementsAvailable ? (
                <p className="text-[13px] text-secondary">
                  Measurements table will populate after migration deployment.
                </p>
              ) : measurements.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {measurements.slice(0, 6).map((meas) => (
                    <li key={meas.id} className="p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/portal/measurements?measurementId=${encodeURIComponent(meas.id)}`}
                          className="text-[14px] font-semibold text-primary hover:text-brand hover:underline"
                        >
                          {meas.measurement_label ||
                            formatMeasurementType(meas.measurement_type)}
                          :{" "}
                          <span className="tabular-nums">
                            {formatMeasurementValueDisplay({
                              measurement_type: meas.measurement_type,
                              numeric_value: meas.numeric_value,
                              secondary_value: meas.secondary_value,
                              unit: meas.unit,
                            })}
                          </span>
                        </Link>
                        <span className="text-[12px] text-muted tabular-nums shrink-0">
                          {formatDateValue(meas.measured_at)}
                        </span>
                      </div>
                      <p className="text-[12px] text-secondary">
                        {formatMeasurementCategory(meas.measurement_category)}
                        {meas.reference_range_text
                          ? ` • Ref: ${meas.reference_range_text}`
                          : ""}
                      </p>
                      <ProvenanceBadges
                        source={meas.source}
                        verificationStatus={meas.verification_status}
                        verifiedAt={meas.verified_at}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-border-subtle bg-subtle/40 p-3.5 text-[13px] text-secondary">
                  No longitudinal vital or body measurements recorded yet.
                </p>
              )}
            </div>

            {/* Laboratory Results column */}
            <div className="space-y-3">
              <h3 className="text-[14px] font-semibold text-primary">
                Recent Laboratory Results
              </h3>
              {!laboratoryAvailable ? (
                <p className="text-[13px] text-secondary">
                  Laboratory table will populate after migration deployment.
                </p>
              ) : laboratoryResults.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {laboratoryResults.slice(0, 6).map((lab) => (
                    <li key={lab.id} className="p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/portal/laboratory?labResultId=${encodeURIComponent(lab.id)}`}
                            className="text-[14px] font-semibold text-primary hover:text-brand hover:underline"
                          >
                            {lab.test_name}:{" "}
                            <span className="tabular-nums">
                              {formatLabValueDisplay({
                                result_type: lab.result_type,
                                numeric_value: lab.numeric_value,
                                qualitative_value: lab.qualitative_value,
                                result_text: lab.result_text,
                                unit: lab.unit,
                              })}
                            </span>
                          </Link>
                          <p className="text-[12px] text-secondary">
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
                        verifiedAt={lab.verified_at}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-border-subtle bg-subtle/40 p-3.5 text-[13px] text-secondary">
                  No structured laboratory results recorded yet.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 8C. Follow-Up & Care Reminders Summary */}
      {reminderSummary ? (
        <section aria-labelledby="passport-reminders-heading">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-subtle text-brand">
                  <Bell className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <CardTitle id="passport-reminders-heading">
                    Follow-Up &amp; Medical Reminders
                  </CardTitle>
                  <CardDescription>
                    Upcoming check-ups, medication refills, and scheduled lab
                    follow-ups.
                  </CardDescription>
                </div>
              </div>
              <Link
                href="/portal/reminders"
                className={buttonStyles({
                  variant: "secondary",
                  size: "sm",
                  className: "shrink-0 self-start sm:self-auto",
                })}
              >
                <span>Open Reminders</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {!reminderSummary.available ? (
                <p className="text-[13px] text-secondary">
                  Reminders summary will populate once reminders database
                  migration is applied.
                </p>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-subtle/45 p-3.5 text-[13px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      <strong>{reminderSummary.upcomingCount}</strong> upcoming
                    </span>
                    <span>•</span>
                    <span>
                      <strong>{reminderSummary.overdueCount}</strong> past due
                    </span>
                  </div>
                  {reminderSummary.nextReminder ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info">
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
                      <span className="font-medium text-primary">
                        Next: {reminderSummary.nextReminder.title} (
                        {formatDateValue(
                          reminderSummary.nextReminder.scheduled_date
                        )}
                        )
                      </span>
                    </div>
                  ) : (
                    <span className="text-secondary">
                      No upcoming follow-up reminders scheduled.
                    </span>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      ) : null}

      {/* 9. Medical History Timeline */}
      <HealthPassportTimelineSection
        key={`${timelinePagination.loadedDocumentCount}-${timelinePagination.totalDocumentCount}-${timeline.length}-${overview.lastUpdatedAt}`}
        initialEntries={timeline}
        initialPagination={timelinePagination}
      />

      {/* 10. Record Change & Provenance History */}
      <section aria-labelledby="passport-audit-heading">
        <RecordAuditHistoryCard
          title="10. Record Change & Provenance History"
          description="Chronological audit log of record additions, modifications, source updates, and verification transitions."
          items={data.auditHistory}
        />
      </section>
    </div>
  );
}
