"use client";

import {
  useActionState,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  HeartPulse,
  Pencil,
  PhoneCall,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import {
  addEmergencyContactAction,
  addFamilyHistoryAction,
  addMedicalConditionAction,
  completeOnboardingAction,
  removeEmergencyContactAction,
  removeFamilyHistoryAction,
  removeMedicalConditionAction,
  saveBasicMedicalAction,
  savePersonalInfoAction,
  setPrimaryContactAction,
  type OnboardingActionState,
} from "@/app/(portal)/portal/onboarding/actions";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  FormField,
  Input,
  ProvenanceBadges,
  Select,
  Textarea,
} from "@/components/ui";
import {
  formatBiologicalSex,
  formatBloodGroup,
  formatConditionStatus,
  formatDateValue,
  formatFamilyHistoryStatus,
} from "@/lib/utils/format";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  basicMedicalSchema,
  BIOLOGICAL_SEX_OPTIONS,
  BLOOD_GROUP_OPTIONS,
  completeOnboardingSchema,
  CONDITION_STATUS_OPTIONS,
  emergencyContactSchema,
  FAMILY_HISTORY_STATUS_OPTIONS,
  familyHistorySchema,
  medicalConditionSchema,
  personalInfoSchema,
} from "@/lib/validations/onboarding";
import type { OnboardingBundle } from "@/services/onboarding.service";
import { cn } from "@/lib/utils/cn";
import type { FamilyHistoryStatus } from "@/types/database";

const initialActionState: OnboardingActionState = { status: "idle" };

const STEPS = [
  { number: 1, title: "Personal Info", icon: UserRound },
  { number: 2, title: "Basic Medical", icon: HeartPulse },
  { number: 3, title: "Emergency Contacts", icon: PhoneCall },
  { number: 4, title: "Family History", icon: Users },
  { number: 5, title: "Conditions", icon: ClipboardCheck },
  { number: 6, title: "Review & Confirm", icon: ShieldCheck },
] as const;

interface OnboardingWizardProps {
  bundle: OnboardingBundle;
  initialStep: number;
}

