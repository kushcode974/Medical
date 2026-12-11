"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Ban,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileText,
  Info,
  Link2,
  Link2Off,
  Pause,
  Pencil,
  Pill,
  Play,
  Plus,
  Search,
  Stethoscope,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { updateDocumentAssociationAction } from "@/app/(portal)/portal/documents/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  changeMedicationStatusAction,
  createMedicationAction,
  deleteMedicationAction,
  loadMedicationHistoryAction,
  updateMedicationAction,
  type MedicationActionState,
} from "@/app/(portal)/portal/medications/actions";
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
  encounterMedicationChangeBadgeVariant,
  encounterStatusBadgeVariant,
  formatDateValue,
  formatDocumentCategory,
  formatEncounterMedicationChangeType,
  formatEncounterStatus,
  formatEncounterType,
  formatFileSize,
  formatMedicationCategory,
  formatMedicationRegimenSummary,
  formatMedicationRoute,
  formatMedicationStatus,
  formatMedicationType,
  medicationStatusBadgeVariant,
} from "@/lib/utils/format";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  DOSAGE_UNIT_SUGGESTIONS,
  MEDICATION_CATEGORY_OPTIONS,
  MEDICATION_ROUTE_OPTIONS,
  MEDICATION_STATUS_OPTIONS,
  MEDICATION_TYPE_OPTIONS,
  STRENGTH_UNIT_SUGGESTIONS,
  getAllowedMedicationNextStatuses,
  medicationCreateSchema,
  type medicationSortOptions,
} from "@/lib/validations/medications";
import {
  extractMedicationRegimenChanges,
  filterAndSortMedications,
  findPotentialDuplicateMedications,
  type MedicationRegistryData,
} from "@/services/medications.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  MedicationCategory,
  MedicationRoute,
  MedicationStatus,
  MedicationType,
  PatientMedicationRow,
  PatientSelectableRecordSource,
  RecordSource,
} from "@/types/database";

type MedicationSortOption = (typeof medicationSortOptions)[number];

interface MedicationRegistryManagerProps {
  data: MedicationRegistryData;
  initialAuditHistory: PatientAuditHistoryItem[];
  initialMedicationId?: string;
  initialInspectAuditItems?: PatientAuditHistoryItem[];
}

const initialActionState: MedicationActionState = { status: "idle" };

function defaultSelectableSource(
  source: RecordSource
): PatientSelectableRecordSource {
  return PATIENT_SELECTABLE_RECORD_SOURCES.includes(
    source as PatientSelectableRecordSource
  )
    ? (source as PatientSelectableRecordSource)
    : "unknown";
}

