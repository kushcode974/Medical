"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Info,
  Link2,
  Link2Off,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import {
  createAllergyAction,
  deleteAllergyAction,
  updateAllergyAction,
  updateAllergyDeclarationAction,
  updateAllergyStatusAction,
  type AllergyActionState,
} from "@/app/(portal)/portal/allergies/actions";
import { updateDocumentAssociationAction } from "@/app/(portal)/portal/documents/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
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
import {
  allergyDeclarationBadgeVariant,
  allergySeverityBadgeVariant,
  allergyStatusBadgeVariant,
  formatAllergenCategory,
  formatAllergyDeclarationStatus,
  formatAllergyReactionType,
  formatAllergySeverity,
  formatAllergyStatus,
  formatDateValue,
  formatDocumentCategory,
  formatFileSize,
} from "@/lib/utils/format";
import {
  ALLERGEN_CATEGORY_OPTIONS,
  ALLERGY_DECLARATION_OPTIONS,
  ALLERGY_REACTION_TYPE_OPTIONS,
  ALLERGY_SEVERITY_OPTIONS,
  ALLERGY_STATUS_OPTIONS,
  patientAllergySchema,
} from "@/lib/validations/allergies";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  filterAndSortAllergies,
  findPotentialDuplicateAllergies,
  type AllergyRegistryData,
  type AllergySortOption,
} from "@/services/allergies.service";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  AllergenCategory,
  AllergyDeclarationStatus,
  AllergyReactionType,
  AllergySeverity,
  AllergyStatus,
  PatientAllergyRow,
  PatientSelectableRecordSource,
  VerificationStatus,
} from "@/types/database";

const initialActionState: AllergyActionState = { status: "idle" };

function defaultSelectableSource(
  source: string | null | undefined
): PatientSelectableRecordSource {
  return PATIENT_SELECTABLE_RECORD_SOURCES.includes(
    source as PatientSelectableRecordSource
  )
    ? (source as PatientSelectableRecordSource)
    : "patient_reported";
}

interface AllergyRegistryManagerProps {
  data: AllergyRegistryData;
  availableDocuments?: MedicalDocumentSummary[];
  auditHistory?: PatientAuditHistoryItem[];
  initialAllergyId?: string;
}