export function OnboardingWizard({
  bundle,
  initialStep,
}: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<number>(initialStep);
  const [stepBanner, setStepBanner] = useState<string | null>(null);
  const [mutationMessage, setMutationMessage] = useState<{
    type: "verified" | "error";
    text: string;
  } | null>(null);
  const [isMutating, startTransition] = useTransition();

  const { profile, emergencyContacts, familyHistory, medicalConditions } =
    bundle;

  const todayIso = new Date().toISOString().slice(0, 10);

  function goToStep(nextStep: number, banner?: string) {
    const clamped = Math.max(1, Math.min(6, nextStep));
    setStep(clamped);
    setStepBanner(banner ?? null);
    setMutationMessage(null);
    router.replace(`/portal/onboarding?step=${clamped}`, { scroll: true });
  }

  // Step 1 state
  const [personalState, setPersonalState] =
    useState<OnboardingActionState>(initialActionState);
  const [fullLegalName, setFullLegalName] = useState(
    profile.full_legal_name ?? ""
  );
  const [preferredName, setPreferredName] = useState(
    profile.preferred_name ?? ""
  );
  const [dateOfBirth, setDateOfBirth] = useState(profile.date_of_birth ?? "");
  const [biologicalSex, setBiologicalSex] = useState(
    profile.biological_sex ?? ""
  );
  const [personalErrors, setPersonalErrors] = useState<Record<string, string>>(
    {}
  );

  // Step 2 state
  const [medicalState, setMedicalState] =
    useState<OnboardingActionState>(initialActionState);
  const [bloodGroup, setBloodGroup] = useState(profile.blood_group ?? "");
  const [heightCm, setHeightCm] = useState(
    profile.height_cm !== null ? String(profile.height_cm) : ""
  );
  const [weightKg, setWeightKg] = useState(
    profile.weight_kg !== null ? String(profile.weight_kg) : ""
  );
  const [medicalErrors, setMedicalErrors] = useState<Record<string, string>>(
    {}
  );

  // Step 3 state
  const [contactState, setContactState] =
    useState<OnboardingActionState>(initialActionState);
  const [contactName, setContactName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [isPrimaryContact, setIsPrimaryContact] = useState(
    emergencyContacts.length === 0
  );
  const [contactErrors, setContactErrors] = useState<Record<string, string>>(
    {}
  );
  const [step3ContinueError, setStep3ContinueError] = useState<string | null>(
    null
  );

  // Step 4 state
  const [familyState, setFamilyState] =
    useState<OnboardingActionState>(initialActionState);
  const [familyRelationship, setFamilyRelationship] = useState("");
  const [familyStatus, setFamilyStatus] =
    useState<FamilyHistoryStatus>("reported");
  const [familyCondition, setFamilyCondition] = useState("");
  const [familyNotes, setFamilyNotes] = useState("");
  const [familyErrors, setFamilyErrors] = useState<Record<string, string>>(
    {}
  );

  // Step 5 state
  const [conditionState, setConditionState] =
    useState<OnboardingActionState>(initialActionState);
  const [conditionName, setConditionName] = useState("");
  const [conditionStatus, setConditionStatus] = useState("active");
  const [diagnosisDate, setDiagnosisDate] = useState("");
  const [conditionDescription, setConditionDescription] = useState("");
  const [conditionErrors, setConditionErrors] = useState<
    Record<string, string>
  >({});

  // Step 6 state
  const [completeState, completeFormAction, isCompleting] = useActionState(
    completeOnboardingAction,
    initialActionState
  );
  const [confirmAccuracy, setConfirmAccuracy] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  function handlePersonalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = personalInfoSchema.safeParse({
      fullLegalName,
      preferredName,
      dateOfBirth,
      biologicalSex,
    });
    if (!parsed.success) {
      setPersonalErrors(extractFieldErrors(parsed.error));
      return;
    }
    setPersonalErrors({});
    setPersonalState(initialActionState);

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const res = await savePersonalInfoAction(formData);
      setPersonalState(res);
      if (res.status === "success") {
        router.refresh();
        goToStep(2, res.message);
      }
    });
  }

  function handleMedicalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = basicMedicalSchema.safeParse({
      bloodGroup,
      heightCm,
      weightKg,
    });
    if (!parsed.success) {
      setMedicalErrors(extractFieldErrors(parsed.error));
      return;
    }
    setMedicalErrors({});
    setMedicalState(initialActionState);

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const res = await saveBasicMedicalAction(formData);
      setMedicalState(res);
      if (res.status === "success") {
        router.refresh();
        goToStep(3, res.message);
      }
    });
  }

  function handleAddContactSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = emergencyContactSchema.safeParse({
      contactName,
      relationship,
      phoneNumber,
      isPrimary: isPrimaryContact,
    });
    if (!parsed.success) {
      setContactErrors(extractFieldErrors(parsed.error));
      return;
    }
    setContactErrors({});
    setContactState(initialActionState);

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const res = await addEmergencyContactAction(formData);
      setContactState(res);
      if (res.status === "success") {
        setContactName("");
        setRelationship("");
        setPhoneNumber("");
        setIsPrimaryContact(false);
        setStep3ContinueError(null);
        setMutationMessage({
          type: "verified",
          text: res.message ?? "Emergency contact added.",
        });
        router.refresh();
      }
    });
  }

  function handleAddFamilySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = familyHistorySchema.safeParse({
      familyRelationship,
      status: familyStatus,
      medicalCondition: familyCondition,
      notes: familyNotes,
    });
    if (!parsed.success) {
      setFamilyErrors(extractFieldErrors(parsed.error));
      return;
    }
    setFamilyErrors({});
    setFamilyState(initialActionState);

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const res = await addFamilyHistoryAction(formData);
      setFamilyState(res);
      if (res.status === "success") {
        setFamilyRelationship("");
        setFamilyCondition("");
        setFamilyNotes("");
        setFamilyStatus("reported");
        setMutationMessage({
          type: "verified",
          text: res.message ?? "Family history entry added.",
        });
        router.refresh();
      }
    });
  }

  function handleAddConditionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = medicalConditionSchema.safeParse({
      conditionName,
      status: conditionStatus,
      diagnosisDate,
      description: conditionDescription,
    });
    if (!parsed.success) {
      setConditionErrors(extractFieldErrors(parsed.error));
      return;
    }
    setConditionErrors({});
    setConditionState(initialActionState);

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const res = await addMedicalConditionAction(formData);
      setConditionState(res);
      if (res.status === "success") {
        setConditionName("");
        setDiagnosisDate("");
        setConditionDescription("");
        setConditionStatus("active");
        setMutationMessage({
          type: "verified",
          text: res.message ?? "Medical condition added.",
        });
        router.refresh();
      }
    });
  }

  function handleCompleteSubmit(event: FormEvent<HTMLFormElement>) {
    const parsed = completeOnboardingSchema.safeParse({ confirmAccuracy });
    if (!parsed.success) {
      event.preventDefault();
      setCompleteError(
        parsed.error.issues[0]?.message ??
          "Please confirm the statement before finishing."
      );
      return;
    }
    setCompleteError(null);
  }

  const isStep1Done = Boolean(
    profile.full_legal_name && profile.date_of_birth && profile.biological_sex
  );
  const isStep2Done = Boolean(
    profile.blood_group &&
      profile.height_cm !== null &&
      profile.weight_kg !== null
  );
  const isStep3Done = emergencyContacts.length > 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Header & Progress */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-brand">
              Step {step} of 6
            </p>
            <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-tight text-primary">
              Set up your MedPass profile
            </h1>
          </div>
          <Badge variant={profile.onboarding_completed ? "verified" : "info"}>
            {profile.onboarding_completed
              ? "Profile Completed"
              : "Auto-saved per step"}
          </Badge>
        </div>

        {/* Stepper Bar */}
        <nav
          aria-label="Onboarding steps"
          className="grid grid-cols-3 sm:grid-cols-6 gap-2"
        >
          {STEPS.map((item) => {
            const isCurrent = step === item.number;
            const isDone =
              (item.number === 1 && isStep1Done) ||
              (item.number === 2 && isStep2Done) ||
              (item.number === 3 && isStep3Done) ||
              (item.number === 4 && familyHistory.length > 0) ||
              (item.number === 5 && medicalConditions.length > 0) ||
              (item.number === 6 && profile.onboarding_completed);

            return (
              <button
                key={item.number}
                type="button"
                onClick={() => goToStep(item.number)}
                className={cn(
                  "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors duration-150 cursor-pointer",
                  isCurrent
                    ? "border-brand bg-brand text-white"
                    : isDone
                      ? "border-verified-border bg-verified-bg text-verified-text hover:opacity-95"
                      : "border-border-subtle bg-surface text-secondary hover:bg-light-blue hover:text-primary"
                )}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                  {isDone && !isCurrent ? (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  ) : null}
                  <span>Step {item.number}</span>
                </span>
                <span className="mt-0.5 truncate w-full text-[12px] font-medium">
                  {item.title}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {stepBanner ? <Alert variant="verified">{stepBanner}</Alert> : null}

      {mutationMessage ? (
        <Alert variant={mutationMessage.type}>{mutationMessage.text}</Alert>
      ) : null}

      {/* STEP 1 — Personal Information */}
      {step === 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 1 — Personal Information</CardTitle>
            <CardDescription>
              Enter your identity details exactly as you want them recorded on
              your medical profile.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handlePersonalSubmit}
              noValidate
              className="space-y-5"
            >
              {personalState.status === "error" && personalState.message ? (
                <Alert variant="error" title="Could not save personal details">
                  {personalState.message}
                </Alert>
              ) : null}

              <FormField
                id="fullLegalName"
                label="Full legal name"
                helperText="Required. Use your official name as shown on medical documents."
                error={
                  personalErrors.fullLegalName ??
                  personalState.fieldErrors?.fullLegalName
                }
              >
                <Input
                  id="fullLegalName"
                  name="fullLegalName"
                  value={fullLegalName}
                  placeholder="e.g., Maya Aarav Patel"
                  hasError={Boolean(
                    personalErrors.fullLegalName ??
                      personalState.fieldErrors?.fullLegalName
                  )}
                  onChange={(e) => {
                    setFullLegalName(e.target.value);
                    setPersonalErrors((p) => ({ ...p, fullLegalName: "" }));
                  }}
                  required
                />
              </FormField>

              <FormField
                id="preferredName"
                label="Preferred name"
                optional
                helperText="Name you prefer clinicians or caregivers to use."
                error={
                  personalErrors.preferredName ??
                  personalState.fieldErrors?.preferredName
                }
              >
                <Input
                  id="preferredName"
                  name="preferredName"
                  value={preferredName}
                  placeholder="e.g., Maya"
                  hasError={Boolean(
                    personalErrors.preferredName ??
                      personalState.fieldErrors?.preferredName
                  )}
                  onChange={(e) => {
                    setPreferredName(e.target.value);
                    setPersonalErrors((p) => ({ ...p, preferredName: "" }));
                  }}
                />
              </FormField>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  id="dateOfBirth"
                  label="Date of birth"
                  helperText="Required."
                  error={
                    personalErrors.dateOfBirth ??
                    personalState.fieldErrors?.dateOfBirth
                  }
                >
                  <Input
                    id="dateOfBirth"
                    name="dateOfBirth"
                    type="date"
                    min="1900-01-01"
                    max={todayIso}
                    value={dateOfBirth}
                    hasError={Boolean(
                      personalErrors.dateOfBirth ??
                        personalState.fieldErrors?.dateOfBirth
                    )}
                    onChange={(e) => {
                      setDateOfBirth(e.target.value);
                      setPersonalErrors((p) => ({ ...p, dateOfBirth: "" }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="biologicalSex"
                  label="Biological sex"
                  helperText="Required. Used for clinical baseline context."
                  error={
                    personalErrors.biologicalSex ??
                    personalState.fieldErrors?.biologicalSex
                  }
                >
                  <Select
                    id="biologicalSex"
                    name="biologicalSex"
                    value={biologicalSex}
                    hasError={Boolean(
                      personalErrors.biologicalSex ??
                        personalState.fieldErrors?.biologicalSex
                    )}
                    onChange={(e) => {
                      setBiologicalSex(e.target.value);
                      setPersonalErrors((p) => ({ ...p, biologicalSex: "" }));
                    }}
                    required
                  >
                    <option value="">Select an option</option>
                    {BIOLOGICAL_SEX_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-border-subtle pt-5">
                <Button
                  type="submit"
                  variant="primary"
                  loading={isMutating}
                  loadingText="Saving..."
                >
                  <span>Save &amp; Continue</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* STEP 2 — Basic Medical Information */}
      {step === 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 2 — Basic Medical Information</CardTitle>
            <CardDescription>
              Record your blood group and baseline measurements. If you do not
              know your blood type, select Unknown / Not tested.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleMedicalSubmit}
              noValidate
              className="space-y-5"
            >
              {medicalState.status === "error" && medicalState.message ? (
                <Alert variant="error" title="Could not save measurements">
                  {medicalState.message}
                </Alert>
              ) : null}

              <FormField
                id="bloodGroup"
                label="Blood group"
                helperText="Required. Select Unknown / Not tested if you are unsure."
                error={
                  medicalErrors.bloodGroup ??
                  medicalState.fieldErrors?.bloodGroup
                }
              >
                <Select
                  id="bloodGroup"
                  name="bloodGroup"
                  value={bloodGroup}
                  hasError={Boolean(
                    medicalErrors.bloodGroup ??
                      medicalState.fieldErrors?.bloodGroup
                  )}
                  onChange={(e) => {
                    setBloodGroup(e.target.value);
                    setMedicalErrors((p) => ({ ...p, bloodGroup: "" }));
                  }}
                  required
                >
                  <option value="">Select blood group</option>
                  {BLOOD_GROUP_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  id="heightCm"
                  label="Height (cm)"
                  helperText="Required. Enter centimeters between 30 and 280 cm."
                  error={
                    medicalErrors.heightCm ??
                    medicalState.fieldErrors?.heightCm
                  }
                >
                  <Input
                    id="heightCm"
                    name="heightCm"
                    type="number"
                    step="0.1"
                    min="30"
                    max="280"
                    value={heightCm}
                    placeholder="e.g., 168"
                    hasError={Boolean(
                      medicalErrors.heightCm ??
                        medicalState.fieldErrors?.heightCm
                    )}
                    onChange={(e) => {
                      setHeightCm(e.target.value);
                      setMedicalErrors((p) => ({ ...p, heightCm: "" }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="weightKg"
                  label="Weight (kg)"
                  helperText="Required. Enter kilograms between 1 and 500 kg."
                  error={
                    medicalErrors.weightKg ??
                    medicalState.fieldErrors?.weightKg
                  }
                >
                  <Input
                    id="weightKg"
                    name="weightKg"
                    type="number"
                    step="0.1"
                    min="1"
                    max="500"
                    value={weightKg}
                    placeholder="e.g., 64.5"
                    hasError={Boolean(
                      medicalErrors.weightKg ??
                        medicalState.fieldErrors?.weightKg
                    )}
                    onChange={(e) => {
                      setWeightKg(e.target.value);
                      setMedicalErrors((p) => ({ ...p, weightKg: "" }));
                    }}
                    required
                  />
                </FormField>
              </div>

              <Alert variant="info">
                These measurements are stored solely as your baseline record.
                MedPass does not generate health scores or medical conclusions
                from them.
              </Alert>

              <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-5">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => goToStep(1)}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back</span>
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={isMutating}
                  loadingText="Saving..."
                >
                  <span>Save &amp; Continue</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* STEP 3 — Emergency Contacts */}
      {step === 3 ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 3 — Emergency Contacts</CardTitle>
            <CardDescription>
              Add at least one trusted person to contact in a medical emergency.
              These contacts are provided by you and remain strictly private to
              your account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {emergencyContacts.length > 0 ? (
              <div className="space-y-3">
                <h3 className="text-[14px] font-semibold text-primary">
                  Saved emergency contacts ({emergencyContacts.length})
                </h3>
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-subtle/40">
                  {emergencyContacts.map((contact) => (
                    <li
                      key={contact.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[15px] font-medium text-primary">
                            {contact.contact_name}
                          </span>
                          <Badge
                            variant={
                              contact.is_secondary ? "neutral" : "verified"
                            }
                          >
                            {contact.is_secondary ? "Secondary" : "Primary"}
                          </Badge>
                        </div>
                        <p className="text-[13px] text-secondary tabular-nums">
                          {contact.relationship} • {contact.phone_number}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {contact.is_secondary ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isMutating}
                            onClick={() => {
                              startTransition(async () => {
                                const res = await setPrimaryContactAction(
                                  contact.id
                                );
                                setMutationMessage({
                                  type:
                                    res.status === "error"
                                      ? "error"
                                      : "verified",
                                  text: res.message ?? "",
                                });
                                router.refresh();
                              });
                            }}
                          >
                            <Star className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Make Primary</span>
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isMutating}
                          onClick={() => {
                            startTransition(async () => {
                              const res = await removeEmergencyContactAction(
                                contact.id
                              );
                              setMutationMessage({
                                type:
                                  res.status === "error"
                                    ? "error"
                                    : "verified",
                                text: res.message ?? "",
                              });
                              router.refresh();
                            });
                          }}
                        >
                          <Trash2
                            className="h-3.5 w-3.5 text-error-text"
                            aria-hidden="true"
                          />
                          <span className="text-error-text">Remove</span>
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <EmptyState
                icon={<PhoneCall className="h-5 w-5" aria-hidden="true" />}
                title="No emergency contacts added yet"
                description="Add at least one emergency contact below before continuing."
              />
            )}

            <form
              onSubmit={handleAddContactSubmit}
              noValidate
              className="space-y-4 rounded-xl border border-border-subtle bg-subtle/30 p-5"
            >
              <h3 className="text-[15px] font-semibold text-primary">
                Add an emergency contact
              </h3>

              {contactState.status === "error" && contactState.message ? (
                <Alert variant="error">{contactState.message}</Alert>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="contactName"
                  label="Contact person's full name"
                  error={
                    contactErrors.contactName ??
                    contactState.fieldErrors?.contactName
                  }
                >
                  <Input
                    id="contactName"
                    name="contactName"
                    value={contactName}
                    placeholder="e.g., Aarav Patel"
                    hasError={Boolean(
                      contactErrors.contactName ??
                        contactState.fieldErrors?.contactName
                    )}
                    onChange={(e) => {
                      setContactName(e.target.value);
                      setContactErrors((p) => ({ ...p, contactName: "" }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="relationship"
                  label="Relationship"
                  error={
                    contactErrors.relationship ??
                    contactState.fieldErrors?.relationship
                  }
                >
                  <Input
                    id="relationship"
                    name="relationship"
                    value={relationship}
                    placeholder="e.g., Spouse, Parent, Sibling"
                    hasError={Boolean(
                      contactErrors.relationship ??
                        contactState.fieldErrors?.relationship
                    )}
                    onChange={(e) => {
                      setRelationship(e.target.value);
                      setContactErrors((p) => ({ ...p, relationship: "" }));
                    }}
                    required
                  />
                </FormField>
              </div>

              <FormField
                id="phoneNumber"
                label="Phone number"
                helperText="Include country or area code if applicable."
                error={
                  contactErrors.phoneNumber ??
                  contactState.fieldErrors?.phoneNumber
                }
              >
                <Input
                  id="phoneNumber"
                  name="phoneNumber"
                  type="tel"
                  value={phoneNumber}
                  placeholder="e.g., +1 555 014 8820"
                  hasError={Boolean(
                    contactErrors.phoneNumber ??
                      contactState.fieldErrors?.phoneNumber
                  )}
                  onChange={(e) => {
                    setPhoneNumber(e.target.value);
                    setContactErrors((p) => ({ ...p, phoneNumber: "" }));
                  }}
                  required
                />
              </FormField>

              <Checkbox
                id="isPrimary"
                name="isPrimary"
                checked={isPrimaryContact}
                onChange={(e) => setIsPrimaryContact(e.target.checked)}
                label="Set as my primary emergency contact"
              />

              <Button
                type="submit"
                variant="secondary"
                loading={isMutating}
                loadingText="Adding contact..."
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Contact</span>
              </Button>
            </form>

            {step3ContinueError ? (
              <Alert variant="caution">{step3ContinueError}</Alert>
            ) : null}

            <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => goToStep(2)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  if (emergencyContacts.length === 0) {
                    setStep3ContinueError(
                      "Please add at least one emergency contact before continuing."
                    );
                    return;
                  }
                  setStep3ContinueError(null);
                  goToStep(4);
                }}
              >
                <span>Continue</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* STEP 4 — Family Medical History */}
      {step === 4 ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 4 — Family Medical History (Optional)</CardTitle>
            <CardDescription>
              Voluntarily record hereditary or family conditions. You may select
              Unknown or Undisclosed, or continue without adding entries. Family
              history does not represent a personal diagnosis.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {familyHistory.length > 0 ? (
              <div className="space-y-3">
                <h3 className="text-[14px] font-semibold text-primary">
                  Saved family history entries ({familyHistory.length})
                </h3>
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-subtle/40">
                  {familyHistory.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-medium text-primary">
                            {entry.family_relationship}:{" "}
                            {entry.medical_condition}
                          </span>
                          <Badge variant="info">
                            {formatFamilyHistoryStatus(entry.status)}
                          </Badge>
                        </div>
                        <ProvenanceBadges
                          source={entry.source}
                          verificationStatus={entry.verification_status}
                          verifiedAt={entry.verified_at}
                        />
                        {entry.notes ? (
                          <p className="text-[13px] text-secondary">
                            {entry.notes}
                          </p>
                        ) : null}
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => {
                          startTransition(async () => {
                            const res = await removeFamilyHistoryAction(
                              entry.id
                            );
                            setMutationMessage({
                              type:
                                res.status === "error" ? "error" : "verified",
                              text: res.message ?? "",
                            });
                            router.refresh();
                          });
                        }}
                      >
                        <Trash2
                          className="h-3.5 w-3.5 text-error-text"
                          aria-hidden="true"
                        />
                        <span className="text-error-text">Remove</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <form
              onSubmit={handleAddFamilySubmit}
              noValidate
              className="space-y-4 rounded-xl border border-border-subtle bg-subtle/30 p-5"
            >
              <h3 className="text-[15px] font-semibold text-primary">
                Add family history entry
              </h3>

              {familyState.status === "error" && familyState.message ? (
                <Alert variant="error">{familyState.message}</Alert>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="familyRelationship"
                  label="Family relationship"
                  error={
                    familyErrors.familyRelationship ??
                    familyState.fieldErrors?.familyRelationship
                  }
                >
                  <Input
                    id="familyRelationship"
                    name="familyRelationship"
                    value={familyRelationship}
                    placeholder="e.g., Mother, Father, Family"
                    hasError={Boolean(
                      familyErrors.familyRelationship ??
                        familyState.fieldErrors?.familyRelationship
                    )}
                    onChange={(e) => {
                      setFamilyRelationship(e.target.value);
                      setFamilyErrors((p) => ({
                        ...p,
                        familyRelationship: "",
                      }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="status"
                  label="Reporting status"
                  error={familyErrors.status ?? familyState.fieldErrors?.status}
                >
                  <Select
                    id="status"
                    name="status"
                    value={familyStatus}
                    onChange={(e) =>
                      setFamilyStatus(e.target.value as FamilyHistoryStatus)
                    }
                  >
                    {FAMILY_HISTORY_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <FormField
                id="medicalCondition"
                label="Medical condition"
                optional={familyStatus !== "reported"}
                helperText={
                  familyStatus === "reported"
                    ? "Specify the condition reported in your family."
                    : "Optional when status is Unknown or Undisclosed."
                }
                error={
                  familyErrors.medicalCondition ??
                  familyState.fieldErrors?.medicalCondition
                }
              >
                <Input
                  id="medicalCondition"
                  name="medicalCondition"
                  value={familyCondition}
                  placeholder={
                    familyStatus === "reported"
                      ? "e.g., Type 2 Diabetes, Hypertension"
                      : "Optional note or leave blank"
                  }
                  hasError={Boolean(
                    familyErrors.medicalCondition ??
                      familyState.fieldErrors?.medicalCondition
                  )}
                  onChange={(e) => {
                    setFamilyCondition(e.target.value);
                    setFamilyErrors((p) => ({ ...p, medicalCondition: "" }));
                  }}
                />
              </FormField>

              <FormField
                id="notes"
                label="Additional notes"
                optional
                error={familyErrors.notes ?? familyState.fieldErrors?.notes}
              >
                <Textarea
                  id="notes"
                  name="notes"
                  value={familyNotes}
                  placeholder="Optional context (e.g., approximate age of onset)"
                  onChange={(e) => setFamilyNotes(e.target.value)}
                />
              </FormField>

              <Button
                type="submit"
                variant="secondary"
                loading={isMutating}
                loadingText="Adding entry..."
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Family History Entry</span>
              </Button>
            </form>

            <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => goToStep(3)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => goToStep(5)}
              >
                <span>
                  {familyHistory.length > 0 ? "Continue" : "Skip & Continue"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* STEP 5 — Existing Medical Conditions */}
      {step === 5 ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 5 — Existing Medical Conditions (Optional)</CardTitle>
            <CardDescription>
              Report any current or past medical conditions. If you have none to
              report, you can proceed directly to the review step.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <Alert variant="info">
              Entries you add here are stored with{" "}
              <strong>Source: Patient Reported</strong> and{" "}
              <strong>Verification: Unverified</strong>. Entering a condition
              does not constitute clinical verification by a doctor.
            </Alert>

            {medicalConditions.length > 0 ? (
              <div className="space-y-3">
                <h3 className="text-[14px] font-semibold text-primary">
                  Reported conditions ({medicalConditions.length})
                </h3>
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-subtle/40">
                  {medicalConditions.map((cond) => (
                    <li
                      key={cond.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-medium text-primary">
                            {cond.condition_name}
                          </span>
                          <ProvenanceBadges
                            source={cond.source}
                            verificationStatus={cond.verification_status}
                            verifiedAt={cond.verified_at}
                          />
                        </div>
                        <p className="text-[13px] text-secondary tabular-nums">
                          Status: {formatConditionStatus(cond.status)}
                          {cond.diagnosis_date
                            ? ` • Diagnosed ${formatDateValue(cond.diagnosis_date)}`
                            : ""}
                        </p>
                        {cond.description ? (
                          <p className="text-[13px] text-muted">
                            {cond.description}
                          </p>
                        ) : null}
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => {
                          startTransition(async () => {
                            const res = await removeMedicalConditionAction(
                              cond.id
                            );
                            setMutationMessage({
                              type:
                                res.status === "error" ? "error" : "verified",
                              text: res.message ?? "",
                            });
                            router.refresh();
                          });
                        }}
                      >
                        <Trash2
                          className="h-3.5 w-3.5 text-error-text"
                          aria-hidden="true"
                        />
                        <span className="text-error-text">Remove</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <form
              onSubmit={handleAddConditionSubmit}
              noValidate
              className="space-y-4 rounded-xl border border-border-subtle bg-subtle/30 p-5"
            >
              <h3 className="text-[15px] font-semibold text-primary">
                Add a medical condition
              </h3>

              {conditionState.status === "error" && conditionState.message ? (
                <Alert variant="error">{conditionState.message}</Alert>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="conditionName"
                  label="Condition name"
                  error={
                    conditionErrors.conditionName ??
                    conditionState.fieldErrors?.conditionName
                  }
                >
                  <Input
                    id="conditionName"
                    name="conditionName"
                    value={conditionName}
                    placeholder="e.g., Asthma, Hypothyroidism"
                    hasError={Boolean(
                      conditionErrors.conditionName ??
                        conditionState.fieldErrors?.conditionName
                    )}
                    onChange={(e) => {
                      setConditionName(e.target.value);
                      setConditionErrors((p) => ({ ...p, conditionName: "" }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="conditionStatus"
                  label="Current status"
                  error={
                    conditionErrors.status ?? conditionState.fieldErrors?.status
                  }
                >
                  <Select
                    id="conditionStatus"
                    name="status"
                    value={conditionStatus}
                    onChange={(e) => setConditionStatus(e.target.value)}
                  >
                    {CONDITION_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <FormField
                id="diagnosisDate"
                label="Diagnosis date"
                optional
                helperText="Approximate or exact date if known."
                error={
                  conditionErrors.diagnosisDate ??
                  conditionState.fieldErrors?.diagnosisDate
                }
              >
                <Input
                  id="diagnosisDate"
                  name="diagnosisDate"
                  type="date"
                  min="1900-01-01"
                  max={todayIso}
                  value={diagnosisDate}
                  hasError={Boolean(
                    conditionErrors.diagnosisDate ??
                      conditionState.fieldErrors?.diagnosisDate
                  )}
                  onChange={(e) => {
                    setDiagnosisDate(e.target.value);
                    setConditionErrors((p) => ({ ...p, diagnosisDate: "" }));
                  }}
                />
              </FormField>

              <FormField
                id="description"
                label="Description"
                optional
                error={
                  conditionErrors.description ??
                  conditionState.fieldErrors?.description
                }
              >
                <Textarea
                  id="description"
                  name="description"
                  value={conditionDescription}
                  placeholder="Optional details about symptoms, triggers, or history"
                  onChange={(e) => setConditionDescription(e.target.value)}
                />
              </FormField>

              <Button
                type="submit"
                variant="secondary"
                loading={isMutating}
                loadingText="Adding condition..."
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Condition</span>
              </Button>
            </form>

            <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => goToStep(4)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => goToStep(6)}
              >
                <span>Continue to Review</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* STEP 6 — Review & Confirmation */}
      {step === 6 ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Step 6 — Review and Confirmation</CardTitle>
              <CardDescription>
                Review your saved details below. You can edit any section before
                completing onboarding.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Review 1: Personal Info */}
              <div className="rounded-xl border border-border-subtle p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-primary">
                    1. Personal Information
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => goToStep(1)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                </div>
                <dl className="grid gap-3 sm:grid-cols-2 text-[14px]">
                  <div>
                    <dt className="text-[12px] text-muted">Full legal name</dt>
                    <dd className="font-medium text-primary">
                      {profile.full_legal_name ?? "Missing (required)"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Preferred name</dt>
                    <dd className="text-primary">
                      {profile.preferred_name ?? "Not specified"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Date of birth</dt>
                    <dd className="text-primary tabular-nums">
                      {formatDateValue(profile.date_of_birth) ??
                        "Missing (required)"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Biological sex</dt>
                    <dd className="text-primary">
                      {formatBiologicalSex(profile.biological_sex) ??
                        "Missing (required)"}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Review 2: Basic Medical Info */}
              <div className="rounded-xl border border-border-subtle p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-primary">
                    2. Basic Medical Information
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => goToStep(2)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                </div>
                <dl className="grid gap-3 sm:grid-cols-3 text-[14px]">
                  <div>
                    <dt className="text-[12px] text-muted">Blood group</dt>
                    <dd className="font-medium text-primary">
                      {formatBloodGroup(profile.blood_group) ??
                        "Missing (required)"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Height</dt>
                    <dd className="text-primary tabular-nums">
                      {profile.height_cm !== null
                        ? `${profile.height_cm} cm`
                        : "Missing (required)"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Weight</dt>
                    <dd className="text-primary tabular-nums">
                      {profile.weight_kg !== null
                        ? `${profile.weight_kg} kg`
                        : "Missing (required)"}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Review 3: Emergency Contacts */}
              <div className="rounded-xl border border-border-subtle p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-primary">
                    3. Emergency Contacts ({emergencyContacts.length})
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => goToStep(3)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                </div>
                {emergencyContacts.length > 0 ? (
                  <ul className="space-y-1.5 text-[14px]">
                    {emergencyContacts.map((c) => (
                      <li key={c.id} className="text-primary tabular-nums">
                        <strong>{c.contact_name}</strong> ({c.relationship}) —{" "}
                        {c.phone_number}{" "}
                        <span className="text-[12px] text-muted">
                          [{c.is_secondary ? "Secondary" : "Primary"}]
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] text-error-text">
                    At least one emergency contact is required.
                  </p>
                )}
              </div>

              {/* Review 4: Family History */}
              <div className="rounded-xl border border-border-subtle p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-primary">
                    4. Family Medical History ({familyHistory.length})
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => goToStep(4)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                </div>
                {familyHistory.length > 0 ? (
                  <ul className="space-y-1.5 text-[14px]">
                    {familyHistory.map((f) => (
                      <li key={f.id} className="text-primary">
                        <strong>{f.family_relationship}:</strong>{" "}
                        {f.medical_condition}{" "}
                        <span className="text-[12px] text-muted">
                          ({f.status})
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] text-secondary">
                    No family medical history entries added.
                  </p>
                )}
              </div>

              {/* Review 5: Medical Conditions */}
              <div className="rounded-xl border border-border-subtle p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-primary">
                    5. Existing Medical Conditions ({medicalConditions.length})
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => goToStep(5)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                </div>
                {medicalConditions.length > 0 ? (
                  <ul className="space-y-1.5 text-[14px]">
                    {medicalConditions.map((m) => (
                      <li key={m.id} className="text-primary">
                        <strong>{m.condition_name}</strong> ({m.status}) —{" "}
                        <span className="text-[12px] text-muted">
                          Patient-reported, unverified
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[14px] text-secondary">
                    No medical conditions reported.
                  </p>
                )}
              </div>

              {/* Confirmation & Complete Form */}
              <form
                action={completeFormAction}
                onSubmit={handleCompleteSubmit}
                noValidate
                className="space-y-5 border-t border-border-subtle pt-5"
              >
                <div className="rounded-xl border border-info-border bg-info-bg p-4 space-y-2 text-[14px] text-info-text">
                  <p className="font-semibold">
                    About the information in your MedPass profile
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      This information has been supplied directly by you as the
                      patient.
                    </li>
                    <li>
                      You are responsible for keeping your profile accurate and
                      updating any errors.
                    </li>
                    <li>
                      Patient-reported medical information is not automatically
                      verified by a healthcare professional.
                    </li>
                    <li>
                      Your details are stored privately inside your isolated
                      MedPass account.
                    </li>
                  </ul>
                </div>

                {completeState.status === "error" && completeState.message ? (
                  <Alert variant="error" title="Cannot complete onboarding yet">
                    {completeState.message}
                  </Alert>
                ) : null}

                <Checkbox
                  id="confirmAccuracy"
                  name="confirmAccuracy"
                  checked={confirmAccuracy}
                  error={
                    completeError ?? completeState.fieldErrors?.confirmAccuracy
                  }
                  onChange={(e) => {
                    setConfirmAccuracy(e.target.checked);
                    setCompleteError(null);
                  }}
                  label="I understand that this information is patient-supplied, not clinically verified, and stored privately in my MedPass account."
                />

                <div className="flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => goToStep(5)}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back</span>
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={isCompleting}
                    loadingText="Completing onboarding..."
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Complete Onboarding</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