export function MedicationRegistryManager({
  data,
  initialAuditHistory,
  initialMedicationId,
  initialInspectAuditItems = [],
}: MedicationRegistryManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isLoadingRecordAudit, setIsLoadingRecordAudit] = useState(false);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    MedicationStatus | "all" | "current" | "historical"
  >("all");
  const [categoryFilter, setCategoryFilter] = useState<
    MedicationCategory | "all"
  >("all");
  const [typeFilter, setTypeFilter] = useState<MedicationType | "all">("all");
  const [sortBy, setSortBy] = useState<MedicationSortOption>("updated_desc");

  // Feedback state
  const [actionState, setActionState] =
    useState<MedicationActionState>(initialActionState);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Add / Edit form state
  const [editorMode, setEditorMode] = useState<"closed" | "add" | "edit">(
    "closed"
  );
  const [editingRecord, setEditingRecord] =
    useState<PatientMedicationRow | null>(null);

  const [medicationName, setMedicationName] = useState("");
  const [genericName, setGenericName] = useState("");
  const [brandName, setBrandName] = useState("");
  const [medicationCategory, setMedicationCategory] =
    useState<MedicationCategory>("other");
  const [medicationType, setMedicationType] =
    useState<MedicationType>("prescription");
  const [strength, setStrength] = useState("");
  const [strengthUnit, setStrengthUnit] = useState("");
  const [dosageAmount, setDosageAmount] = useState("");
  const [dosageUnit, setDosageUnit] = useState("");
  const [route, setRoute] = useState<MedicationRoute | "">("oral");
  const [frequency, setFrequency] = useState("");
  const [instructions, setInstructions] = useState("");
  const [administrationNotes, setAdministrationNotes] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [adherenceNotes, setAdherenceNotes] = useState("");
  const [relatedConditionId, setRelatedConditionId] = useState("");
  const [relatedDocumentId, setRelatedDocumentId] = useState("");
  const [indication, setIndication] = useState("");
  const [prescribingClinician, setPrescribingClinician] = useState("");
  const [prescribingOrganization, setPrescribingOrganization] = useState("");
  const [medStatus, setMedStatus] = useState<MedicationStatus>("active");
  const [discontinuationReason, setDiscontinuationReason] = useState("");
  const [recordSource, setRecordSource] =
    useState<PatientSelectableRecordSource>("patient_reported");

  // Inspection / Detail modal state
  const [inspectingId, setInspectingId] = useState<string | null>(
    initialMedicationId ?? null
  );
  const [inspectingAuditItems, setInspectingAuditItems] = useState<
    PatientAuditHistoryItem[]
  >(initialInspectAuditItems);
  const [inspectingAuditError, setInspectingAuditError] = useState<
    string | null
  >(null);
  const [docToLinkId, setDocToLinkId] = useState("");

  // Quick status transition dialog state
  const [statusModalRecord, setStatusModalRecord] =
    useState<PatientMedicationRow | null>(null);
  const [nextStatusValue, setNextStatusValue] =
    useState<MedicationStatus>("active");
  const [statusEndDate, setStatusEndDate] = useState("");
  const [statusStopReason, setStatusStopReason] = useState("");

  // Delete confirmation modal state
  const [confirmDeleteRecord, setConfirmDeleteRecord] =
    useState<PatientMedicationRow | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const conditionById = useMemo(() => {
    const map = new Map(data.conditions.map((c) => [c.id, c]));
    return map;
  }, [data.conditions]);

  const inspectingRecord = useMemo(
    () => data.medications.find((m) => m.id === inspectingId) ?? null,
    [data.medications, inspectingId]
  );

  const filteredMedications = useMemo(
    () =>
      filterAndSortMedications(data.medications, {
        query: searchQuery,
        status: statusFilter,
        category: categoryFilter,
        medicationType: typeFilter,
        sortBy,
      }),
    [
      data.medications,
      searchQuery,
      statusFilter,
      categoryFilter,
      typeFilter,
      sortBy,
    ]
  );

  const activeMedications = useMemo(
    () =>
      filteredMedications.filter(
        (m) =>
          m.status === "active" ||
          m.status === "prescribed" ||
          m.status === "modified"
      ),
    [filteredMedications]
  );

  const pausedMedications = useMemo(
    () => filteredMedications.filter((m) => m.status === "on_hold"),
    [filteredMedications]
  );

  const completedMedications = useMemo(
    () => filteredMedications.filter((m) => m.status === "completed"),
    [filteredMedications]
  );

  const discontinuedMedications = useMemo(
    () => filteredMedications.filter((m) => m.status === "discontinued"),
    [filteredMedications]
  );

  const inspectingEncounterEvents = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    return data.encounterEventsByMedication[inspectingRecord.id] ?? [];
  }, [data.encounterEventsByMedication, inspectingRecord]);

  const inspectingOriginatingEncounter = useMemo(() => {
    if (!inspectingRecord) {
      return null;
    }
    return data.originatingEncounterByMedication[inspectingRecord.id] ?? null;
  }, [data.originatingEncounterByMedication, inspectingRecord]);

  const inspectingRegimenHistory = useMemo(
    () => extractMedicationRegimenChanges(inspectingAuditItems),
    [inspectingAuditItems]
  );

  const duplicateCandidates = useMemo(() => {
    if (editorMode === "closed") {
      return [];
    }
    return findPotentialDuplicateMedications(
      data.medications,
      medicationName,
      editingRecord?.id
    );
  }, [data.medications, medicationName, editorMode, editingRecord]);

  const linkedDocumentsForInspecting = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    return data.linkedDocumentsByMedication[inspectingRecord.id] ?? [];
  }, [data.linkedDocumentsByMedication, inspectingRecord]);

  const unlinkedDocumentsForInspecting = useMemo(() => {
    if (!inspectingRecord) {
      return [];
    }
    const linkedIds = new Set(linkedDocumentsForInspecting.map((d) => d.id));
    return data.documents.filter((doc) => !linkedIds.has(doc.id));
  }, [data.documents, inspectingRecord, linkedDocumentsForInspecting]);

  const allowedEditStatuses = useMemo(() => {
    if (editorMode === "edit" && editingRecord) {
      return getAllowedMedicationNextStatuses(editingRecord.status);
    }
    return MEDICATION_STATUS_OPTIONS.map((o) => o.value);
  }, [editorMode, editingRecord]);

  function openAddForm() {
    setEditorMode("add");
    setEditingRecord(null);
    setMedicationName("");
    setGenericName("");
    setBrandName("");
    setMedicationCategory("other");
    setMedicationType("prescription");
    setStrength("");
    setStrengthUnit("");
    setDosageAmount("");
    setDosageUnit("");
    setRoute("oral");
    setFrequency("");
    setInstructions("");
    setAdministrationNotes("");
    setStartDate("");
    setEndDate("");
    setAdherenceNotes("");
    setRelatedConditionId("");
    setRelatedDocumentId("");
    setIndication("");
    setPrescribingClinician("");
    setPrescribingOrganization("");
    setMedStatus("active");
    setDiscontinuationReason("");
    setRecordSource("patient_reported");
    setFormErrors({});
    setActionState(initialActionState);
    setConfirmDeleteRecord(null);
  }

  function openEditForm(record: PatientMedicationRow) {
    setEditorMode("edit");
    setEditingRecord(record);
    setMedicationName(record.medication_name);
    setGenericName(record.generic_name ?? "");
    setBrandName(record.brand_name ?? "");
    setMedicationCategory(record.medication_category);
    setMedicationType(record.medication_type);
    setStrength(record.strength ?? "");
    setStrengthUnit(record.strength_unit ?? "");
    setDosageAmount(record.dosage_amount ?? "");
    setDosageUnit(record.dosage_unit ?? "");
    setRoute(record.route ?? "");
    setFrequency(record.frequency ?? "");
    setInstructions(record.instructions ?? "");
    setAdministrationNotes(record.administration_notes ?? "");
    setStartDate(record.start_date ?? "");
    setEndDate(record.end_date ?? "");
    setAdherenceNotes(record.adherence_notes ?? "");
    setRelatedConditionId(record.related_condition_id ?? "");
    setRelatedDocumentId(record.related_document_id ?? "");
    setIndication(record.indication ?? "");
    setPrescribingClinician(record.prescribing_clinician ?? "");
    setPrescribingOrganization(record.prescribing_organization ?? "");
    setMedStatus(record.status);
    setDiscontinuationReason(record.discontinuation_reason ?? "");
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
  }

  async function openInspectRecord(record: PatientMedicationRow) {
    setInspectingId(record.id);
    setDocToLinkId("");
    setInspectingAuditItems([]);
    setInspectingAuditError(null);
    setIsLoadingRecordAudit(true);

    try {
      const result = await loadMedicationHistoryAction(record.id);
      if (result.status === "success") {
        setInspectingAuditItems(result.items);
      } else {
        setInspectingAuditError(
          result.message ?? "Unable to load medication lifecycle history."
        );
      }
    } catch {
      setInspectingAuditError("Unable to load medication lifecycle history.");
    } finally {
      setIsLoadingRecordAudit(false);
    }
  }

  function openStatusModal(
    record: PatientMedicationRow,
    presetStatus?: MedicationStatus
  ) {
    const allowed = getAllowedMedicationNextStatuses(record.status);
    const defaultNext =
      presetStatus && allowed.includes(presetStatus)
        ? presetStatus
        : allowed.find((s) => s !== record.status) ?? record.status;

    setStatusModalRecord(record);
    setNextStatusValue(defaultNext);
    setStatusEndDate(
      defaultNext === "on_hold" || defaultNext === "active"
        ? todayIso
        : record.end_date ?? todayIso
    );
    setStatusStopReason(
      defaultNext === "discontinued" ? record.discontinuation_reason ?? "" : ""
    );
    setActionState(initialActionState);
  }

  function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = medicationCreateSchema.safeParse({
      medicationName,
      genericName,
      brandName,
      medicationCategory,
      medicationType,
      strength,
      strengthUnit,
      dosageAmount,
      dosageUnit,
      route,
      frequency,
      instructions,
      administrationNotes,
      startDate,
      endDate,
      adherenceNotes,
      relatedConditionId,
      relatedDocumentId,
      indication,
      prescribingClinician,
      prescribingOrganization,
      status: medStatus,
      discontinuationReason,
      source: recordSource,
    });

    if (!parsed.success) {
      setFormErrors(extractFieldErrors(parsed.error));
      setActionState({
        status: "error",
        message: "Please review the highlighted medication fields.",
      });
      return;
    }

    setFormErrors({});
    setActionState(initialActionState);

    const formData = new FormData();
    formData.append("medicationName", medicationName);
    formData.append("genericName", genericName);
    formData.append("brandName", brandName);
    formData.append("medicationCategory", medicationCategory);
    formData.append("medicationType", medicationType);
    formData.append("strength", strength);
    formData.append("strengthUnit", strengthUnit);
    formData.append("dosageAmount", dosageAmount);
    formData.append("dosageUnit", dosageUnit);
    formData.append("route", route);
    formData.append("frequency", frequency);
    formData.append("instructions", instructions);
    formData.append("administrationNotes", administrationNotes);
    formData.append("startDate", startDate);
    formData.append("endDate", endDate);
    formData.append("adherenceNotes", adherenceNotes);
    formData.append("relatedConditionId", relatedConditionId);
    formData.append("relatedDocumentId", relatedDocumentId);
    formData.append("indication", indication);
    formData.append("prescribingClinician", prescribingClinician);
    formData.append("prescribingOrganization", prescribingOrganization);
    formData.append("status", medStatus);
    formData.append("discontinuationReason", discontinuationReason);
    formData.append("source", recordSource);

    startTransition(async () => {
      const result =
        editorMode === "edit" && editingRecord
          ? await updateMedicationAction(editingRecord.id, formData)
          : await createMedicationAction(formData);

      setActionState(result);
      if (result.fieldErrors) {
        setFormErrors(result.fieldErrors);
      }
      if (result.status === "success") {
        closeEditor();
        router.refresh();
      }
    });
  }

  function handleConfirmStatusChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!statusModalRecord) return;

    const formData = new FormData();
    formData.append("status", nextStatusValue);
    formData.append("effectiveDate", statusEndDate);
    if (
      nextStatusValue === "completed" ||
      nextStatusValue === "discontinued"
    ) {
      formData.append("endDate", statusEndDate);
      formData.append("discontinuationReason", statusStopReason);
    } else {
      formData.append("endDate", "");
      formData.append("discontinuationReason", "");
    }
    formData.append("actionNote", statusStopReason);

    startTransition(async () => {
      const result = await changeMedicationStatusAction(
        statusModalRecord.id,
        formData
      );
      setActionState(result);
      if (result.status === "success") {
        const refreshedId = statusModalRecord.id;
        setStatusModalRecord(null);
        router.refresh();
        if (inspectingId === refreshedId) {
          const hist = await loadMedicationHistoryAction(refreshedId);
          if (hist.status === "success") {
            setInspectingAuditItems(hist.items);
          }
        }
      }
    });
  }

  function handleConfirmDelete() {
    if (!confirmDeleteRecord) return;

    startTransition(async () => {
      const targetId = confirmDeleteRecord.id;
      const result = await deleteMedicationAction(targetId);
      setActionState(result);
      if (result.status === "success") {
        setConfirmDeleteRecord(null);
        if (inspectingId === targetId) {
          setInspectingId(null);
        }
        router.refresh();
      }
    });
  }

  function handleLinkDocument() {
    if (!inspectingRecord || !docToLinkId) return;

    startTransition(async () => {
      const result = await updateDocumentAssociationAction(
        docToLinkId,
        "medication",
        inspectingRecord.id
      );
      if (result.ok) {
        setDocToLinkId("");
        setActionState({
          status: "success",
          message: `Associated "${result.data.title}" with ${inspectingRecord.medication_name}.`,
        });
        router.refresh();
      } else {
        setActionState({
          status: "error",
          message: result.error.message,
        });
      }
    });
  }

  function handleUnlinkDocument(documentId: string, documentTitle: string) {
    if (!inspectingRecord) return;

    startTransition(async () => {
      const result = await updateDocumentAssociationAction(
        documentId,
        "medication",
        null
      );
      if (result.ok) {
        setActionState({
          status: "success",
          message: `Unlinked "${documentTitle}" from ${inspectingRecord.medication_name}.`,
        });
        router.refresh();
      } else {
        setActionState({
          status: "error",
          message: result.error.message,
        });
      }
    });
  }

  function clearFilters() {
    setSearchQuery("");
    setStatusFilter("all");
    setCategoryFilter("all");
    setTypeFilter("all");
    setSortBy("updated_desc");
  }

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== "all" ||
    categoryFilter !== "all" ||
    typeFilter !== "all";

  function renderMedicationCard(med: PatientMedicationRow) {
    const regimen = formatMedicationRegimenSummary({
      strength: med.strength,
      strengthUnit: med.strength_unit,
      dosageAmount: med.dosage_amount,
      dosageUnit: med.dosage_unit,
      frequency: med.frequency,
      route: med.route,
    });
    const linkedCond = med.related_condition_id
      ? conditionById.get(med.related_condition_id) ?? null
      : null;
    const linkedDocs = data.linkedDocumentsByMedication[med.id] ?? [];
    const originatingEnc = data.originatingEncounterByMedication[med.id] ?? null;
    const encEventsCount = (data.encounterEventsByMedication[med.id] ?? []).length;
    const isTerminal =
      med.status === "completed" || med.status === "discontinued";
    const isPaused = med.status === "on_hold";

    return (
      <li key={med.id} className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[16px] font-semibold text-primary">
                {med.medication_name}
              </h3>
              <Badge variant={medicationStatusBadgeVariant(med.status)}>
                {formatMedicationStatus(med.status)}
              </Badge>
              <Badge variant="neutral">
                {formatMedicationType(med.medication_type)}
              </Badge>
              <Badge variant="info">
                {formatMedicationCategory(med.medication_category)}
              </Badge>
            </div>

            {med.generic_name || med.brand_name ? (
              <p className="text-[13px] text-secondary">
                {med.generic_name ? `Generic: ${med.generic_name}` : ""}
                {med.generic_name && med.brand_name ? " • " : ""}
                {med.brand_name ? `Brand: ${med.brand_name}` : ""}
              </p>
            ) : null}

            {regimen ? (
              <p className="text-[14px] font-medium text-primary">{regimen}</p>
            ) : null}

            <ProvenanceBadges
              source={med.source}
              verificationStatus={med.verification_status}
              verifiedAt={med.verified_at}
              verificationNotes={med.verification_notes}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void openInspectRecord(med)}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Details &amp; History</span>
            </Button>

            {!isTerminal && !isPaused ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openStatusModal(med, "on_hold")}
              >
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pause</span>
              </Button>
            ) : null}

            {isPaused ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openStatusModal(med, "active")}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Resume</span>
              </Button>
            ) : null}

            {!isTerminal ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openStatusModal(med, "completed")}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Complete</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => openStatusModal(med, "discontinued")}
                >
                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Discontinue</span>
                </Button>
              </>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openEditForm(med)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-error-text hover:bg-error-bg/50 hover:text-error-text"
              onClick={() => setConfirmDeleteRecord(med)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remove</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted tabular-nums">
          <span>
            Start:{" "}
            {med.start_date ? formatDateValue(med.start_date) : "Not recorded"}
          </span>
          {med.end_date ? (
            <span>End: {formatDateValue(med.end_date)}</span>
          ) : null}
          {linkedCond ? (
            <Link
              href={`/portal/medical-history?conditionId=${encodeURIComponent(linkedCond.id)}`}
              className="text-brand hover:underline"
            >
              Condition: {linkedCond.condition_name}
            </Link>
          ) : null}
          {originatingEnc ? (
            <Link
              href={`/portal/encounters?encounterId=${encodeURIComponent(originatingEnc.encounter.id)}`}
              className="inline-flex items-center gap-1 text-brand hover:underline"
            >
              <Stethoscope className="h-3 w-3" aria-hidden="true" />
              <span>Originating Visit: {originatingEnc.encounter.title}</span>
            </Link>
          ) : null}
          {encEventsCount > 0 ? (
            <span>
              Visit events: {encEventsCount}
            </span>
          ) : null}
          {linkedDocs.length > 0 ? (
            <span>Supporting docs: {linkedDocs.length}</span>
          ) : null}
          <span>Updated {formatDateValue(med.updated_at, true)}</span>
        </div>

        {med.instructions || med.discontinuation_reason ? (
          <div className="rounded-lg border border-blue-accent bg-light-blue px-3.5 py-2.5 text-[13px] text-secondary space-y-1">
            {med.instructions ? (
              <p>
                <span className="font-medium text-primary">Instructions: </span>
                {med.instructions}
              </p>
            ) : null}
            {med.discontinuation_reason ? (
              <p>
                <span className="font-medium text-primary">
                  Stop / Change Reason:{" "}
                </span>
                {med.discontinuation_reason}
              </p>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PortalPageHeader
        icon={<Pill className="h-6 w-6" />}
        badges={
          <>
            <Badge
              variant="info"
              icon={<Pill className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Medications Registry
            </Badge>
            <Badge variant="neutral">Patient-Controlled Record</Badge>
          </>
        }
        title="Medications"
        description="Maintain a longitudinal record of current prescriptions, over-the-counter medicines, supplements, and past treatment courses. This registry preserves your recorded medication timeline and does not issue prescriptions or clinical dosing advice."
        actions={
          <>
            <Link
              href="/portal/health-passport"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <span>Health Passport</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={openAddForm}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Medication</span>
            </Button>
          </>
        }
      />

      {actionState.status === "success" && actionState.message ? (
        <Alert variant="verified" title="Saved">
          {actionState.message}
        </Alert>
      ) : null}
      {actionState.status === "error" && actionState.message ? (
        <Alert variant="error" title="Unable to complete action">
          {actionState.message}
        </Alert>
      ) : null}

      {/* Summary KPI Cards */}
      <section aria-label="Medications summary counts">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-5">
              <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Active Medications
              </dt>
              <dd className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
                {data.summary.activeCount +
                  data.summary.prescribedCount +
                  data.summary.modifiedCount}
              </dd>
              <p className="mt-1 text-[12px] text-secondary">
                {data.summary.activeCount} active • {data.summary.prescribedCount}{" "}
                prescribed • {data.summary.modifiedCount} modified
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Paused Medications
              </dt>
              <dd className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
                {data.summary.onHoldCount}
              </dd>
              <p className="mt-1 text-[12px] text-secondary">
                Temporarily held; eligible to resume anytime
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Completed &amp; Discontinued
              </dt>
              <dd className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
                {data.summary.completedCount} / {data.summary.discontinuedCount}
              </dd>
              <p className="mt-1 text-[12px] text-secondary">
                {data.summary.completedCount} completed •{" "}
                {data.summary.discontinuedCount} discontinued
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Verification Status
              </dt>
              <dd className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
                {data.summary.verifiedCount}
                <span className="ml-1.5 text-[14px] font-normal text-secondary">
                  of {data.summary.totalCount} verified
                </span>
              </dd>
              <p className="mt-1 text-[12px] text-secondary">
                {data.summary.unverifiedCount} patient-reported / unverified
              </p>
            </CardContent>
          </Card>
        </dl>
      </section>

      {/* Add / Edit Medication Panel */}
      {editorMode !== "closed" ? (
        <Card className="border-brand/40 shadow-sm">
          <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border-subtle">
            <div>
              <CardTitle>
                {editorMode === "edit"
                  ? `Edit Medication: ${editingRecord?.medication_name ?? ""}`
                  : "Record a Medication"}
              </CardTitle>
              <CardDescription>
                Fill in as much as you know. Optional dosage, dates, or
                clinician fields can remain blank and be updated later.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={closeEditor}
              aria-label="Close medication form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSaveSubmit} className="space-y-6">
              {duplicateCandidates.length > 0 ? (
                <Alert
                  variant="caution"
                  title="Possible similar medication already recorded"
                >
                  <p>
                    You already have{" "}
                    {duplicateCandidates
                      .map(
                        (item) =>
                          `${item.medication_name} (${formatMedicationStatus(item.status)})`
                      )
                      .join(", ")}
                    . MedPass will never merge entries automatically—continue if
                    this is a new strength, regimen, or separate course.
                  </p>
                </Alert>
              ) : null}

              {/* Group 1: Medication Identity */}
              <div className="space-y-4">
                <h3 className="text-[14px] font-semibold uppercase tracking-wide text-muted">
                  1. Medication Identity
                </h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField
                    id="med-name"
                    label="Medication name"
                    error={formErrors.medicationName}
                  >
                    <Input
                      id="med-name"
                      value={medicationName}
                      onChange={(e) => setMedicationName(e.target.value)}
                      placeholder="e.g. Metformin"
                      maxLength={160}
                      required
                      hasError={Boolean(formErrors.medicationName)}
                    />
                  </FormField>

                  <FormField
                    id="med-generic"
                    label="Generic name"
                    optional
                    error={formErrors.genericName}
                  >
                    <Input
                      id="med-generic"
                      value={genericName}
                      onChange={(e) => setGenericName(e.target.value)}
                      placeholder="e.g. Metformin hydrochloride"
                      maxLength={160}
                      hasError={Boolean(formErrors.genericName)}
                    />
                  </FormField>

                  <FormField
                    id="med-brand"
                    label="Brand name"
                    optional
                    error={formErrors.brandName}
                  >
                    <Input
                      id="med-brand"
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      placeholder="e.g. Glucophage"
                      maxLength={160}
                      hasError={Boolean(formErrors.brandName)}
                    />
                  </FormField>

                  <FormField
                    id="med-category"
                    label="Medication category"
                    error={formErrors.medicationCategory}
                  >
                    <Select
                      id="med-category"
                      value={medicationCategory}
                      onChange={(e) =>
                        setMedicationCategory(
                          e.target.value as MedicationCategory
                        )
                      }
                    >
                      {MEDICATION_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="med-type"
                    label="Medication type"
                    error={formErrors.medicationType}
                  >
                    <Select
                      id="med-type"
                      value={medicationType}
                      onChange={(e) =>
                        setMedicationType(e.target.value as MedicationType)
                      }
                    >
                      {MEDICATION_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="med-source"
                    label="Record source"
                    helperText="Patient-entered records are clearly labeled separately from verified clinician entries."
                    error={formErrors.source}
                  >
                    <Select
                      id="med-source"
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
              </div>

              {/* Group 2: Strength, Dosage & Administration */}
              <div className="space-y-4 border-t border-border-subtle pt-5">
                <h3 className="text-[14px] font-semibold uppercase tracking-wide text-muted">
                  2. Strength, Dosage &amp; Administration
                </h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField
                    id="med-strength"
                    label="Strength"
                    optional
                    error={formErrors.strength}
                  >
                    <Input
                      id="med-strength"
                      value={strength}
                      onChange={(e) => setStrength(e.target.value)}
                      placeholder="e.g. 500 or 875/125"
                      maxLength={40}
                      hasError={Boolean(formErrors.strength)}
                    />
                  </FormField>

                  <FormField
                    id="med-strength-unit"
                    label="Strength unit"
                    optional
                    error={formErrors.strengthUnit}
                  >
                    <Input
                      id="med-strength-unit"
                      list="med-strength-units-list"
                      value={strengthUnit}
                      onChange={(e) => setStrengthUnit(e.target.value)}
                      placeholder="e.g. mg, mcg, mL"
                      maxLength={40}
                      hasError={Boolean(formErrors.strengthUnit)}
                    />
                    <datalist id="med-strength-units-list">
                      {STRENGTH_UNIT_SUGGESTIONS.map((unit) => (
                        <option key={unit} value={unit} />
                      ))}
                    </datalist>
                  </FormField>

                  <FormField
                    id="med-dosage-amount"
                    label="Dosage amount"
                    optional
                    error={formErrors.dosageAmount}
                  >
                    <Input
                      id="med-dosage-amount"
                      value={dosageAmount}
                      onChange={(e) => setDosageAmount(e.target.value)}
                      placeholder="e.g. 1 or 2"
                      maxLength={40}
                      hasError={Boolean(formErrors.dosageAmount)}
                    />
                  </FormField>

                  <FormField
                    id="med-dosage-unit"
                    label="Dosage unit"
                    optional
                    error={formErrors.dosageUnit}
                  >
                    <Input
                      id="med-dosage-unit"
                      list="med-dosage-units-list"
                      value={dosageUnit}
                      onChange={(e) => setDosageUnit(e.target.value)}
                      placeholder="e.g. tablet, capsule"
                      maxLength={40}
                      hasError={Boolean(formErrors.dosageUnit)}
                    />
                    <datalist id="med-dosage-units-list">
                      {DOSAGE_UNIT_SUGGESTIONS.map((unit) => (
                        <option key={unit} value={unit} />
                      ))}
                    </datalist>
                  </FormField>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    id="med-route"
                    label="Route of administration"
                    optional
                    error={formErrors.route}
                  >
                    <Select
                      id="med-route"
                      value={route}
                      onChange={(e) =>
                        setRoute(e.target.value as MedicationRoute | "")
                      }
                    >
                      <option value="">Not specified</option>
                      {MEDICATION_ROUTE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="med-frequency"
                    label="Frequency"
                    optional
                    error={formErrors.frequency}
                  >
                    <Input
                      id="med-frequency"
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value)}
                      placeholder="e.g. Twice daily with meals"
                      maxLength={120}
                      hasError={Boolean(formErrors.frequency)}
                    />
                  </FormField>

                  <FormField
                    id="med-instructions"
                    label="Instructions"
                    optional
                    error={formErrors.instructions}
                  >
                    <Textarea
                      id="med-instructions"
                      rows={2}
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                      placeholder="e.g. Take after breakfast and evening meal"
                      maxLength={500}
                      hasError={Boolean(formErrors.instructions)}
                    />
                  </FormField>

                  <FormField
                    id="med-admin-notes"
                    label="Administration &amp; adherence notes"
                    optional
                    error={
                      formErrors.administrationNotes ?? formErrors.adherenceNotes
                    }
                  >
                    <Textarea
                      id="med-admin-notes"
                      rows={2}
                      value={administrationNotes}
                      onChange={(e) => setAdministrationNotes(e.target.value)}
                      placeholder="Optional administration or tolerability notes"
                      maxLength={1000}
                      hasError={Boolean(formErrors.administrationNotes)}
                    />
                  </FormField>
                </div>

                <FormField
                  id="med-adherence-notes"
                  label="Patient adherence notes"
                  optional
                  error={formErrors.adherenceNotes}
                >
                  <Input
                    id="med-adherence-notes"
                    value={adherenceNotes}
                    onChange={(e) => setAdherenceNotes(e.target.value)}
                    placeholder="e.g. Taken consistently, missed occasional evening doses"
                    maxLength={1000}
                    hasError={Boolean(formErrors.adherenceNotes)}
                  />
                </FormField>
              </div>

              {/* Group 3: Lifecycle Dates & Associations */}
              <div className="space-y-4 border-t border-border-subtle pt-5">
                <h3 className="text-[14px] font-semibold uppercase tracking-wide text-muted">
                  3. Treatment Lifecycle &amp; Clinical Context
                </h3>

                <div className="grid gap-4 sm:grid-cols-3">
                  <FormField
                    id="med-status"
                    label="Treatment status"
                    error={formErrors.status}
                  >
                    <Select
                      id="med-status"
                      value={medStatus}
                      onChange={(e) =>
                        setMedStatus(e.target.value as MedicationStatus)
                      }
                      disabled={
                        editorMode === "edit" &&
                        Boolean(
                          editingRecord &&
                            (editingRecord.status === "completed" ||
                              editingRecord.status === "discontinued")
                        )
                      }
                    >
                      {MEDICATION_STATUS_OPTIONS.filter((opt) =>
                        allowedEditStatuses.includes(opt.value)
                      ).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="med-start-date"
                    label="Start date"
                    optional
                    error={formErrors.startDate}
                  >
                    <Input
                      id="med-start-date"
                      type="date"
                      value={startDate}
                      max={todayIso}
                      onChange={(e) => setStartDate(e.target.value)}
                      hasError={Boolean(formErrors.startDate)}
                    />
                  </FormField>

                  <FormField
                    id="med-end-date"
                    label="End date"
                    optional
                    error={formErrors.endDate}
                  >
                    <Input
                      id="med-end-date"
                      type="date"
                      value={endDate}
                      max={todayIso}
                      onChange={(e) => setEndDate(e.target.value)}
                      hasError={Boolean(formErrors.endDate)}
                    />
                  </FormField>
                </div>

                {medStatus === "discontinued" ||
                medStatus === "completed" ||
                discontinuationReason.length > 0 ? (
                  <FormField
                    id="med-discontinuation-reason"
                    label="Reason for stopping, holding, or modifying"
                    optional
                    error={formErrors.discontinuationReason}
                  >
                    <Input
                      id="med-discontinuation-reason"
                      value={discontinuationReason}
                      onChange={(e) => setDiscontinuationReason(e.target.value)}
                      placeholder="e.g. Completed prescribed course, or switched per physician review"
                      maxLength={500}
                      hasError={Boolean(formErrors.discontinuationReason)}
                    />
                  </FormField>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField
                    id="med-condition"
                    label="Related medical condition"
                    optional
                    error={formErrors.relatedConditionId}
                  >
                    <Select
                      id="med-condition"
                      value={relatedConditionId}
                      onChange={(e) => setRelatedConditionId(e.target.value)}
                      disabled={data.conditions.length === 0}
                    >
                      <option value="">
                        {data.conditions.length > 0
                          ? "None linked"
                          : "No medical conditions recorded"}
                      </option>
                      {data.conditions.map((cond) => (
                        <option key={cond.id} value={cond.id}>
                          {cond.condition_name}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="med-document"
                    label="Supporting medical document"
                    optional
                    error={formErrors.relatedDocumentId}
                  >
                    <Select
                      id="med-document"
                      value={relatedDocumentId}
                      onChange={(e) => setRelatedDocumentId(e.target.value)}
                      disabled={data.documents.length === 0}
                    >
                      <option value="">
                        {data.documents.length > 0
                          ? "None linked"
                          : "No medical documents uploaded"}
                      </option>
                      {data.documents.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.title}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="med-indication"
                    label="Indication / reason prescribed"
                    optional
                    error={formErrors.indication}
                  >
                    <Input
                      id="med-indication"
                      value={indication}
                      onChange={(e) => setIndication(e.target.value)}
                      placeholder="e.g. Blood glucose control"
                      maxLength={240}
                      hasError={Boolean(formErrors.indication)}
                    />
                  </FormField>

                  <FormField
                    id="med-clinician"
                    label="Prescribing clinician"
                    optional
                    error={formErrors.prescribingClinician}
                  >
                    <Input
                      id="med-clinician"
                      value={prescribingClinician}
                      onChange={(e) => setPrescribingClinician(e.target.value)}
                      placeholder="e.g. Dr. Patel"
                      maxLength={160}
                      hasError={Boolean(formErrors.prescribingClinician)}
                    />
                  </FormField>

                  <FormField
                    id="med-org"
                    label="Clinic, hospital, or pharmacy"
                    optional
                    error={formErrors.prescribingOrganization}
                  >
                    <Input
                      id="med-org"
                      value={prescribingOrganization}
                      onChange={(e) =>
                        setPrescribingOrganization(e.target.value)
                      }
                      placeholder="e.g. City Medical Center"
                      maxLength={160}
                      hasError={Boolean(formErrors.prescribingOrganization)}
                    />
                  </FormField>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-subtle pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={closeEditor}
                  disabled={isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={isPending}
                  loadingText={
                    editorMode === "edit"
                      ? "Saving changes..."
                      : "Saving medication..."
                  }
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {editorMode === "edit"
                      ? "Save Changes"
                      : "Save Medication Record"}
                  </span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Search, Filter & Sort Controls */}
      <Card>
        <CardHeader>
          <CardTitle>Search &amp; Filter Medications</CardTitle>
          <CardDescription>
            Filter by medication status, category, or type, or search by name,
            generic name, brand, clinician, or indication.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-4">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                aria-label="Search medications"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search medication, generic, brand, or clinician"
                className="pl-9"
              />
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by treatment status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as
                      | MedicationStatus
                      | "all"
                      | "current"
                      | "historical"
                  )
                }
              >
                <option value="all">All Statuses</option>
                <option value="current">Current Only</option>
                <option value="historical">Historical Only</option>
                {MEDICATION_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by medication category"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(
                    e.target.value as MedicationCategory | "all"
                  )
                }
              >
                <option value="all">All Categories</option>
                {MEDICATION_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by medication type"
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as MedicationType | "all")
                }
              >
                <option value="all">All Types</option>
                {MEDICATION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Sort medications"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as MedicationSortOption)
                }
              >
                <option value="updated_desc">Recently Updated</option>
                <option value="start_date_desc">Start Date (Newest)</option>
                <option value="name_asc">Name (A–Z)</option>
              </Select>
            </div>
          </div>

          {hasActiveFilters ? (
            <div className="flex items-center justify-between text-[13px] text-secondary">
              <span>
                Showing {filteredMedications.length} of{" "}
                {data.medications.length} recorded medications
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearFilters}
              >
                Clear filters
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Main Medication Lists */}
      {data.medications.length === 0 ? (
        <Card>
          <CardContent className="py-8">
            <EmptyState
              icon={<Pill className="h-5 w-5" aria-hidden="true" />}
              title="No medications recorded yet"
              description="Keep track of active prescriptions, over-the-counter medicines, supplements, and past treatment courses in one private MedPass registry."
              action={
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={openAddForm}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Your First Medication</span>
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : filteredMedications.length === 0 ? (
        <Card>
          <CardContent className="py-8">
            <EmptyState
              icon={<Search className="h-5 w-5" aria-hidden="true" />}
              title="No medications match these filters"
              description="Try clearing your search terms or switching back to All Statuses."
              action={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={clearFilters}
                >
                  Show All Medications
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Active & Prescribed Medications */}
          <Card>
            <CardHeader>
              <CardTitle>
                Active Medications ({activeMedications.length})
              </CardTitle>
              <CardDescription>
                Active, prescribed, and modified therapies currently managed in
                your schedule.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {activeMedications.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {activeMedications.map(renderMedicationCard)}
                </ul>
              ) : (
                <EmptyState
                  icon={<Pill className="h-5 w-5" aria-hidden="true" />}
                  title="No active medications match the current view"
                  description="Active, prescribed, or recently modified medications will appear here."
                />
              )}
            </CardContent>
          </Card>

          {/* Paused Medications */}
          <Card>
            <CardHeader>
              <CardTitle>
                Paused Medications ({pausedMedications.length})
              </CardTitle>
              <CardDescription>
                Temporarily held medications preserving prior dosage history so
                they can be resumed later.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {pausedMedications.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {pausedMedications.map(renderMedicationCard)}
                </ul>
              ) : (
                <EmptyState
                  icon={<Pause className="h-5 w-5" aria-hidden="true" />}
                  title="No paused medications"
                  description="Pausing an active medication keeps its history intact without marking it permanently discontinued."
                />
              )}
            </CardContent>
          </Card>

          {/* Completed Medications */}
          <Card>
            <CardHeader>
              <CardTitle>
                Completed Medications ({completedMedications.length})
              </CardTitle>
              <CardDescription>
                Treatment courses finished as planned and preserved for historical
                reference.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {completedMedications.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {completedMedications.map(renderMedicationCard)}
                </ul>
              ) : (
                <EmptyState
                  icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
                  title="No completed medication courses"
                  description="Finished courses appear here once marked Completed."
                />
              )}
            </CardContent>
          </Card>

          {/* Discontinued Medications */}
          <Card>
            <CardHeader>
              <CardTitle>
                Discontinued Medications ({discontinuedMedications.length})
              </CardTitle>
              <CardDescription>
                Medications permanently stopped prior to course completion, along
                with recorded stop dates and reasons.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {discontinuedMedications.length > 0 ? (
                <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {discontinuedMedications.map(renderMedicationCard)}
                </ul>
              ) : (
                <EmptyState
                  icon={<Ban className="h-5 w-5" aria-hidden="true" />}
                  title="No discontinued medications"
                  description="Discontinued medications stay preserved here so past safety and intolerance context is never lost."
                />
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Medication Lifecycle Audit Feed */}
      <RecordAuditHistoryCard
        title="Medications Change &amp; Provenance Log"
        description="Immutable record of medication additions, status changes, edits, and provenance updates."
        items={initialAuditHistory}
      />

      {/* Detail Inspection Modal */}
      {inspectingRecord ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="med-detail-title"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setInspectingId(null);
            }
          }}
        >
          <Card className="w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border-subtle">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle id="med-detail-title">
                    {inspectingRecord.medication_name}
                  </CardTitle>
                  <Badge
                    variant={medicationStatusBadgeVariant(
                      inspectingRecord.status
                    )}
                  >
                    {formatMedicationStatus(inspectingRecord.status)}
                  </Badge>
                  <Badge variant="neutral">
                    {formatMedicationType(inspectingRecord.medication_type)}
                  </Badge>
                </div>
                <CardDescription>
                  {formatMedicationCategory(
                    inspectingRecord.medication_category
                  )}
                  {inspectingRecord.generic_name
                    ? ` • Generic: ${inspectingRecord.generic_name}`
                    : ""}
                  {inspectingRecord.brand_name
                    ? ` • Brand: ${inspectingRecord.brand_name}`
                    : ""}
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setInspectingId(null)}
                aria-label="Close medication details"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </CardHeader>

            <CardContent className="pt-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ProvenanceBadges
                  source={inspectingRecord.source}
                  verificationStatus={inspectingRecord.verification_status}
                  verifiedAt={inspectingRecord.verified_at}
                  verificationNotes={inspectingRecord.verification_notes}
                />
                <Link
                  href={`/portal/reminders?category=medication_refill&medicationId=${encodeURIComponent(
                    inspectingRecord.id
                  )}`}
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Refill Reminder</span>
                </Link>
              </div>

              <dl className="grid gap-3 sm:grid-cols-2 rounded-lg border border-border-subtle bg-subtle/40 p-4 text-[13px]">
                <div>
                  <dt className="text-muted font-medium">Strength &amp; Dosage</dt>
                  <dd className="text-primary mt-0.5">
                    {formatMedicationRegimenSummary({
                      strength: inspectingRecord.strength,
                      strengthUnit: inspectingRecord.strength_unit,
                      dosageAmount: inspectingRecord.dosage_amount,
                      dosageUnit: inspectingRecord.dosage_unit,
                      frequency: inspectingRecord.frequency,
                      route: inspectingRecord.route,
                    }) ?? "Not specified"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Route</dt>
                  <dd className="text-primary mt-0.5">
                    {formatMedicationRoute(inspectingRecord.route) ??
                      "Not specified"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Start Date</dt>
                  <dd className="text-primary mt-0.5 tabular-nums">
                    {inspectingRecord.start_date
                      ? formatDateValue(inspectingRecord.start_date)
                      : "Not provided"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">End Date</dt>
                  <dd className="text-primary mt-0.5 tabular-nums">
                    {inspectingRecord.end_date
                      ? formatDateValue(inspectingRecord.end_date)
                      : "Ongoing / not specified"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">
                    Prescribing Clinician
                  </dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.prescribing_clinician ?? "Not recorded"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">
                    Clinic / Organization
                  </dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.prescribing_organization ?? "Not recorded"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted font-medium">
                    Indication / Reason Prescribed
                  </dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.indication ?? "Not recorded"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted font-medium">Instructions</dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.instructions ?? "None recorded"}
                  </dd>
                </div>
                {inspectingRecord.administration_notes ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted font-medium">
                      Administration Notes
                    </dt>
                    <dd className="text-primary mt-0.5">
                      {inspectingRecord.administration_notes}
                    </dd>
                  </div>
                ) : null}
                {inspectingRecord.adherence_notes ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted font-medium">Adherence Notes</dt>
                    <dd className="text-primary mt-0.5">
                      {inspectingRecord.adherence_notes}
                    </dd>
                  </div>
                ) : null}
                {inspectingRecord.discontinuation_reason ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted font-medium">
                      Discontinuation / Stop Reason
                    </dt>
                    <dd className="text-primary mt-0.5">
                      {inspectingRecord.discontinuation_reason}
                    </dd>
                  </div>
                ) : null}
              </dl>

              {/* Related Medical Condition */}
              {inspectingRecord.related_condition_id ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle p-3.5 text-[13px]">
                  <div>
                    <p className="text-[12px] uppercase tracking-wide font-medium text-muted">
                      Associated Condition
                    </p>
                    <p className="font-medium text-primary mt-0.5">
                      {conditionById.get(inspectingRecord.related_condition_id)
                        ?.condition_name ?? "Linked medical condition"}
                    </p>
                  </div>
                  <Link
                    href={`/portal/medical-history?conditionId=${encodeURIComponent(inspectingRecord.related_condition_id)}`}
                    className={buttonStyles({ variant: "ghost", size: "sm" })}
                  >
                    <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>View Condition</span>
                  </Link>
                </div>
              ) : null}

              {/* Originating & Linked Encounters */}
              <div className="rounded-lg border border-border-subtle p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-[14px] font-semibold text-primary">
                      Originating Encounter &amp; Visit Medication Events (
                      {inspectingEncounterEvents.length})
                    </h4>
                    <p className="text-[12px] text-secondary">
                      Encounters that introduced or recorded medication actions.
                    </p>
                  </div>
                  <Link
                    href="/portal/encounters"
                    className={buttonStyles({ variant: "ghost", size: "sm" })}
                  >
                    <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Encounters</span>
                  </Link>
                </div>

                {inspectingOriginatingEncounter ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-blue-accent bg-light-blue/35 px-3.5 py-2.5 text-[13px]">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="info">Originating Encounter</Badge>
                        <Badge
                          variant={encounterStatusBadgeVariant(
                            inspectingOriginatingEncounter.encounter.status
                          )}
                        >
                          {formatEncounterStatus(
                            inspectingOriginatingEncounter.encounter.status
                          )}
                        </Badge>
                      </div>
                      <p className="font-semibold text-primary truncate">
                        {inspectingOriginatingEncounter.encounter.title}
                      </p>
                      <p className="text-[12px] text-secondary tabular-nums">
                        {formatEncounterType(
                          inspectingOriginatingEncounter.encounter.encounter_type
                        )}{" "}
                        •{" "}
                        {formatDateValue(
                          inspectingOriginatingEncounter.encounter.encounter_date
                        )}
                        {inspectingOriginatingEncounter.encounter.clinician_name
                          ? ` • ${inspectingOriginatingEncounter.encounter.clinician_name}`
                          : ""}
                      </p>
                    </div>
                    <Link
                      href={`/portal/encounters?encounterId=${encodeURIComponent(inspectingOriginatingEncounter.encounter.id)}`}
                      className={buttonStyles({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      <span>View Encounter</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ) : (
                  <p className="text-[13px] text-muted">
                    No encounter is associated with this medication yet. To link
                    it to a clinical visit, log a medication event inside{" "}
                    <Link
                      href="/portal/encounters"
                      className="font-medium text-brand hover:underline"
                    >
                      Visit Records
                    </Link>
                    .
                  </p>
                )}

                {inspectingEncounterEvents.length > 0 ? (
                  <>
                    <div className="flex items-start gap-2 rounded-lg border border-border-subtle bg-subtle/50 px-3 py-2 text-[12px] text-secondary">
                      <Info
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand"
                        aria-hidden="true"
                      />
                      <span>
                        Encounter medication events are append-only visit
                        records and do not automatically modify your active
                        managed medication schedule above.
                      </span>
                    </div>
                    <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                      {inspectingEncounterEvents.map((item) => {
                        const evt = item.event;
                        const enc = data.encountersById[evt.encounter_id];
                        return (
                          <li
                            key={evt.id}
                            className={`px-3.5 py-3 space-y-1 text-[13px] ${
                              item.isSuperseded || item.isRetracted
                                ? "bg-subtle/60 opacity-85"
                                : ""
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant={encounterMedicationChangeBadgeVariant(
                                    evt.change_type
                                  )}
                                >
                                  {formatEncounterMedicationChangeType(
                                    evt.change_type
                                  )}
                                </Badge>
                                {item.isSuperseded ? (
                                  <Badge variant="neutral">Superseded</Badge>
                                ) : null}
                                {item.isRetracted &&
                                evt.change_type !== "entered_in_error" ? (
                                  <Badge variant="error">Retracted</Badge>
                                ) : null}
                                {item.isEffectiveActive ? (
                                  <Badge variant="verified">
                                    Current Visit Event
                                  </Badge>
                                ) : null}
                              </div>
                              {enc ? (
                                <Link
                                  href={`/portal/encounters?encounterId=${encodeURIComponent(enc.id)}`}
                                  className="text-[12px] font-medium text-brand hover:underline"
                                >
                                  {enc.title}
                                </Link>
                              ) : null}
                            </div>
                            <p className="text-[12px] text-secondary tabular-nums">
                              {formatDateValue(evt.event_at, true)} (Seq #
                              {evt.event_sequence})
                              {evt.dosage_snapshot
                                ? ` • ${evt.dosage_snapshot}`
                                : ""}
                              {evt.frequency_snapshot
                                ? ` • ${evt.frequency_snapshot}`
                                : ""}
                              {evt.route_snapshot
                                ? ` • ${evt.route_snapshot}`
                                : ""}
                              {evt.status_snapshot
                                ? ` • Status: ${formatMedicationStatus(
                                    evt.status_snapshot
                                  )}`
                                : ""}
                            </p>
                            {evt.change_notes ? (
                              <p className="text-[12px] text-secondary">
                                {evt.change_notes}
                              </p>
                            ) : null}
                            <ProvenanceBadges
                              source={evt.source}
                              verificationStatus={evt.verification_status}
                              verifiedAt={evt.verified_at}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : null}
              </div>

              {/* Linked Medical Documents */}
              <div className="rounded-lg border border-border-subtle p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-[14px] font-semibold text-primary">
                      Supporting Prescriptions &amp; Documents (
                      {linkedDocumentsForInspecting.length})
                    </h4>
                    <p className="text-[12px] text-secondary">
                      Prescriptions, medication lists, or clinical notes linked
                      to this medication.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/portal/documents?medicationId=${encodeURIComponent(inspectingRecord.id)}#upload-document-section`}
                      className={buttonStyles({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      <UploadCloud
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                      <span>Upload Prescription</span>
                    </Link>
                    <Link
                      href="/portal/documents"
                      className={buttonStyles({ variant: "ghost", size: "sm" })}
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Vault</span>
                    </Link>
                  </div>
                </div>

                {linkedDocumentsForInspecting.length > 0 ? (
                  <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-subtle/35">
                    {linkedDocumentsForInspecting.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-[13px]"
                      >
                        <div className="min-w-0">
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/portal/documents?documentId=${encodeURIComponent(doc.id)}`}
                            className={buttonStyles({
                              variant: "secondary",
                              size: "sm",
                            })}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>View</span>
                          </Link>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isPending}
                            onClick={() =>
                              handleUnlinkDocument(doc.id, doc.title)
                            }
                          >
                            <Link2Off
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Remove Link</span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">
                    No prescriptions or supporting documents are attached to this
                    medication yet.
                  </p>
                )}

                {unlinkedDocumentsForInspecting.length > 0 ? (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                    <Select
                      aria-label="Select document to associate with this medication"
                      value={docToLinkId}
                      onChange={(e) => setDocToLinkId(e.target.value)}
                      className="sm:max-w-sm"
                    >
                      <option value="">Select a document to attach...</option>
                      {unlinkedDocumentsForInspecting.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.title} ({formatDocumentCategory(doc.category)})
                        </option>
                      ))}
                    </Select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={!docToLinkId || isPending}
                      onClick={handleLinkDocument}
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Link Document</span>
                    </Button>
                  </div>
                ) : null}
              </div>

              {/* Prescription & Dosage History */}
              <div className="rounded-lg border border-border-subtle p-4 space-y-3">
                <div>
                  <h4 className="text-[14px] font-semibold text-primary">
                    Prescription &amp; Dosage History
                  </h4>
                  <p className="text-[12px] text-secondary">
                    Previous and updated strength, dosage, frequency, route,
                    prescriber, dates, and lifecycle status snapshots preserved
                    chronologically.
                  </p>
                </div>

                {isLoadingRecordAudit ? (
                  <p className="text-[13px] text-secondary">
                    Loading prescription and dosage history...
                  </p>
                ) : inspectingAuditError ? (
                  <Alert variant="caution" title="Dosage history unavailable">
                    {inspectingAuditError}
                  </Alert>
                ) : inspectingRegimenHistory.length > 0 ? (
                  <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                    {inspectingRegimenHistory.map((change, idx) => (
                      <li
                        key={`${change.occurredAt}-${idx}`}
                        className="px-3.5 py-3 space-y-1.5 text-[13px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-primary">
                            {change.changeSummary}
                          </span>
                          <span className="text-[12px] text-muted tabular-nums">
                            {formatDateValue(change.occurredAt, true)}
                          </span>
                        </div>
                        {change.fieldsChanged.length > 0 ? (
                          <div className="grid gap-1 text-[12px] text-secondary">
                            {change.fieldsChanged.map((field) => (
                              <p key={field.label}>
                                <span className="font-medium text-primary">
                                  {field.label}:
                                </span>{" "}
                                {field.previousValue ? (
                                  <>
                                    <span className="line-through text-muted">
                                      {field.previousValue}
                                    </span>{" "}
                                    →{" "}
                                    <span>
                                      {field.newValue ?? "Cleared"}
                                    </span>
                                  </>
                                ) : (
                                  <span>{field.newValue}</span>
                                )}
                              </p>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">
                    No dosage or prescription edits recorded for this entry yet.
                  </p>
                )}
              </div>

              {/* Per-medication lifecycle audit history */}
              <div className="space-y-2">
                {isLoadingRecordAudit ? (
                  <p className="text-[13px] text-secondary">
                    Loading medication lifecycle history...
                  </p>
                ) : inspectingAuditError ? (
                  <Alert variant="caution" title="Lifecycle history unavailable">
                    {inspectingAuditError}
                  </Alert>
                ) : (
                  <RecordAuditHistoryCard
                    title="Full Medication Audit Trail"
                    description="Database-recorded additions, dosage or instruction edits, and status transitions for this medication."
                    items={inspectingAuditItems}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4">
                <div className="flex items-center gap-2 text-[12px] text-muted tabular-nums">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Last updated{" "}
                    {formatDateValue(inspectingRecord.updated_at, true)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {inspectingRecord.status !== "completed" &&
                  inspectingRecord.status !== "discontinued" ? (
                    <>
                      {inspectingRecord.status === "on_hold" ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openStatusModal(inspectingRecord, "active")
                          }
                        >
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Resume</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openStatusModal(inspectingRecord, "on_hold")
                          }
                        >
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Pause</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          openStatusModal(inspectingRecord, "completed")
                        }
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        <span>Complete</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          openStatusModal(inspectingRecord, "discontinued")
                        }
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Discontinue</span>
                      </Button>
                    </>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditForm(inspectingRecord)}
                  >
                    Edit Details
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => setInspectingId(null)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Lifecycle Transition Confirmation Modal */}
      {statusModalRecord ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="med-status-modal-title"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !isPending) {
              setStatusModalRecord(null);
            }
          }}
        >
          <Card className="w-full max-w-lg shadow-xl">
            <CardHeader className="border-b border-border-subtle">
              <CardTitle id="med-status-modal-title">
                {nextStatusValue === "on_hold"
                  ? `Pause Medication: ${statusModalRecord.medication_name}`
                  : statusModalRecord.status === "on_hold" &&
                      nextStatusValue === "active"
                    ? `Resume Medication: ${statusModalRecord.medication_name}`
                    : nextStatusValue === "completed"
                      ? `Complete Medication Course: ${statusModalRecord.medication_name}`
                      : nextStatusValue === "discontinued"
                        ? `Discontinue Medication: ${statusModalRecord.medication_name}`
                        : `Update Medication Status: ${statusModalRecord.medication_name}`}
              </CardTitle>
              <CardDescription>
                Current status:{" "}
                {formatMedicationStatus(statusModalRecord.status)}. Status
                changes are recorded chronologically with provenance preserved.
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-5">
              <form onSubmit={handleConfirmStatusChange} className="space-y-4">
                <FormField id="modal-next-status" label="New treatment status">
                  <Select
                    id="modal-next-status"
                    value={nextStatusValue}
                    onChange={(e) =>
                      setNextStatusValue(e.target.value as MedicationStatus)
                    }
                    disabled={isPending}
                  >
                    {MEDICATION_STATUS_OPTIONS.filter((opt) =>
                      getAllowedMedicationNextStatuses(
                        statusModalRecord.status
                      ).includes(opt.value)
                    ).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                {nextStatusValue === "on_hold" ? (
                  <Alert variant="info" title="What pausing does">
                    Pausing places this medication in Paused Medications without
                    setting a permanent end date or deleting your prior dosage
                    history. You can resume it at any time.
                  </Alert>
                ) : null}

                {statusModalRecord.status === "on_hold" &&
                nextStatusValue === "active" ? (
                  <Alert variant="verified" title="Resuming paused therapy">
                    Resuming restores this medication to Active Medications while
                    keeping your previous pause record intact in adherence and
                    audit history.
                  </Alert>
                ) : null}

                {nextStatusValue === "completed" ||
                nextStatusValue === "discontinued" ? (
                  <Alert
                    variant="caution"
                    title={
                      nextStatusValue === "completed"
                        ? "Confirm completing this medication course"
                        : "Confirm discontinuing this medication"
                    }
                  >
                    Completed and discontinued entries move to historical
                    sections and remain locked against reopening so your past
                    treatment history stays accurate. If restarted later, record
                    a new entry.
                  </Alert>
                ) : null}

                <FormField
                  id="modal-end-date"
                  label={
                    nextStatusValue === "on_hold"
                      ? "Pause date"
                      : statusModalRecord.status === "on_hold" &&
                          nextStatusValue === "active"
                        ? "Resume date"
                        : nextStatusValue === "completed"
                          ? "Completion date"
                          : nextStatusValue === "discontinued"
                            ? "Discontinuation date"
                            : "Effective date"
                  }
                  optional
                >
                  <Input
                    id="modal-end-date"
                    type="date"
                    max={todayIso}
                    min={statusModalRecord.start_date ?? undefined}
                    value={statusEndDate}
                    onChange={(e) => setStatusEndDate(e.target.value)}
                    disabled={isPending}
                  />
                </FormField>

                <FormField
                  id="modal-stop-reason"
                  label={
                    nextStatusValue === "on_hold"
                      ? "Reason for pause"
                      : statusModalRecord.status === "on_hold" &&
                          nextStatusValue === "active"
                        ? "Note for resuming"
                        : nextStatusValue === "discontinued"
                          ? "Reason for discontinuation"
                          : "Reason or clinical note"
                  }
                  optional
                >
                  <Textarea
                    id="modal-stop-reason"
                    rows={2}
                    maxLength={500}
                    value={statusStopReason}
                    onChange={(e) => setStatusStopReason(e.target.value)}
                    placeholder="e.g. Course finished as planned, or paused on clinician advice"
                    disabled={isPending}
                  />
                </FormField>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isPending}
                    onClick={() => setStatusModalRecord(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={isPending}
                    loadingText="Updating status..."
                  >
                    Confirm Status Update
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Permanent Removal Confirmation Modal */}
      {confirmDeleteRecord ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="med-delete-modal-title"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !isPending) {
              setConfirmDeleteRecord(null);
            }
          }}
        >
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader className="border-b border-border-subtle">
              <CardTitle id="med-delete-modal-title">
                Remove this medication record?
              </CardTitle>
              <CardDescription>
                {confirmDeleteRecord.medication_name}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <p className="text-[14px] text-secondary leading-relaxed">
                If you simply stopped taking a medication, update its status to{" "}
                <strong className="font-medium text-primary">Completed</strong>{" "}
                or{" "}
                <strong className="font-medium text-primary">
                  Discontinued
                </strong>{" "}
                instead of deleting it so your historical treatment record is
                preserved. Removing this record deletes it permanently.
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => setConfirmDeleteRecord(null)}
                >
                  Cancel
                </Button>
                {confirmDeleteRecord.status !== "completed" &&
                confirmDeleteRecord.status !== "discontinued" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isPending}
                    onClick={() => {
                      const target = confirmDeleteRecord;
                      setConfirmDeleteRecord(null);
                      openStatusModal(target, "discontinued");
                    }}
                  >
                    Mark Discontinued Instead
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  loading={isPending}
                  loadingText="Removing..."
                  onClick={handleConfirmDelete}
                >
                  Permanently Remove
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