export function AllergyRegistryManager({
  data,
  availableDocuments = [],
  auditHistory = [],
  initialAllergyId,
}: AllergyRegistryManagerProps) {
  const router = useRouter();
  const [isMutating, startTransition] = useTransition();

  // Declaration state
  const [selectedDeclaration, setSelectedDeclaration] =
    useState<AllergyDeclarationStatus>(data.profile.allergy_declaration_status);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<
    AllergenCategory | "all"
  >("all");
  const [reactionTypeFilter, setReactionTypeFilter] = useState<
    AllergyReactionType | "all"
  >("all");
  const [severityFilter, setSeverityFilter] = useState<
    AllergySeverity | "all"
  >("all");
  const [statusFilter, setStatusFilter] = useState<AllergyStatus | "all">(
    "all"
  );
  const [verificationFilter, setVerificationFilter] = useState<
    VerificationStatus | "all"
  >("all");
  const [sortBy, setSortBy] = useState<AllergySortOption>("severity_desc");

  // Add / Edit Form state
  const [editorMode, setEditorMode] = useState<"closed" | "add" | "edit">(
    "closed"
  );
  const [editingRecord, setEditingRecord] = useState<PatientAllergyRow | null>(
    null
  );
  const [allergenName, setAllergenName] = useState("");
  const [allergenCategory, setAllergenCategory] =
    useState<AllergenCategory>("medication");
  const [reactionType, setReactionType] =
    useState<AllergyReactionType>("suspected_allergy");
  const [severity, setSeverity] = useState<AllergySeverity>("unknown");
  const [status, setStatus] = useState<AllergyStatus>("active");
  const [firstReactionDate, setFirstReactionDate] = useState("");
  const [lastReactionDate, setLastReactionDate] = useState("");
  const [knownTrigger, setKnownTrigger] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [notes, setNotes] = useState("");
  const [recordSource, setRecordSource] =
    useState<PatientSelectableRecordSource>("patient_reported");

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [actionState, setActionState] =
    useState<AllergyActionState>(initialActionState);

  // Detail & delete confirmation state
  const initialRecord = initialAllergyId
    ? data.allergies.find((a) => a.id === initialAllergyId) ?? null
    : null;
  const [inspectingId, setInspectingId] = useState<string | null>(
    initialRecord?.id ?? null
  );
  const [quickStatusValue, setQuickStatusValue] =
    useState<AllergyStatus>(initialRecord?.status ?? "active");
  const [docToLinkId, setDocToLinkId] = useState("");
  const [confirmDeleteRecord, setConfirmDeleteRecord] =
    useState<PatientAllergyRow | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    variant: "verified" | "error";
    text: string;
  } | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const inspectingRecord = useMemo(
    () =>
      inspectingId
        ? data.allergies.find((a) => a.id === inspectingId) ?? null
        : null,
    [data.allergies, inspectingId]
  );

  const filteredAllergies = useMemo(
    () =>
      filterAndSortAllergies(data.allergies, {
        query: searchQuery,
        category: categoryFilter,
        reactionType: reactionTypeFilter,
        severity: severityFilter,
        status: statusFilter,
        verification: verificationFilter,
        sortBy,
      }),
    [
      data.allergies,
      searchQuery,
      categoryFilter,
      reactionTypeFilter,
      severityFilter,
      statusFilter,
      verificationFilter,
      sortBy,
    ]
  );

  const duplicateCandidates = useMemo(() => {
    if (editorMode === "closed") {
      return [];
    }
    return findPotentialDuplicateAllergies(
      data.allergies,
      allergenName,
      editingRecord?.id
    );
  }, [data.allergies, allergenName, editorMode, editingRecord]);

  const linkedDocumentsForInspecting = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    return availableDocuments.filter(
      (doc) => doc.related_allergy_id === inspectingRecord.id
    );
  }, [availableDocuments, inspectingRecord]);

  const unlinkedDocumentsForAllergy = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    return availableDocuments.filter(
      (doc) => doc.related_allergy_id !== inspectingRecord.id
    );
  }, [availableDocuments, inspectingRecord]);

  function openInspectRecord(record: PatientAllergyRow) {
    setInspectingId(record.id);
    setQuickStatusValue(record.status);
    setDocToLinkId("");
  }

  function openAddForm() {
    setEditorMode("add");
    setEditingRecord(null);
    setAllergenName("");
    setAllergenCategory("medication");
    setReactionType("suspected_allergy");
    setSeverity("unknown");
    setStatus("active");
    setFirstReactionDate("");
    setLastReactionDate("");
    setKnownTrigger("");
    setSymptoms("");
    setNotes("");
    setRecordSource("patient_reported");
    setFormErrors({});
    setActionState(initialActionState);
    setConfirmDeleteRecord(null);
  }

  function openEditForm(record: PatientAllergyRow) {
    setEditorMode("edit");
    setEditingRecord(record);
    setAllergenName(record.allergen_name);
    setAllergenCategory(record.allergen_category);
    setReactionType(record.reaction_type);
    setSeverity(record.severity);
    setStatus(record.status);
    setFirstReactionDate(record.first_reaction_date ?? "");
    setLastReactionDate(record.last_reaction_date ?? "");
    setKnownTrigger(record.known_trigger ?? "");
    setSymptoms(record.symptoms ?? "");
    setNotes(record.notes ?? "");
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

  function handleDeclarationSave() {
    startTransition(async () => {
      const res = await updateAllergyDeclarationAction(selectedDeclaration);
      if (res.status === "success") {
        setFeedbackBanner({
          variant: "verified",
          text: res.message ?? "Allergy declaration saved.",
        });
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.message ?? "Unable to update allergy declaration.",
        });
      }
    });
  }

  function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = patientAllergySchema.safeParse({
      allergenName,
      allergenCategory,
      reactionType,
      symptoms,
      severity,
      firstReactionDate,
      lastReactionDate,
      status,
      knownTrigger,
      notes,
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
          ? await updateAllergyAction(editingRecord.id, formData)
          : await createAllergyAction(formData);

      setActionState(res);
      if (res.status === "success") {
        setFeedbackBanner({
          variant: "verified",
          text: res.message ?? "Allergy record saved.",
        });
        closeEditor();
        router.refresh();
      }
    });
  }

  function handleQuickStatusUpdate(
    record: PatientAllergyRow,
    nextStatus: AllergyStatus
  ) {
    startTransition(async () => {
      const res = await updateAllergyStatusAction(record.id, nextStatus);
      if (res.status === "success") {
        setFeedbackBanner({
          variant: "verified",
          text: `"${record.allergen_name}" status updated to ${formatAllergyStatus(nextStatus)}.`,
        });
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.message ?? "Could not update allergy status.",
        });
      }
    });
  }

  function handleAssociateDocument(allergyId: string) {
    if (!docToLinkId) {
      return;
    }
    startTransition(async () => {
      const res = await updateDocumentAssociationAction(
        docToLinkId,
        "allergy",
        allergyId
      );
      if (res.ok) {
        setDocToLinkId("");
        setFeedbackBanner({
          variant: "verified",
          text: `Document "${res.data.title}" linked to this allergy record.`,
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
        "allergy",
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

  function handleConfirmDelete(record: PatientAllergyRow) {
    startTransition(async () => {
      const res = await deleteAllergyAction(record.id);
      if (res.status === "success") {
        setConfirmDeleteRecord(null);
        if (inspectingRecord?.id === record.id) {
          setInspectingId(null);
        }
        setFeedbackBanner({
          variant: "verified",
          text: res.message ?? "Allergy record removed.",
        });
        router.refresh();
      } else {
        setFeedbackBanner({
          variant: "error",
          text: res.message ?? "Could not remove allergy record.",
        });
      }
    });
  }

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    categoryFilter !== "all" ||
    reactionTypeFilter !== "all" ||
    severityFilter !== "all" ||
    statusFilter !== "all" ||
    verificationFilter !== "all";

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <PortalPageHeader
        icon={<ShieldAlert className="h-6 w-6" />}
        tone="danger"
        badges={
          <Badge variant="error" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
            Allergies &amp; Reactions
          </Badge>
        }
        title="Allergies & Reactions"
        description="Maintain an accurate record of drug, food, environmental, and other reactions along with your explicit allergy declaration. Entries added by you remain clearly marked as unverified until reviewed clinically."
        actions={
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={openAddForm}
            className="shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Allergy or Reaction</span>
          </Button>
        }
      />

      {feedbackBanner ? (
        <Alert variant={feedbackBanner.variant}>{feedbackBanner.text}</Alert>
      ) : null}

      {/* Explicit Patient Allergy Declaration */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Patient Allergy Declaration</CardTitle>
              <Badge
                variant={allergyDeclarationBadgeVariant(
                  data.profile.allergy_declaration_status
                )}
              >
                {formatAllergyDeclarationStatus(
                  data.profile.allergy_declaration_status
                )}
              </Badge>
            </div>
            <CardDescription>
              An empty registry does not mean you have no allergies. Confirming{" "}
              <strong>No Known Allergies</strong> requires your explicit
              statement and remains distinct from{" "}
              <strong>Not Recorded</strong> and <strong>Unknown</strong>.
            </CardDescription>
          </div>
          {data.profile.allergy_declaration_updated_at ? (
            <p className="text-[12px] text-muted tabular-nums shrink-0">
              Declaration updated{" "}
              {formatDateValue(
                data.profile.allergy_declaration_updated_at,
                true
              )}
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {data.declarationConflict.hasConflict &&
          data.declarationConflict.message ? (
            <Alert
              variant="caution"
              title="Review your allergy declaration"
            >
              {data.declarationConflict.message}
            </Alert>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ALLERGY_DECLARATION_OPTIONS.map((opt) => {
              const selected = selectedDeclaration === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSelectedDeclaration(opt.value)}
                  className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? "border-brand bg-light-blue/60"
                      : "border-border-subtle bg-surface hover:bg-subtle/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-primary">
                      {opt.label}
                    </span>
                    {selected ? (
                      <CheckCircle2
                        className="h-4 w-4 text-brand shrink-0"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-secondary">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
            <p className="flex items-center gap-1.5 text-[12px] text-muted">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Adding or removing an allergy row never silently overwrites this
                declaration.
              </span>
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={isMutating}
              loadingText="Saving..."
              disabled={
                selectedDeclaration ===
                data.profile.allergy_declaration_status
              }
              onClick={handleDeclarationSave}
            >
              Save Allergy Declaration
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Summary Strip */}
      <section
        aria-label="Allergy registry summary counts"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Total Recorded
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.totalCount}
            </p>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {data.summary.verifiedCount} clinically verified
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Active Reactions
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.activeCount}
            </p>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {data.summary.underInvestigationCount} under investigation
            </p>
          </CardContent>
        </Card>

        <Card
          className={
            data.summary.lifeThreateningCount > 0
              ? "border-error-border bg-error-bg/40"
              : undefined
          }
        >
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Severe / Life-Threatening
            </p>
            <p
              className={`mt-1.5 text-[24px] font-semibold tabular-nums ${
                data.summary.lifeThreateningCount > 0
                  ? "text-error-text"
                  : "text-primary"
              }`}
            >
              {data.summary.severeOrLifeThreateningCount}
            </p>
            <p className="mt-0.5 text-[12px] text-muted tabular-nums">
              {data.summary.lifeThreateningCount} marked life-threatening
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Historical / Resolved
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.historicalOrResolvedCount}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Add / Edit Allergy Form */}
      {editorMode !== "closed" ? (
        <Card className="border-brand/40">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>
                {editorMode === "edit"
                  ? "Edit Allergy or Adverse Reaction"
                  : "Record Allergy or Adverse Reaction"}
              </CardTitle>
              <CardDescription>
                Patient-reported records do not diagnose or confirm an allergy
                clinically and remain <strong>Unverified</strong> until reviewed
                by a clinician.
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
                <Alert variant="error" title="Could not save allergy record">
                  {actionState.message}
                </Alert>
              ) : null}

              {duplicateCandidates.length > 0 ? (
                <Alert
                  variant="caution"
                  title="Possible duplicate allergen detected"
                >
                  Similar entry already recorded:{" "}
                  <strong>
                    {duplicateCandidates
                      .map(
                        (a) =>
                          `${a.allergen_name} (${formatAllergySeverity(a.severity)})`
                      )
                      .join(", ")}
                  </strong>
                  . MedPass will not merge records automatically; confirm before
                  saving a separate entry.
                </Alert>
              ) : null}

              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  id="allergenName"
                  label="Allergen or substance"
                  error={
                    formErrors.allergenName ??
                    actionState.fieldErrors?.allergenName
                  }
                >
                  <Input
                    id="allergenName"
                    name="allergenName"
                    value={allergenName}
                    placeholder="e.g., Penicillin, Peanuts, Latex"
                    hasError={Boolean(
                      formErrors.allergenName ??
                        actionState.fieldErrors?.allergenName
                    )}
                    onChange={(e) => {
                      setAllergenName(e.target.value);
                      setFormErrors((p) => ({ ...p, allergenName: "" }));
                    }}
                    required
                  />
                </FormField>

                <FormField
                  id="allergenCategory"
                  label="Allergen category"
                  error={
                    formErrors.allergenCategory ??
                    actionState.fieldErrors?.allergenCategory
                  }
                >
                  <Select
                    id="allergenCategory"
                    name="allergenCategory"
                    value={allergenCategory}
                    onChange={(e) =>
                      setAllergenCategory(e.target.value as AllergenCategory)
                    }
                  >
                    {ALLERGEN_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  id="reactionType"
                  label="Reaction classification"
                  error={
                    formErrors.reactionType ??
                    actionState.fieldErrors?.reactionType
                  }
                >
                  <Select
                    id="reactionType"
                    name="reactionType"
                    value={reactionType}
                    onChange={(e) =>
                      setReactionType(e.target.value as AllergyReactionType)
                    }
                  >
                    {ALLERGY_REACTION_TYPE_OPTIONS.map((opt) => (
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
                      setSeverity(e.target.value as AllergySeverity)
                    }
                  >
                    {ALLERGY_SEVERITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField
                  id="status"
                  label="Current status"
                  error={formErrors.status ?? actionState.fieldErrors?.status}
                >
                  <Select
                    id="status"
                    name="status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as AllergyStatus)}
                  >
                    {ALLERGY_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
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

                <FormField
                  id="firstReactionDate"
                  label="First known reaction date"
                  optional
                  error={
                    formErrors.firstReactionDate ??
                    actionState.fieldErrors?.firstReactionDate
                  }
                >
                  <Input
                    id="firstReactionDate"
                    name="firstReactionDate"
                    type="date"
                    min="1900-01-01"
                    max={todayIso}
                    value={firstReactionDate}
                    hasError={Boolean(
                      formErrors.firstReactionDate ??
                        actionState.fieldErrors?.firstReactionDate
                    )}
                    onChange={(e) => {
                      setFirstReactionDate(e.target.value);
                      setFormErrors((p) => ({ ...p, firstReactionDate: "" }));
                    }}
                  />
                </FormField>

                <FormField
                  id="lastReactionDate"
                  label="Last known reaction date"
                  optional
                  error={
                    formErrors.lastReactionDate ??
                    actionState.fieldErrors?.lastReactionDate
                  }
                >
                  <Input
                    id="lastReactionDate"
                    name="lastReactionDate"
                    type="date"
                    min="1900-01-01"
                    max={todayIso}
                    value={lastReactionDate}
                    hasError={Boolean(
                      formErrors.lastReactionDate ??
                        actionState.fieldErrors?.lastReactionDate
                    )}
                    onChange={(e) => {
                      setLastReactionDate(e.target.value);
                      setFormErrors((p) => ({ ...p, lastReactionDate: "" }));
                    }}
                  />
                </FormField>

                <FormField
                  id="knownTrigger"
                  label="Known trigger / exposure"
                  optional
                  error={
                    formErrors.knownTrigger ??
                    actionState.fieldErrors?.knownTrigger
                  }
                >
                  <Input
                    id="knownTrigger"
                    name="knownTrigger"
                    value={knownTrigger}
                    maxLength={300}
                    placeholder="e.g., Oral tablet, airborne dust, IV contrast"
                    onChange={(e) => setKnownTrigger(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  id="symptoms"
                  label="Symptoms / manifestations"
                  optional
                  error={
                    formErrors.symptoms ?? actionState.fieldErrors?.symptoms
                  }
                >
                  <Textarea
                    id="symptoms"
                    name="symptoms"
                    value={symptoms}
                    placeholder="e.g., Hives, facial swelling, wheezing, gastrointestinal upset"
                    onChange={(e) => setSymptoms(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="notes"
                  label="Additional clinical notes"
                  optional
                  error={formErrors.notes ?? actionState.fieldErrors?.notes}
                >
                  <Textarea
                    id="notes"
                    name="notes"
                    value={notes}
                    placeholder="Management guidance, rescue action, or context"
                    onChange={(e) => setNotes(e.target.value)}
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
                  {editorMode === "edit" ? "Save Changes" : "Save Allergy Record"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Removal Confirmation Panel */}
      {confirmDeleteRecord ? (
        <Alert variant="caution" title="Confirm removal of allergy record">
          <div className="space-y-3">
            <p>
              You are about to remove{" "}
              <strong>{confirmDeleteRecord.allergen_name}</strong>. If this
              reaction is no longer active, consider setting its status to{" "}
              <strong>Historical</strong> or <strong>Resolved</strong> instead.
              Removing this record does not alter your patient-level Allergy
              Declaration or delete linked documents.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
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

      {/* Detail View Panel */}
      {inspectingRecord ? (
        <Card
          className={
            inspectingRecord.severity === "life_threatening"
              ? "border-error-border"
              : "border-blue-accent"
          }
        >
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div className="space-y-2">
              {inspectingRecord.severity === "life_threatening" ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-error-border bg-error-bg px-3 py-1.5 text-[13px] font-medium text-error-text">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Life-Threatening Reaction Reported — Highlighted for urgent
                    clinical awareness.
                  </span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={allergySeverityBadgeVariant(
                    inspectingRecord.severity
                  )}
                >
                  {formatAllergySeverity(inspectingRecord.severity)}
                </Badge>
                <Badge
                  variant={allergyStatusBadgeVariant(inspectingRecord.status)}
                >
                  {formatAllergyStatus(inspectingRecord.status)}
                </Badge>
                <Badge variant="info">
                  {formatAllergenCategory(inspectingRecord.allergen_category)}
                </Badge>
                <Badge variant="neutral">
                  {formatAllergyReactionType(inspectingRecord.reaction_type)}
                </Badge>
              </div>
              <ProvenanceBadges
                source={inspectingRecord.source}
                verificationStatus={inspectingRecord.verification_status}
                verifiedAt={inspectingRecord.verified_at}
                verificationNotes={inspectingRecord.verification_notes}
              />
              <CardTitle>{inspectingRecord.allergen_name}</CardTitle>
            </div>
            <button
              type="button"
              onClick={() => setInspectingId(null)}
              aria-label="Close allergy details"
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
                  Update Allergy Status
                </p>
                <p className="text-[12px] text-secondary">
                  Status updates preserve reaction history and log an audit
                  event.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Select
                  aria-label="New allergy status"
                  value={quickStatusValue}
                  onChange={(e) =>
                    setQuickStatusValue(e.target.value as AllergyStatus)
                  }
                  className="w-auto min-w-[180px]"
                >
                  {ALLERGY_STATUS_OPTIONS.map((opt) => (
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
                    handleQuickStatusUpdate(inspectingRecord, quickStatusValue)
                  }
                >
                  Update Status
                </Button>
              </div>
            </div>

            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-[14px]">
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5">
                <dt className="text-[12px] text-muted">
                  First Known Reaction
                </dt>
                <dd className="mt-1 font-medium text-primary tabular-nums">
                  {formatDateValue(inspectingRecord.first_reaction_date) ??
                    "Not specified"}
                </dd>
              </div>
              <div className="rounded-lg border border-border-subtle bg-subtle/60 p-3.5">
                <dt className="text-[12px] text-muted">Last Known Reaction</dt>
                <dd className="mt-1 font-medium text-primary tabular-nums">
                  {formatDateValue(inspectingRecord.last_reaction_date) ??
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
            </dl>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-lg border border-border-subtle p-4">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Known Trigger / Exposure
                </p>
                <p className="mt-1 text-[14px] text-primary">
                  {inspectingRecord.known_trigger ?? "Not specified"}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle p-4">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Symptoms
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-primary">
                  {inspectingRecord.symptoms ?? "No symptoms noted."}
                </p>
              </div>
              <div className="rounded-lg border border-border-subtle p-4">
                <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                  Notes
                </p>
                <p className="mt-1 text-[14px] leading-relaxed text-primary">
                  {inspectingRecord.notes ?? "No additional notes."}
                </p>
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
                    Associate allergy test results or clinical notes from your
                    Documents Vault, or unlink them without deleting the file.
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
                  No medical documents are linked to this allergy record yet.
                </p>
              )}

              {unlinkedDocumentsForAllergy.length > 0 ? (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <Select
                    aria-label="Select document to associate with this allergy"
                    value={docToLinkId}
                    onChange={(e) => setDocToLinkId(e.target.value)}
                    className="sm:max-w-sm"
                  >
                    <option value="">
                      Choose an uploaded document to associate...
                    </option>
                    {unlinkedDocumentsForAllergy.map((doc) => (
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
                <span>Edit Allergy</span>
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

      {/* Search, Filters & Recorded Allergies */}
      <Card>
        <CardHeader className="space-y-4">
          <div>
            <CardTitle>Recorded Allergies &amp; Reactions</CardTitle>
            <CardDescription>
              Search and filter recorded allergens, reaction classifications,
              severities, and statuses.
            </CardDescription>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative sm:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Search allergies by allergen, symptom, or trigger"
                placeholder="Search allergen, symptom, trigger..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Filter by allergen category"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as AllergenCategory | "all")
              }
            >
              <option value="all">All categories</option>
              {ALLERGEN_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by reaction classification"
              value={reactionTypeFilter}
              onChange={(e) =>
                setReactionTypeFilter(
                  e.target.value as AllergyReactionType | "all"
                )
              }
            >
              <option value="all">All reaction types</option>
              {ALLERGY_REACTION_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as AllergySeverity | "all")
              }
            >
              <option value="all">All severities</option>
              {ALLERGY_SEVERITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Filter by allergy status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as AllergyStatus | "all")
              }
            >
              <option value="all">All statuses</option>
              {ALLERGY_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter by verification status"
                value={verificationFilter}
                onChange={(e) =>
                  setVerificationFilter(
                    e.target.value as VerificationStatus | "all"
                  )
                }
                className="w-auto min-w-[180px]"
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

              <Select
                aria-label="Sort allergies"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as AllergySortOption)}
                className="w-auto min-w-[230px]"
              >
                <option value="severity_desc">
                  Sort: Active &amp; highest severity
                </option>
                <option value="updated_desc">Sort: Most recently updated</option>
                <option value="first_reaction_desc">
                  Sort: First reaction date (newest)
                </option>
                <option value="allergen_asc">Sort: Allergen name (A–Z)</option>
              </Select>
            </div>

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setCategoryFilter("all");
                  setReactionTypeFilter("all");
                  setSeverityFilter("all");
                  setStatusFilter("all");
                  setVerificationFilter("all");
                }}
              >
                Reset filters
              </Button>
            ) : null}
          </div>
        </CardHeader>

        <CardContent>
          {data.allergies.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
              title="No allergy or reaction records yet"
              description="No individual allergies or adverse reactions have been added. Use the declaration card above to confirm whether you have no known allergies or unknown history."
              action={
                <Button type="button" variant="primary" onClick={openAddForm}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Allergy or Reaction</span>
                </Button>
              }
            />
          ) : filteredAllergies.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" aria-hidden="true" />}
              title="No matching allergies found"
              description="No recorded allergies or reactions match your current search or filter selection."
            />
          ) : (
            <ul className="divide-y divide-border-subtle">
              {filteredAllergies.map((allergy) => {
                const isLifeThreatening =
                  allergy.severity === "life_threatening";
                const linkedCount = (
                  data.linkedDocumentsByAllergy[allergy.id] ?? []
                ).length;

                return (
                  <li
                    key={allergy.id}
                    className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 py-4 first:pt-0 last:pb-0 ${
                      isLifeThreatening
                        ? "rounded-lg border border-error-border bg-error-bg/35 px-4 my-2 first:mt-0 last:mb-0"
                        : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {isLifeThreatening ? (
                          <AlertTriangle
                            className="h-4 w-4 text-error-text shrink-0"
                            aria-label="Life-threatening reaction"
                          />
                        ) : null}
                        <h3 className="text-[16px] font-semibold text-primary">
                          {allergy.allergen_name}
                        </h3>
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
                        <ProvenanceBadges
                          source={allergy.source}
                          verificationStatus={allergy.verification_status}
                          verifiedAt={allergy.verified_at}
                        />
                      </div>

                      {allergy.symptoms || allergy.known_trigger ? (
                        <p className="text-[14px] text-secondary line-clamp-2">
                          {allergy.known_trigger
                            ? `Trigger: ${allergy.known_trigger}`
                            : null}
                          {allergy.known_trigger && allergy.symptoms
                            ? " • "
                            : null}
                          {allergy.symptoms
                            ? `Symptoms: ${allergy.symptoms}`
                            : null}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted tabular-nums">
                        <span>
                          First reaction:{" "}
                          {formatDateValue(allergy.first_reaction_date) ??
                            "Not specified"}
                        </span>
                        {linkedCount > 0 ? (
                          <span>
                            {linkedCount} linked document
                            {linkedCount === 1 ? "" : "s"}
                          </span>
                        ) : null}
                        <span>
                          Updated: {formatDateValue(allergy.updated_at, true)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openInspectRecord(allergy)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditForm(allergy)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDeleteRecord(allergy)}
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
          )}
        </CardContent>
      </Card>

      {/* Allergy Audit Trail */}
      <RecordAuditHistoryCard
        title="Allergy & Declaration Audit History"
        items={auditHistory}
      />
    </div>
  );
}
