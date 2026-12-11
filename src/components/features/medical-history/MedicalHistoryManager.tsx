"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  FileText,
  Link2,
  Link2Off,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { updateDocumentAssociationAction } from "@/app/(portal)/portal/documents/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  createMedicalConditionAction,
  deleteMedicalConditionAction,
  updateMedicalConditionAction,
  updateMedicalConditionStatusAction,
  type MedicalHistoryActionState,
} from "@/app/(portal)/portal/medical-history/actions";
import {
  Alert,
  Badge,
  Button,
  buttonStyles,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  FormField,
  Input,
  ProvenanceBadges,
  RecordAuditHistoryCard,
  Select,
  Textarea,
} from "@/components/ui";
import {
  PATIENT_SELECTABLE_RECORD_SOURCES,
  PATIENT_SELECTABLE_SOURCE_OPTIONS,
} from "@/lib/provenance/provenance";
import { cn } from "@/lib/utils/cn";
import {
  conditionSeverityBadgeVariant,
  conditionStatusBadgeVariant,
  formatConditionCategory,
  formatConditionSeverity,
  formatConditionStatus,
  formatDateValue,
  formatDocumentCategory,
  formatFamilyHistoryStatus,
  formatFileSize,
  formatMedicationRegimenSummary,
  formatMedicationStatus,
  medicationStatusBadgeVariant,
} from "@/lib/utils/format";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  CONDITION_CATEGORY_OPTIONS,
  CONDITION_SEVERITY_OPTIONS,
  CONDITION_STATUS_OPTIONS,
  medicalConditionSchema,
} from "@/lib/validations/onboarding";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import {
  buildConditionTimeline,
  filterAndSortConditions,
  findPotentialDuplicateConditions,
  type MedicalHistoryData,
  type MedicalHistorySort,
} from "@/services/medical-history.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  ConditionCategory,
  ConditionSeverity,
  ConditionStatus,
  MedicalConditionRow,
  PatientSelectableRecordSource,
  VerificationStatus,
} from "@/types/database";

const initialActionState: MedicalHistoryActionState = { status: "idle" };

const PLANNED_CATEGORIES = [
  {
    name: "Medications (Active & Historical)",
    description: "Current prescriptions, dosages, and stopped medications.",
  },
  {
    name: "Surgeries & Medical Procedures",
    description: "Past operations, procedures, and clinical facility notes.",
  },
  {
    name: "Hospitalizations & Encounters",
    description: "Inpatient stays, clinic visits, and discharge context.",
  },
  {
    name: "Laboratory & Diagnostic Trends",
    description: "Structured quantitative lab panels and longitudinal values.",
  },
  {
    name: "Immunization History",
    description: "Vaccinations, booster dates, and preventive care history.",
  },
] as const;

function defaultSelectableSource(
  source: string | null | undefined
): PatientSelectableRecordSource {
  return PATIENT_SELECTABLE_RECORD_SOURCES.includes(
    source as PatientSelectableRecordSource
  )
    ? (source as PatientSelectableRecordSource)
    : "patient_reported";
}

interface MedicalHistoryManagerProps {
  data: MedicalHistoryData;
  availableDocuments?: MedicalDocumentSummary[];
  auditHistory?: PatientAuditHistoryItem[];
  initialConditionId?: string;
}

