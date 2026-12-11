"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ClipboardList,
  Droplets,
  HeartPulse,
  Lock,
  Phone,
  PhoneCall,
  Pill,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { loadEmergencyCardAction } from "@/app/(portal)/portal/emergency-card/actions";
import {
  Alert,
  Badge,
  Button,
  buttonStyles,
  ProvenanceBadges,
  Spinner,
} from "@/components/ui";
import {
  allergySeverityBadgeVariant,
  conditionSeverityBadgeVariant,
  conditionStatusBadgeVariant,
  formatAllergyReactionType,
  formatAllergySeverity,
  formatAllergyStatus,
  formatBiologicalSex,
  formatBloodGroup,
  formatConditionSeverity,
  formatConditionStatus,
  formatDateValue,
  formatMedicationStatus,
  medicationStatusBadgeVariant,
} from "@/lib/utils/format";
import type { EmergencyCardData } from "@/services/emergency-card.service";

interface EmergencyCardModalProps {
  open: boolean;
  onClose: () => void;
}

export function EmergencyCardModal({
  open,
  onClose,
}: EmergencyCardModalProps) {
  const [data, setData] = useState<EmergencyCardData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUnauthenticated, setIsUnauthenticated] = useState(false);

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    setErrorMessage(null);
    setIsUnauthenticated(false);
    try {
      const response = await loadEmergencyCardAction();
      if (!response.ok) {
        setErrorMessage(response.message);
        setIsUnauthenticated(Boolean(response.unauthenticated));
        return;
      }
      setData(response.data);
    } catch {
      setErrorMessage(
        "Unable to load your Emergency Card right now. Please try again."
      );
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    void loadEmergencyCardAction()
      .then((response) => {
        if (cancelled) return;
        if (!response.ok) {
          setErrorMessage(response.message);
          setIsUnauthenticated(Boolean(response.unauthenticated));
          return;
        }
        setErrorMessage(null);
        setIsUnauthenticated(false);
        setData(response.data);
      })
      .catch(() => {
        if (cancelled) return;
        setErrorMessage(
          "Unable to load your Emergency Card right now. Please try again."
        );
      });

    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  const isLoading = isRefreshing || (!data && !errorMessage);

  if (!open) {
    return null;
  }

  const bloodGroupDisplay = data?.identity.bloodGroup
    ? formatBloodGroup(data.identity.bloodGroup)
    : "Unknown";

  const ageDisplay =
    data?.identity.ageYears !== null && data?.identity.ageYears !== undefined
      ? `${data.identity.ageYears} years`
      : "Unknown";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-3 sm:p-5 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="emergency-card-modal-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border-2 border-error-text bg-surface shadow-2xl"
      >
        {/* Top Emergency Banner Header */}
        <div className="flex items-start justify-between gap-3 border-b border-error-border bg-error-bg px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-error-text text-white shadow-sm"
              aria-hidden="true"
            >
              <HeartPulse className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-error-text">
                MedPass Emergency Medical Card
              </p>
              <h2
                id="emergency-card-modal-title"
                className="truncate text-[20px] sm:text-[22px] font-semibold tracking-tight text-primary"
              >
                {data ? data.identity.displayName : "Loading Emergency Card..."}
              </h2>
              <p className="text-[12px] text-secondary">
                Private authenticated view of essential identity, allergy, condition, medication, and emergency contact details.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={isLoading}
              aria-label="Refresh Emergency Card"
              title="Refresh Emergency Card"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-error-border bg-surface text-secondary hover:bg-light-blue hover:text-brand disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close Emergency Card"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-error-border bg-surface text-primary hover:bg-error-hover hover:text-error-text cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-5 bg-surface">
          {isLoading && !data ? (
            <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
              <Spinner size="lg" label="Loading emergency medical card" />
              <p className="text-[14px] font-medium text-secondary">
                Retrieving your latest MedPass emergency records...
              </p>
            </div>
          ) : errorMessage && !data ? (
            <div className="space-y-4 py-6">
              <Alert variant="error" title="Could not load Emergency Card">
                {errorMessage}
              </Alert>
              <div className="flex flex-wrap items-center gap-2.5">
                {isUnauthenticated ? (
                  <Link
                    href="/login?next=%2Fportal"
                    onClick={onClose}
                    className={buttonStyles({ variant: "primary", size: "sm" })}
                  >
                    Sign In Again
                  </Link>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => void handleRefresh()}
                  >
                    Try Again
                  </Button>
                )}
              </div>
            </div>
          ) : data ? (
            <>
              {errorMessage ? (
                <Alert variant="caution" title="Refresh notice">
                  {errorMessage}
                </Alert>
              ) : null}

              {/* PRIORITY 1 & 2: Patient Identity + Blood Group */}
              <section
                aria-label="Patient Identity and Blood Group"
                className="grid gap-3.5 md:grid-cols-3"
              >
                <div className="md:col-span-2 rounded-xl border border-blue-accent bg-light-blue p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-brand">
                      <UserRound className="h-4 w-4" aria-hidden="true" />
                      1. Patient Identity
                    </span>
                    <Badge
                      variant={
                        data.identity.onboardingCompleted
                          ? "verified"
                          : "caution"
                      }
                    >
                      {data.identity.onboardingCompleted
                        ? "Profile Complete"
                        : "Profile Incomplete"}
                    </Badge>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13px]">
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                        Full Name
                      </dt>
                      <dd className="mt-0.5 font-semibold text-primary">
                        {data.identity.fullLegalName?.trim() ||
                          data.identity.preferredName?.trim() ||
                          "Not provided"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                        Date of Birth
                      </dt>
                      <dd className="mt-0.5 font-medium text-primary tabular-nums">
                        {formatDateValue(data.identity.dateOfBirth) ??
                          "Not provided"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                        Age
                      </dt>
                      <dd className="mt-0.5 font-medium text-primary tabular-nums">
                        {ageDisplay}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                        Biological Sex
                      </dt>
                      <dd className="mt-0.5 font-medium text-primary">
                        {formatBiologicalSex(data.identity.biologicalSex) ??
                          "Not provided"}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Priority 2: Blood Group */}
                <div className="rounded-xl border border-error-border bg-error-bg p-4 flex flex-col justify-between text-center">
                  <span className="inline-flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-error-text">
                    <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                    2. Blood Group
                  </span>
                  <p className="my-2 text-[28px] font-bold tracking-tight text-error-text">
                    {bloodGroupDisplay}
                  </p>
                  <p className="text-[11px] text-secondary">
                    {data.identity.bloodGroup &&
                    data.identity.bloodGroup !== "unknown"
                      ? "Patient-reported baseline"
                      : "Blood group not verified / unknown"}
                  </p>
                </div>
              </section>

              {/* PRIORITY 3: Allergies & Adverse Reactions */}
              <section
                aria-label="Allergies and Adverse Reactions"
                className="rounded-xl border border-error-border bg-error-bg p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-2 text-[14px] font-bold uppercase tracking-wide text-error-text">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    3. Allergies &amp; Adverse Reactions
                  </h3>
                  <Badge
                    variant={
                      data.allergies.length > 0
                        ? "error"
                        : data.allergyDeclarationStatus === "no_known_allergies"
                          ? "verified"
                          : "caution"
                    }
                  >
                    {data.allergies.length > 0
                      ? `${data.allergies.length} Recorded`
                      : data.allergyDeclarationStatus === "no_known_allergies"
                        ? "No Known Allergies (Declared)"
                        : "Unknown / Not Declared"}
                  </Badge>
                </div>

                {data.allergyDeclarationConflict.hasConflict ? (
                  <Alert variant="caution" title="Allergy declaration conflict">
                    {data.allergyDeclarationConflict.message}
                  </Alert>
                ) : null}

                {data.allergies.length > 0 ? (
                  <ul className="space-y-2.5">
                    {data.allergies.map((allergy) => (
                      <li
                        key={allergy.id}
                        className="rounded-lg border border-error-border bg-surface p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-[14px] font-semibold text-primary">
                              {allergy.allergenName}
                            </p>
                            <p className="text-[12px] text-secondary">
                              {formatAllergyReactionType(allergy.reactionType)} •{" "}
                              Status: {formatAllergyStatus(allergy.status)}
                              {allergy.knownTrigger
                                ? ` • Trigger: ${allergy.knownTrigger}`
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
                        </div>

                        {allergy.symptoms ? (
                          <p className="text-[13px] text-primary">
                            <span className="font-medium text-secondary">
                              Reaction / Symptoms:{" "}
                            </span>
                            {allergy.symptoms}
                          </p>
                        ) : null}

                        <ProvenanceBadges
                          source={allergy.source}
                          verificationStatus={allergy.verificationStatus}
                        />
                      </li>
                    ))}
                  </ul>
                ) : data.allergyDeclarationStatus === "no_known_allergies" ? (
                  <div className="rounded-lg border border-verified-border bg-verified-bg px-3.5 py-2.5 text-[13px] text-verified-text">
                    <strong>No Known Allergies</strong> — Explicitly declared by
                    the patient. This is a patient-reported declaration, not
                    clinician verification.
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-lg border border-caution-border bg-caution-bg px-3.5 py-2.5 text-[13px] text-caution-text">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Allergy status is unknown or not recorded.</strong>{" "}
                      Missing allergy information does not mean no allergies
                      exist.
                    </span>
                  </div>
                )}
              </section>

              {/* PRIORITY 4 & 5: Important Medical Conditions + Current Medications */}
              <div className="grid gap-4 md:grid-cols-2">
                {/* Priority 4: Medical Conditions */}
                <section
                  aria-label="Important Medical Conditions"
                  className="rounded-xl border border-border-strong bg-surface p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-primary">
                      <ClipboardList
                        className="h-4 w-4 text-brand"
                        aria-hidden="true"
                      />
                      4. Medical Conditions
                    </h3>
                    <Badge variant="info">{data.conditions.length}</Badge>
                  </div>

                  {data.conditions.length > 0 ? (
                    <ul className="space-y-2.5">
                      {data.conditions.map((cond) => (
                        <li
                          key={cond.id}
                          className="rounded-lg border border-blue-accent bg-light-blue p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-[14px] font-semibold text-primary">
                              {cond.conditionName}
                            </p>
                            <div className="flex flex-wrap gap-1">
                              <Badge
                                variant={conditionStatusBadgeVariant(
                                  cond.status
                                )}
                              >
                                {formatConditionStatus(cond.status)}
                              </Badge>
                              {cond.severity !== "unknown" ? (
                                <Badge
                                  variant={conditionSeverityBadgeVariant(
                                    cond.severity
                                  )}
                                >
                                  {formatConditionSeverity(cond.severity)}
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                          {cond.diagnosisDate ? (
                            <p className="text-[12px] text-secondary tabular-nums">
                              Diagnosed {formatDateValue(cond.diagnosisDate)}
                            </p>
                          ) : null}
                          <ProvenanceBadges
                            source={cond.source}
                            verificationStatus={cond.verificationStatus}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-lg border border-border-subtle bg-subtle px-3.5 py-3 text-[13px] text-secondary">
                      No active or ongoing medical conditions recorded.
                    </p>
                  )}
                </section>

                {/* Priority 5: Current Medications */}
                <section
                  aria-label="Current Medications"
                  className="rounded-xl border border-border-strong bg-surface p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-primary">
                      <Pill
                        className="h-4 w-4 text-brand"
                        aria-hidden="true"
                      />
                      5. Current Medications
                    </h3>
                    <Badge variant="info">{data.medications.length}</Badge>
                  </div>

                  {data.medications.length > 0 ? (
                    <ul className="space-y-2.5">
                      {data.medications.map((med) => (
                        <li
                          key={med.id}
                          className="rounded-lg border border-blue-accent bg-light-blue p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[14px] font-semibold text-primary">
                                {med.medicationName}
                              </p>
                              {med.regimenSummary ? (
                                <p className="text-[12px] font-medium text-secondary">
                                  {med.regimenSummary}
                                </p>
                              ) : null}
                            </div>
                            <Badge
                              variant={medicationStatusBadgeVariant(med.status)}
                            >
                              {formatMedicationStatus(med.status)}
                            </Badge>
                          </div>
                          <ProvenanceBadges
                            source={med.source}
                            verificationStatus={med.verificationStatus}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-lg border border-border-subtle bg-subtle px-3.5 py-3 text-[13px] text-secondary">
                      No current medications recorded.
                    </p>
                  )}
                </section>
              </div>

              {/* PRIORITY 6: Emergency Contacts & Direct Call Actions */}
              <section
                aria-label="Emergency Contacts"
                className="rounded-xl border border-blue-accent bg-light-blue p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-primary">
                    <PhoneCall
                      className="h-4 w-4 text-brand"
                      aria-hidden="true"
                    />
                    6. Emergency Contacts
                  </h3>
                  <Link
                    href="/portal/profile#emergency-contacts"
                    onClick={onClose}
                    className="text-[12px] font-semibold text-brand hover:underline underline-offset-2"
                  >
                    Manage contacts
                  </Link>
                </div>

                {data.emergencyContacts.length > 0 ? (
                  <ul className="space-y-2.5">
                    {data.emergencyContacts.map((contact) => (
                      <li
                        key={contact.id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border-strong bg-surface p-3.5"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-[14px] font-semibold text-primary">
                              {contact.contactName}
                            </p>
                            <Badge
                              variant={
                                contact.isSecondary ? "neutral" : "priority"
                              }
                            >
                              {contact.isSecondary ? "Secondary" : "Primary"}
                            </Badge>
                          </div>
                          <p className="text-[13px] text-secondary tabular-nums">
                            {contact.relationship || "Relationship not specified"}{" "}
                            • {contact.phoneNumber}
                          </p>
                        </div>

                        {contact.telHref ? (
                          <a
                            href={contact.telHref}
                            aria-label={`Call ${contact.contactName} at ${contact.phoneNumber}`}
                            className={buttonStyles({
                              variant: "primary",
                              size: "sm",
                              className: "shrink-0",
                            })}
                          >
                            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Call {contact.phoneNumber}</span>
                          </a>
                        ) : (
                          <span className="text-[12px] text-muted">
                            Number not formatted for dialing
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border-strong bg-surface p-3.5">
                    <p className="text-[13px] text-secondary">
                      No emergency contacts recorded yet.
                    </p>
                    <Link
                      href="/portal/profile#emergency-contacts"
                      onClick={onClose}
                      className={buttonStyles({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      Add Emergency Contact
                    </Link>
                  </div>
                )}
              </section>

              {/* PRIORITY 7: Additional Emergency Instructions */}
              <section
                aria-label="Additional Patient-Provided Emergency Instructions"
                className="rounded-xl border border-border-strong bg-surface p-4 space-y-2.5"
              >
                <h3 className="inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-wide text-primary">
                  <AlertCircle
                    className="h-4 w-4 text-brand"
                    aria-hidden="true"
                  />
                  7. Additional Patient-Provided Instructions
                </h3>

                {data.instructions.length > 0 ? (
                  <ul className="space-y-2">
                    {data.instructions.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-lg border border-border-subtle bg-subtle p-3 space-y-1.5"
                      >
                        <p className="text-[12px] font-semibold text-primary">
                          {item.label}
                        </p>
                        <p className="text-[13px] text-secondary">{item.text}</p>
                        <ProvenanceBadges
                          source={item.source}
                          verificationStatus={item.verificationStatus}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-secondary">
                    No additional patient-provided emergency instructions
                    recorded.
                  </p>
                )}
              </section>

              {/* Data Status & Accuracy Disclaimer */}
              <section
                aria-label="Data status and accuracy"
                className="rounded-xl border border-caution-border bg-caution-bg px-4 py-3 text-[12px] text-caution-text space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Data Status &amp; Accuracy Notice
                  </span>
                  <span className="tabular-nums font-medium">
                    {data.verificationSummary.verifiedCount} clinically verified
                    {" • "}
                    {data.verificationSummary.unverifiedCount} unverified
                  </span>
                </div>
                <p>
                  Records entered by patients are marked{" "}
                  <strong>Patient Reported</strong> and{" "}
                  <strong>Unverified</strong> unless independently verified
                  through a clinical review workflow. Missing fields are shown
                  as Unknown or Not provided and are never inferred.
                </p>
              </section>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-strong/75 bg-subtle px-5 py-3.5 sm:px-6">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-secondary">
            <Lock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            Private Authenticated Session • No Public Sharing Enabled
          </span>

          <div className="flex items-center gap-2.5">
            <Link
              href="/portal/health-passport"
              onClick={onClose}
              className={buttonStyles({ variant: "secondary", size: "sm" })}
            >
              Open Health Passport
            </Link>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onClose}
            >
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