export function MedicalHistoryManager({
  data,
  availableDocuments = [],
  auditHistory = [],
  initialConditionId,
}: MedicalHistoryManagerProps) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<"conditions" | "timeline">(
    "conditions"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ConditionStatus | "all">(
    "all"
  );
  const [categoryFilter, setCategoryFilter] = useState<
    ConditionCategory | "all"
  >("all");
  const [severityFilter, setSeverityFilter] = useState<
    ConditionSeverity | "all"
  >("all");
  const [verificationFilter, setVerificationFilter] = useState<
    VerificationStatus | "all"
  >("all");
  const [sortBy, setSortBy] = useState<MedicalHistorySort>("updated_desc");

  // Form panel state (Add or Edit)
  const [editorMode, setEditorMode] = useState<"closed" | "add" | "edit">(
    "closed"
  );
  const [editingRecord, setEditingRecord] =
    useState<MedicalConditionRow | null>(null);
  const [conditionName, setConditionName] = useState("");
  const [medicalCode, setMedicalCode] = useState("");
  const [category, setCategory] = useState<ConditionCategory>("other");
  const [conditionStatus, setConditionStatus] =
    useState<ConditionStatus>("active");
  const [severity, setSeverity] = useState<ConditionSeverity>("unknown");
  const [diagnosisDate, setDiagnosisDate] = useState("");
  const [description, setDescription] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [diagnosingClinician, setDiagnosingClinician] = useState("");
  const [healthcareOrganization, setHealthcareOrganization] = useState("");
  const [treatmentNotes, setTreatmentNotes] = useState("");
  const [relatedMedicationsSummary, setRelatedMedicationsSummary] =
    useState("");
  const [relatedEncountersSummary, setRelatedEncountersSummary] = useState("");
  const [recordSource, setRecordSource] =
    useState<PatientSelectableRecordSource>("patient_reported");

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [actionState, setActionState] =
    useState<MedicalHistoryActionState>(initialActionState);

  // Detail & Remove confirmation states
  const initialRecord = initialConditionId
    ? data.conditions.find((c) => c.id === initialConditionId) ?? null
    : null;
  const [inspectingId, setInspectingId] = useState<string | null>(
    initialRecord?.id ?? null
  );
  const [quickStatusValue, setQuickStatusValue] =
    useState<ConditionStatus>(initialRecord?.status ?? "active");
  const [docToLinkId, setDocToLinkId] = useState("");
  const [confirmDeleteRecord, setConfirmDeleteRecord] =
    useState<MedicalConditionRow | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    variant: "verified" | "error";
    text: string;
  } | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const inspectingRecord = useMemo(
    () =>
      inspectingId
        ? data.conditions.find((c) => c.id === inspectingId) ?? null
        : null,
    [data.conditions, inspectingId]
  );

  const filteredConditions = useMemo(
    () =>
      filterAndSortConditions(data.conditions, {
        query: searchQuery,
        status: statusFilter,
        category: categoryFilter,
        severity: severityFilter,
        verification: verificationFilter,
        sortBy,
      }),
    [
      data.conditions,
      searchQuery,
      statusFilter,
      categoryFilter,
      severityFilter,
      verificationFilter,
      sortBy,
    ]
  );

  const timelineItems = useMemo(
    () => buildConditionTimeline(filteredConditions),
    [filteredConditions]
  );

  const duplicateCandidates = useMemo(() => {
    if (editorMode === "closed") {
      return [];
    }
    return findPotentialDuplicateConditions(
      data.conditions,
      conditionName,
      editingRecord?.id
    );
  }, [data.conditions, conditionName, editorMode, editingRecord]);

  const linkedDocumentsForInspecting = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    return availableDocuments.filter(
      (doc) => doc.related_condition_id === inspectingRecord.id
    );
  }, [availableDocuments, inspectingRecord]);

  const unlinkedDocumentsForCondition = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    return availableDocuments.filter(
      (doc) => doc.related_condition_id !== inspectingRecord.id
    );
  }, [availableDocuments, inspectingRecord]);

  function openInspectRecord(record: MedicalConditionRow) {
    setInspectingId(record.id);
    setQuickStatusValue(record.status);
    setDocToLinkId("");
  }

  function openAddForm() {
    setEditorMode("add");
    setEditingRecord(null);
    setConditionName("");
    setMedicalCode("");
    setCategory("other");
    setConditionStatus("active");
    setSeverity("unknown");
    setDiagnosisDate("");
    setDescription("");
    setSymptoms("");
    setDiagnosingClinician("");
    setHealthcareOrganization("");
    setTreatmentNotes("");
    setRelatedMedicationsSummary("");
    setRelatedEncountersSummary("");
    setRecordSource("patient_reported");
    setFormErrors({});
    setActionState(initialActionState);
    setConfirmDeleteRecord(null);
  }

  function openEditForm(record: MedicalConditionRow) {
    setEditorMode("edit");
    setEditingRecord(record);
    setConditionName(record.condition_name);
    setMedicalCode(record.medical_code ?? "");
    setCategory(record.category ?? "other");
    setConditionStatus(record.status);
    setSeverity(record.severity ?? "unknown");
    setDiagnosisDate(record.diagnosis_date ?? "");
    setDescription(record.description ?? "");
    setSymptoms(record.symptoms ?? "");
    setDiagnosingClinician(record.diagnosing_clinician ?? "");
    setHealthcareOrganization(record.healthcare_organization ?? "");
    setTreatmentNotes(record.treatment_notes ?? "");
    setRelatedMedicationsSummary(record.related_medications_summary ?? "");
    setRelatedEncountersSummary(record.related_encounters_summary ?? "");
    setRecordSource(defaultSelectableSource(record.source));
    setFormErrors({});
    setActionState(initialActionState);
    setInspectingId(null);
    setConfirmDeleteRecord(null);
  }

  function closeEditor() {
    setEditorMode("closed");
    setEditingRecord(null);
    setFormErrors({});
    setActionState(initialActionState);
  }

  function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = medicalConditionSchema.safeParse({
      conditionName,
      medicalCode,
      category,
      status: conditionStatus,
      severity,
      diagnosisDate,
      description,
      symptoms,
      diagnosingClinician,
      healthcareOrganization,
      treatmentNotes,
      relatedMedicationsSummary,
      relatedEncountersSummary,
      source: recordSource,
    });

    if (!parsed.success) {
      setFormErrors(extractFieldErrors(parsed.error));
      return;
    }

    setFormErrors({});
    setActionState(initialActionState);
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      const res =
        editorMode === "edit" && editingRecord
          ? await updateMedicalConditionAction(editingRecord.id, formData)
          : await createMedicalConditionAction(formData);

      setActionState(res);
      if (res.status === "success") {
        setFeedbackBanner({
          variant: "verified",
          text: res.message ?? "Medical condition saved.",
        });
        closeEditor();
        router.refresh();
      }
    });
  }

  function handleStatusUpdate(record: MedicalConditionRow, status: ConditionStatus) {
    startTransition(async () => {
      const res = await updateMedicalConditionStatusAction(record.id, status);
      if (res.status === "success") {
        setFeedbackBanner({
          variant: "verified",
          text: `"${record.condition_name}" status updated to ${formatConditionStatus(status)}.`,
        });
        setConfirmDeleteRecord(null);
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.message ?? "Could not update condition status.",
        });
      }
    });
  }

  function handleAssociateDocument(conditionId: string) {
    if (!docToLinkId) {
      return;
    }
    startTransition(async () => {
      const res = await updateDocumentAssociationAction(
        docToLinkId,
        "condition",
        conditionId
      );
      if (res.ok) {
        setDocToLinkId("");
        setFeedbackBanner({
          variant: "verified",
          text: `Document "${res.data.title}" linked to this condition.`,
        });
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.error.message,
        });
      }
    });
  }

  function handleUnlinkDocument(documentId: string, title: string) {
    startTransition(async () => {
      const res = await updateDocumentAssociationAction(
        documentId,
        "condition",
        null
      );
      if (res.ok) {
        setFeedbackBanner({
          variant: "verified",
          text: `Unlinked "${title}" without deleting the file.`,
        });
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.error.message,
        });
      }
    });
  }

  function handleConfirmDelete(record: MedicalConditionRow) {
    startTransition(async () => {
      const res = await deleteMedicalConditionAction(record.id);
      if (res.status === "success") {
        setConfirmDeleteRecord(null);
        if (inspectingRecord?.id === record.id) {
          setInspectingId(null);
        }
        setFeedbackBanner({
          variant: "verified",
          text: res.message ?? "Medical condition removed.",
        });
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.message ?? "Could not remove condition.",
        });
      }
    });
  }

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== "all" ||
    categoryFilter !== "all" ||
    severityFilter !== "all" ||
    verificationFilter !== "all";

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <PortalPageHeader
        icon={<ClipboardList className="h-6 w-6" />}
        badges={
          <Badge variant="info" icon={<ClipboardList className="h-3.5 w-3.5" />}>
            Conditions &amp; Diagnoses
          </Badge>
        }
        title="Health History"
        description="Maintain your longitudinal record of diagnoses, active conditions, and resolved medical history. Patient-reported entries remain clearly marked as unverified until reviewed clinically."
        actions={
          <>
            <Link
              href="/portal/allergies"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              <span>Allergies &amp; Reactions</span>
            </Link>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={openAddForm}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Medical Condition</span>
            </Button>
          </>
        }
      />

      {feedbackBanner ? (
        <Alert variant={feedbackBanner.variant}>{feedbackBanner.text}</Alert>
      ) : null}

      {/* Summary Strip */}
      <section
        aria-label="Medical conditions summary counts"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Total Conditions
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.totalConditions}
            </p>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {data.summary.verifiedCount} clinically verified
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Active
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.activeConditions}
            </p>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {data.summary.underInvestigationConditions} under investigation
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Historical
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.historicalConditions}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Resolved
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.resolvedConditions}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Add / Edit Condition Form */}
      {editorMode !== "closed" ? (
        <Card className="border-brand/40">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>
                {editorMode === "edit"
                  ? "Edit Medical Condition"
                  : "Add Medical Condition"}
              </CardTitle>
              <CardDescription>
                Only Condition Name and Status are required. Leave clinical
                fields blank if you do not have them; entries saved by patients
                remain <strong>Unverified</strong>.
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={closeEditor}
              aria-label="Close form"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-primary cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSaveSubmit}
              noValidate
              className="space-y-5"
            >
              {actionState.status === "error" && actionState.message ? (
                <Alert variant="error" title="Could not save condition">
                  {actionState.message}
                </Alert>
              ) : null}

              {duplicateCandidates.length > 0 ? (
                <Alert
                  variant="caution"
                  title="Possible duplicate condition detected"
                >
                  You already have similar recorded entry(s):{" "}
                  <strong>
                    {duplicateCandidates
                      .map((c) => `${c.condition_name} (${formatConditionStatus(c.status)})`)
                      .join(", ")}
                  </strong>
                  . MedPass will not automatically merge records; verify before
                  creating another entry.
                </Alert>
              ) : null}

              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  id="conditionName"
                  label="Condition name"
                  error={
                    formErrors.conditionName ??
                    actionState.fieldErrors?.conditionName
                  }
                >
                  <Input
                    id="conditionName"
                    name="conditionName"
                    value={conditionName}
                    placeholder="e.g., Type 2 Diabetes, Asthma"
                    hasError={Boolean(
                      formErrors.conditionName ??
                        actionState.fieldErrors?.conditionName
                    )}
                    onChange={(e) => {
                      setConditionName(e.target.value);
                      setFormErrors((p) => ({ ...p, conditionName: "" }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="status"
                  label="Current status"
                  error={formErrors.status ?? actionState.fieldErrors?.status}
                >
                  <Select
                    id="status"
                    name="status"
                    value={conditionStatus}
                    onChange={(e) =>
                      setConditionStatus(e.target.value as ConditionStatus)
                    }
                  >
                    {CONDITION_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  id="category"
                  label="Condition category"
                  error={
                    formErrors.category ?? actionState.fieldErrors?.category
                  }
                >
                  <Select
                    id="category"
                    name="category"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as ConditionCategory)
                    }
                  >
                    {CONDITION_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  id="severity"
                  label="Severity"
                  error={
                    formErrors.severity ?? actionState.fieldErrors?.severity
                  }
                >
                  <Select
                    id="severity"
                    name="severity"
                    value={severity}
                    onChange={(e) =>
                      setSeverity(e.target.value as ConditionSeverity)
                    }
                  >
                    {CONDITION_SEVERITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  id="diagnosisDate"
                  label="First diagnosis date"
                  optional
                  helperText="Leave blank if the diagnosis date is unknown."
                  error={
                    formErrors.diagnosisDate ??
                    actionState.fieldErrors?.diagnosisDate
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
                      formErrors.diagnosisDate ??
                        actionState.fieldErrors?.diagnosisDate
                    )}
                    onChange={(e) => {
                      setDiagnosisDate(e.target.value);
                      setFormErrors((p) => ({ ...p, diagnosisDate: "" }));
                    }}
                  />
                </FormField>

                <FormField
                  id="medicalCode"
                  label="Standardized medical code"
                  optional
                  helperText="e.g., ICD-10 or SNOMED code if known."
                  error={
                    formErrors.medicalCode ??
                    actionState.fieldErrors?.medicalCode
                  }
                >
                  <Input
                    id="medicalCode"
                    name="medicalCode"
                    value={medicalCode}
                    maxLength={40}
                    placeholder="e.g., E11.9, J45.909"
                    onChange={(e) => setMedicalCode(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  id="description"
                  label="Description"
                  optional
                  error={
                    formErrors.description ??
                    actionState.fieldErrors?.description
                  }
                >
                  <Textarea
                    id="description"
                    name="description"
                    value={description}
                    placeholder="General clinical description or diagnosis background"
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="symptoms"
                  label="Symptoms or manifestations"
                  optional
                  error={
                    formErrors.symptoms ?? actionState.fieldErrors?.symptoms
                  }
                >
                  <Textarea
                    id="symptoms"
                    name="symptoms"
                    value={symptoms}
                    placeholder="Observed symptoms, flare triggers, or physical signs"
                    onChange={(e) => setSymptoms(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-5 sm:grid-cols-3">
                <FormField
                  id="diagnosingClinician"
                  label="Diagnosing clinician"
                  optional
                  error={
                    formErrors.diagnosingClinician ??
                    actionState.fieldErrors?.diagnosingClinician
                  }
                >
                  <Input
                    id="diagnosingClinician"
                    name="diagnosingClinician"
                    value={diagnosingClinician}
                    maxLength={160}
                    placeholder="e.g., Dr. A. Patel"
                    onChange={(e) => setDiagnosingClinician(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="healthcareOrganization"
                  label="Hospital or clinic"
                  optional
                  error={
                    formErrors.healthcareOrganization ??
                    actionState.fieldErrors?.healthcareOrganization
                  }
                >
                  <Input
                    id="healthcareOrganization"
                    name="healthcareOrganization"
                    value={healthcareOrganization}
                    maxLength={160}
                    placeholder="e.g., City Medical Center"
                    onChange={(e) => setHealthcareOrganization(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="source"
                  label="Record source"
                  helperText="Patient-entered records are limited to Patient Reported or Unknown."
                  error={formErrors.source ?? actionState.fieldErrors?.source}
                >
                  <Select
                    id="source"
                    name="source"
                    value={recordSource}
                    onChange={(e) =>
                      setRecordSource(
                        e.target.value as PatientSelectableRecordSource
                      )
                    }
                  >
                    {PATIENT_SELECTABLE_SOURCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="grid gap-5 sm:grid-cols-3">
                <FormField
                  id="treatmentNotes"
                  label="Treatment notes"
                  optional
                  error={
                    formErrors.treatmentNotes ??
                    actionState.fieldErrors?.treatmentNotes
                  }
                >
                  <Textarea
                    id="treatmentNotes"
                    name="treatmentNotes"
                    value={treatmentNotes}
                    placeholder="Care instructions, monitoring, or therapy notes"
                    onChange={(e) => setTreatmentNotes(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="relatedMedicationsSummary"
                  label="Related medications summary"
                  optional
                  error={
                    formErrors.relatedMedicationsSummary ??
                    actionState.fieldErrors?.relatedMedicationsSummary
                  }
                >
                  <Textarea
                    id="relatedMedicationsSummary"
                    name="relatedMedicationsSummary"
                    value={relatedMedicationsSummary}
                    placeholder="Free-text note of medications related to this condition"
                    onChange={(e) =>
                      setRelatedMedicationsSummary(e.target.value)
                    }
                  />
                </FormField>

                <FormField
                  id="relatedEncountersSummary"
                  label="Related encounters summary"
                  optional
                  error={
                    formErrors.relatedEncountersSummary ??
                    actionState.fieldErrors?.relatedEncountersSummary
                  }
                >
                  <Textarea
                    id="relatedEncountersSummary"
                    name="relatedEncountersSummary"
                    value={relatedEncountersSummary}
                    placeholder="Clinic visits or hospital follow-ups related to this condition"
                    onChange={(e) => setRelatedEncountersSummary(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={closeEditor}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={isMutating}
                  loadingText="Saving..."
                >
                  {editorMode === "edit" ? "Save Changes" : "Save Condition"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Removal Confirmation Panel */}
      {confirmDeleteRecord ? (
        <Alert variant="caution" title="Confirm removal of medical condition">
          <div className="space-y-3">
            <p>
              You are about to remove{" "}
              <strong>{confirmDeleteRecord.condition_name}</strong>. If this
              condition occurred in the past, consider marking it as{" "}
              <strong>Resolved</strong> or <strong>Historical</strong> to
              preserve longitudinal history instead of deleting it.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              {confirmDeleteRecord.status !== "resolved" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isMutating}
                  onClick={() =>
                    handleStatusUpdate(confirmDeleteRecord, "resolved")
                  }
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Mark as Resolved</span>
                </Button>
              ) : null}
              {confirmDeleteRecord.status !== "historical" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isMutating}
                  onClick={() =>
                    handleStatusUpdate(confirmDeleteRecord, "historical")
                  }
                >
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  <span>Mark as Historical</span>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                loading={isMutating}
                loadingText="Removing..."
                onClick={() => handleConfirmDelete(confirmDeleteRecord)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Permanently Remove</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isMutating}
                onClick={() => setConfirmDeleteRecord(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </Alert>
      ) : null}

      {/* Record Detail View Panel */}
      {inspectingRecord ? (
        <Card className="border-blue-accent">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={conditionStatusBadgeVariant(inspectingRecord.status)}
                >
                  {formatConditionStatus(inspectingRecord.status)}
                </Badge>
                <Badge variant="info">
                  {formatConditionCategory(inspectingRecord.category)}
                </Badge>
                <Badge
                  variant={conditionSeverityBadgeVariant(
                    inspectingRecord.severity
                  )}
                >
                  Severity: {formatConditionSeverity(inspectingRecord.severity)}
                </Badge>
                {inspectingRecord.medical_code ? (
                  <Badge variant="neutral">
                    Code: {inspectingRecord.medical_code}
                  </Badge>
                ) : null}
              </div>
              <ProvenanceBadges
                source={inspectingRecord.source}
                verificationStatus={inspectingRecord.verification_status}
                verifiedAt={inspectingRecord.verified_at}
                verificationNotes={inspectingRecord.verification_notes}
              />
              <CardTitle>{inspectingRecord.condition_name}</CardTitle>
            </div>
            <button
              type="button"
              onClick={() => setInspectingId(null)}
              aria-label="Close record details"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-primary cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Quick status change bar */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 rounded-lg border border-border-subtle bg-subtle/50 p-4">
              <div className="space-y-1">
                <p className="text-[13px] font-semibold text-primary">
                  Update Condition Status
                </p>
                <p className="text-[12px] text-secondary">
                  Status changes preserve clinical details and automatically
                  record a status-change audit entry.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Select
                  aria-label="New condition status"
                  value={quickStatusValue}
                  onChange={(e) =>
                    setQuickStatusValue(e.target.value as ConditionStatus)
                  }
                  className="w-auto min-w-[180px]"
                >
                  {CONDITION_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={
                    isMutating || quickStatusValue === inspectingRecord.status
                  }
                  onClick={() =>
                    handleStatusUpdate(inspectingRecord, quickStatusValue)
                  }
                >
                  Update Status
                </Button>
              </div>
            </div>

            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-[14px]">
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5">
                <dt className="text-[12px] text-muted">First Diagnosis Date</dt>
                <dd className="mt-1 font-medium text-primary tabular-nums">
                  {formatDateValue(inspectingRecord.diagnosis_date) ??
                    "Not specified"}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5">
                <dt className="text-[12px] text-muted">Recorded On</dt>
                <dd className="mt-1 text-primary tabular-nums">
                  {formatDateValue(inspectingRecord.created_at, true)}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5">
                <dt className="text-[12px] text-muted">Last Updated</dt>
                <dd className="mt-1 text-primary tabular-nums">
                  {formatDateValue(inspectingRecord.updated_at, true)}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5">
                <dt className="text-[12px] text-muted">Diagnosing Clinician</dt>
                <dd className="mt-1 text-primary">
                  {inspectingRecord.diagnosing_clinician ?? "Not provided"}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5 sm:col-span-2">
                <dt className="text-[12px] text-muted">
                  Hospital / Healthcare Organization
                </dt>
                <dd className="mt-1 text-primary">
                  {inspectingRecord.healthcare_organization ?? "Not provided"}
                </dd>
              </div>
            </dl>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border-subtle p-4">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Description
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-primary">
                  {inspectingRecord.description ??
                    "No description provided for this condition."}
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle p-4">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Symptoms / Manifestations
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-primary">
                  {inspectingRecord.symptoms ?? "No symptoms noted."}
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle p-4">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Treatment Notes
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-primary">
                  {inspectingRecord.treatment_notes ??
                    "No treatment notes recorded."}
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle p-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                      Linked Medication Records
                    </p>
                    <Link
                      href="/portal/medications"
                      className="text-[12px] font-medium text-brand hover:underline"
                    >
                      Manage medications
                    </Link>
                  </div>
                  {(data.linkedMedicationsByCondition[inspectingRecord.id] ?? [])
                    .length > 0 ? (
                    <ul className="mt-2 space-y-2">
                      {(
                        data.linkedMedicationsByCondition[inspectingRecord.id] ??
                        []
                      ).map((med) => {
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
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle bg-subtle/40 px-3 py-2 text-[13px]"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-primary">
                                {med.medication_name}
                              </p>
                              {regimen ? (
                                <p className="text-[12px] text-secondary">
                                  {regimen}
                                </p>
                              ) : null}
                            </div>
                            <Badge
                              variant={medicationStatusBadgeVariant(med.status)}
                            >
                              {formatMedicationStatus(med.status)}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-0.5 text-[14px] text-primary">
                      {inspectingRecord.related_medications_summary ??
                        "None linked yet."}
                    </p>
                  )}
                </div>
                {inspectingRecord.related_medications_summary &&
                (data.linkedMedicationsByCondition[inspectingRecord.id] ?? [])
                  .length > 0 ? (
                  <div className="border-t border-border-subtle pt-2">
                    <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                      Related Medications Summary Note
                    </p>
                    <p className="mt-0.5 text-[13px] text-secondary">
                      {inspectingRecord.related_medications_summary}
                    </p>
                  </div>
                ) : null}
                <div className="border-t border-border-subtle pt-2">
                  <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                    Related Encounters Context
                  </p>
                  <p className="mt-0.5 text-[14px] text-primary">
                    {inspectingRecord.related_encounters_summary ??
                      "None noted."}
                  </p>
                </div>
              </div>
            </div>

            {/* Linked Medical Documents */}
            <div className="rounded-lg border border-border-subtle p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-[14px] font-semibold text-primary">
                    Supporting Medical Documents (
                    {linkedDocumentsForInspecting.length})
                  </h4>
                  <p className="text-[12px] text-secondary">
                    Associate existing documents from your Medical Documents
                    Vault or unlink them without deleting the stored file.
                  </p>
                </div>
                <Link
                  href="/portal/documents"
                  className={buttonStyles({ variant: "ghost", size: "sm" })}
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Documents Vault</span>
                </Link>
              </div>

              {linkedDocumentsForInspecting.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-subtle/35">
                  {linkedDocumentsForInspecting.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-[13px]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-primary truncate">
                          {doc.title}
                        </p>
                        <p className="text-[12px] text-secondary">
                          {formatDocumentCategory(doc.category)} •{" "}
                          {formatFileSize(doc.file_size)} •{" "}
                          {doc.document_date
                            ? `Document date ${formatDateValue(doc.document_date)}`
                            : `Uploaded ${formatDateValue(doc.created_at)}`}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => handleUnlinkDocument(doc.id, doc.title)}
                      >
                        <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove Link</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted">
                  No medical documents are linked to this condition yet.
                </p>
              )}

              {unlinkedDocumentsForCondition.length > 0 ? (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <Select
                    aria-label="Select document to associate with this condition"
                    value={docToLinkId}
                    onChange={(e) => setDocToLinkId(e.target.value)}
                    className="sm:max-w-sm"
                  >
                    <option value="">
                      Choose an uploaded document to associate...
                    </option>
                    {unlinkedDocumentsForCondition.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.title} ({formatDocumentCategory(doc.category)})
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isMutating || !docToLinkId}
                    onClick={() => handleAssociateDocument(inspectingRecord.id)}
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Associate Document</span>
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openEditForm(inspectingRecord)}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit Condition</span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setConfirmDeleteRecord(inspectingRecord)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Search, Filters & View Tabs */}
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Recorded Medical Conditions</CardTitle>
              <CardDescription>
                Search, filter by status, category, or severity, and inspect
                your longitudinal condition records.
              </CardDescription>
            </div>

            <div
              role="tablist"
              aria-label="Medical history view"
              className="inline-flex rounded-lg border border-border-subtle bg-subtle p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "conditions"}
                onClick={() => setActiveTab("conditions")}
                className={cn(
                  "rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
                  activeTab === "conditions"
                    ? "bg-brand text-white"
                    : "text-secondary hover:bg-light-blue hover:text-primary"
                )}
              >
                Conditions ({filteredConditions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "timeline"}
                onClick={() => setActiveTab("timeline")}
                className={cn(
                  "rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer",
                  activeTab === "timeline"
                    ? "bg-brand text-white"
                    : "text-secondary hover:bg-light-blue hover:text-primary"
                )}
              >
                Timeline ({timelineItems.length})
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative sm:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search conditions by name, code, clinician, or symptoms"
                placeholder="Search condition, code, symptoms, clinician..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by current status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ConditionStatus | "all")
              }
            >
              <option value="all">All statuses</option>
              {CONDITION_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as ConditionCategory | "all")
              }
            >
              <option value="all">All categories</option>
              {CONDITION_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as ConditionSeverity | "all")
              }
            >
              <option value="all">All severities</option>
              {CONDITION_SEVERITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by verification status"
              value={verificationFilter}
              onChange={(e) =>
                setVerificationFilter(
                  e.target.value as VerificationStatus | "all"
                )
              }
            >
              <option value="all">All verification</option>
              <option value="unverified">Unverified</option>
              <option value="pending_review">Pending Review</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
              <option value="requires_reconfirmation">
                Requires Reconfirmation
              </option>
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Select
              aria-label="Sort conditions"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as MedicalHistorySort)}
              className="w-auto min-w-[230px]"
            >
              <option value="updated_desc">Sort: Most recently updated</option>
              <option value="diagnosis_date_desc">
                Sort: Diagnosis date (newest)
              </option>
              <option value="diagnosis_date_asc">
                Sort: Diagnosis date (oldest)
              </option>
            </Select>

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                  setCategoryFilter("all");
                  setSeverityFilter("all");
                  setVerificationFilter("all");
                }}
              >
                Reset filters
              </Button>
            ) : null}
          </div>
        </CardHeader>

        <CardContent>
          {data.conditions.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" aria-hidden="true" />}
              title="No medical conditions recorded yet"
              description="You have not added any medical conditions yet. Add a condition whenever you are ready to build your medical history."
              action={
                <Button type="button" variant="primary" onClick={openAddForm}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Your First Condition</span>
                </Button>
              }
            />
          ) : filteredConditions.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" aria-hidden="true" />}
              title="No matching conditions found"
              description="No recorded conditions match your current search or filter selection."
            />
          ) : activeTab === "conditions" ? (
            <ul className="divide-y divide-border-subtle">
              {filteredConditions.map((condition) => {
                const linkedCount = (
                  data.linkedDocumentsByCondition[condition.id] ?? []
                ).length;

                return (
                  <li
                    key={condition.id}
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold text-primary">
                          {condition.condition_name}
                        </h3>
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
                        {condition.medical_code ? (
                          <Badge variant="neutral">
                            {condition.medical_code}
                          </Badge>
                        ) : null}
                        <ProvenanceBadges
                          source={condition.source}
                          verificationStatus={condition.verification_status}
                          verifiedAt={condition.verified_at}
                        />
                      </div>

                      {condition.description ? (
                        <p className="text-[14px] text-secondary line-clamp-2">
                          {condition.description}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted tabular-nums">
                        <span>
                          Diagnosis date:{" "}
                          {formatDateValue(condition.diagnosis_date) ??
                            "Not specified"}
                        </span>
                        {condition.diagnosing_clinician ? (
                          <span>
                            Clinician: {condition.diagnosing_clinician}
                          </span>
                        ) : null}
                        {linkedCount > 0 ? (
                          <span>
                            {linkedCount} linked document
                            {linkedCount === 1 ? "" : "s"}
                          </span>
                        ) : null}
                        <span>
                          Updated: {formatDateValue(condition.updated_at, true)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openInspectRecord(condition)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditForm(condition)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDeleteRecord(condition)}
                      >
                        <Trash2
                          className="h-3.5 w-3.5 text-error-text"
                          aria-hidden="true"
                        />
                        <span className="text-error-text">Remove</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="space-y-4">
              <Alert variant="info">
                Entries are ordered chronologically using their diagnosis date
                when provided, or labeled with their recorded date when no
                diagnosis date was entered. Change and status events appear in
                the audit trail below.
              </Alert>

              <ol className="relative ml-3 border-l border-border-strong space-y-6 pl-6">
                {timelineItems.map(({ condition, sortDate, dateSource }) => (
                  <li key={condition.id} className="relative">
                    <span
                      className={cn(
                        "absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 border-surface",
                        condition.verification_status === "verified"
                          ? "bg-verified-text"
                          : "bg-brand"
                      )}
                      aria-hidden="true"
                    />
                    <div className="rounded-xl border border-border-subtle bg-subtle/30 p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted tabular-nums">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {dateSource === "diagnosis_date"
                              ? `Diagnosed ${formatDateValue(sortDate)}`
                              : `Recorded ${formatDateValue(sortDate)} (diagnosis date not specified)`}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openInspectRecord(condition)}
                        >
                          Open record
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15px] font-semibold text-primary">
                          {condition.condition_name}
                        </h3>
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
                        <ProvenanceBadges
                          source={condition.source}
                          verificationStatus={condition.verification_status}
                          verifiedAt={condition.verified_at}
                        />
                      </div>

                      {condition.description ? (
                        <p className="text-[13px] text-secondary">
                          {condition.description}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Family History + Active Allergies Link & Planned Categories */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Family Medical History</CardTitle>
            <CardDescription>
              Voluntary hereditary context saved in your MedPass profile.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.familyHistory.length > 0 ? (
              <ul className="divide-y divide-border-subtle">
                {data.familyHistory.map((item) => (
                  <li
                    key={item.id}
                    className="py-3 first:pt-0 last:pb-0 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[14px] font-medium text-primary">
                        {item.family_relationship}: {item.medical_condition}
                      </p>
                      <Badge variant="info">
                        {formatFamilyHistoryStatus(item.status)}
                      </Badge>
                    </div>
                    <ProvenanceBadges
                      source={item.source}
                      verificationStatus={item.verification_status}
                      verifiedAt={item.verified_at}
                    />
                    {item.notes ? (
                      <p className="text-[13px] text-secondary">{item.notes}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Users className="h-5 w-5" aria-hidden="true" />}
                title="No family medical history recorded"
                description="Family history entries are optional and can be added anytime during onboarding review."
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Related Clinical Modules</CardTitle>
            <CardDescription>
              Active allergy tracking and future longitudinal health registries.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-light-blue/50 p-3.5">
              <div className="space-y-0.5">
                <p className="text-[14px] font-semibold text-primary">
                  Allergy &amp; Adverse Reaction Registry
                </p>
                <p className="text-[12px] text-secondary">
                  Record medication, food, and environmental allergies plus
                  your explicit allergy declaration.
                </p>
              </div>
              <Link
                href="/portal/allergies"
                className={buttonStyles({ variant: "secondary", size: "sm" })}
              >
                <span>Open</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <ul className="divide-y divide-border-subtle">
              {PLANNED_CATEGORIES.map((planned) => (
                <li
                  key={planned.name}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <p className="text-[14px] font-medium text-primary">
                      {planned.name}
                    </p>
                    <p className="text-[12px] text-secondary">
                      {planned.description}
                    </p>
                  </div>
                  <Badge
                    variant="neutral"
                    icon={<Clock className="h-3 w-3" />}
                    className="shrink-0"
                  >
                    Planned
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Condition Audit History */}
      <RecordAuditHistoryCard
        title="Condition Change & Provenance History"
        items={auditHistory}
      />
    </div>
  );
}
