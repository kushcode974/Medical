"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  Archive,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileText,
  FlaskConical,
  History,
  Info,
  Link2,
  Link2Off,
  MapPin,
  Pill,
  Plus,
  RotateCcw,
  ShieldAlert,
  Stethoscope,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  getDocumentDownloadUrlAction,
  getDocumentPreviewUrlAction,
  updateDocumentAssociationAction,
} from "@/app/(portal)/portal/documents/actions";
import {
  archiveEncounterAction,
  correctEncounterMedicationEventAction,
  createEncounterMedicationEventAction,
  deleteUnlinkedEncounterAction,
  linkConditionToEncounterAction,
  loadEncounterAuditHistoryAction,
  markEncounterEnteredInErrorAction,
  restoreArchivedEncounterAction,
  unlinkConditionFromEncounterAction,
  updateEncounterConditionLinkAction,
  type EncounterActionState,
} from "@/app/(portal)/portal/encounters/actions";
import { DocumentPreviewModal } from "@/components/features/documents/DocumentPreviewModal";
import {
  mapLibraryActionError,
  type MappedLibraryError,
} from "@/components/features/documents/library-state";
import {
  Alert,
  Badge,
  Button,
  buttonStyles,
  FormField,
  Input,
  ProvenanceBadges,
  RecordAuditHistoryCard,
  RecordTrustDetailsPanel,
  Select,
  Spinner,
  Textarea,
} from "@/components/ui";
import {
  encounterMedicationChangeBadgeVariant,
  encounterStatusBadgeVariant,
  formatDateValue,
  formatDocumentCategory,
  formatEncounterConditionRelationship,
  formatEncounterMedicationChangeType,
  formatEncounterStatus,
  formatEncounterType,
  formatFileSize,
  formatLabAbnormalFlag,
  formatLabQualitativeValue,
  formatLabTestCategory,
  formatMeasurementType,
  formatMeasurementValueDisplay,
  formatMedicationStatus,
  labAbnormalFlagBadgeVariant,
} from "@/lib/utils/format";
import {
  ENCOUNTER_CONDITION_RELATIONSHIP_OPTIONS,
  ENCOUNTER_MEDICATION_CHANGE_OPTIONS,
  ENCOUNTER_MEDICATION_STATUS_SNAPSHOTS,
} from "@/lib/validations/encounters";
import {
  resolveEncounterMedicationEventStates,
  type EncounterConditionOption,
  type EncounterMedicationOption,
} from "@/services/encounters.service";
import type {
  MedicalDocumentSummary,
  SignedDocumentAccess,
} from "@/services/medical-documents.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import {
  buildRecordTrustInspection,
} from "@/services/verification-trust.service";
import type {
  MedicalEncounterConditionRow,
  MedicalEncounterMedicationRow,
  MedicalEncounterRow,
  PatientLaboratoryResultRow,
  PatientMeasurementRow,
} from "@/types/database";

interface EncounterDetailModalProps {
  encounter: MedicalEncounterRow;
  conditionLinks: MedicalEncounterConditionRow[];
  medicationEvents: MedicalEncounterMedicationRow[];
  linkedDocuments: MedicalDocumentSummary[];
  linkedMeasurements?: PatientMeasurementRow[];
  linkedLabResults?: PatientLaboratoryResultRow[];
  allConditions: EncounterConditionOption[];
  allMedications: EncounterMedicationOption[];
  allDocuments: MedicalDocumentSummary[];
  onClose: () => void;
  onEdit: () => void;
  onMutated: (message: string, closeModal?: boolean) => void;
}

type ConfirmLifecycleAction = "archive" | "entered_in_error" | "delete" | null;

export function EncounterDetailModal({
  encounter,
  conditionLinks,
  medicationEvents,
  linkedDocuments,
  linkedMeasurements = [],
  linkedLabResults = [],
  allConditions,
  allMedications,
  allDocuments,
  onClose,
  onEdit,
  onMutated,
}: EncounterDetailModalProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] =
    useState<ConfirmLifecycleAction>(null);
  const [isWorking, setIsWorking] = useState(false);

  // Condition link form & inline edit state
  const [showConditionForm, setShowConditionForm] = useState(false);
  const [selectedConditionId, setSelectedConditionId] = useState("");
  const [relationshipType, setRelationshipType] = useState("addressed");
  const [conditionNotes, setConditionNotes] = useState("");
  const [editingConditionLinkId, setEditingConditionLinkId] = useState<
    string | null
  >(null);
  const [editRelationshipType, setEditRelationshipType] =
    useState("addressed");
  const [editConditionNotes, setEditConditionNotes] = useState("");

  // Per-encounter audit history state
  const auditRequestKey = `${encounter.id}:${encounter.updated_at}:${conditionLinks.length}:${medicationEvents.length}:${linkedDocuments.length}`;
  const [auditState, setAuditState] = useState<{
    key: string | null;
    items: PatientAuditHistoryItem[];
    error: string | null;
  }>({
    key: null,
    items: [],
    error: null,
  });
  const isLoadingAudit = auditState.key !== auditRequestKey;
  const encounterAuditItems = auditState.items;
  const auditError = isLoadingAudit ? null : auditState.error;

  // Linked document preview & download state
  const [previewDoc, setPreviewDoc] = useState<MedicalDocumentSummary | null>(
    null
  );
  const [previewAccess, setPreviewAccess] =
    useState<SignedDocumentAccess | null>(null);
  const [previewRemainingSeconds, setPreviewRemainingSeconds] = useState<
    number | null
  >(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewImageError, setPreviewImageError] = useState(false);
  const [previewError, setPreviewError] = useState<MappedLibraryError | null>(
    null
  );
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const previewExpired =
    previewRemainingSeconds !== null && previewRemainingSeconds <= 0;

  // Medication event creation state
  const [showMedEventForm, setShowMedEventForm] = useState(false);
  const [selectedMedicationId, setSelectedMedicationId] = useState("");
  const [changeType, setChangeType] = useState("reviewed");
  const [dosageSnapshot, setDosageSnapshot] = useState("");
  const [frequencySnapshot, setFrequencySnapshot] = useState("");
  const [routeSnapshot, setRouteSnapshot] = useState("");
  const [statusSnapshot, setStatusSnapshot] = useState("");
  const [eventAtInput, setEventAtInput] = useState(() =>
    encounter.encounter_date
      ? `${encounter.encounter_date}T12:00`
      : new Date().toISOString().slice(0, 16)
  );
  const [medChangeNotes, setMedChangeNotes] = useState("");
  const [showSupersededHistory, setShowSupersededHistory] = useState(true);

  // Medication correction / error modal state
  const [correctingEvent, setCorrectingEvent] =
    useState<MedicalEncounterMedicationRow | null>(null);
  const [correctionKind, setCorrectionKind] = useState<
    "corrected" | "entered_in_error"
  >("corrected");
  const [corrDosage, setCorrDosage] = useState("");
  const [corrFrequency, setCorrFrequency] = useState("");
  const [corrRoute, setCorrRoute] = useState("");
  const [corrStatus, setCorrStatus] = useState("");
  const [corrNotes, setCorrNotes] = useState("");

  // Document link state
  const [selectedDocumentId, setSelectedDocumentId] = useState("");

  const isLockedError = encounter.status === "entered_in_error";
  const isArchived = encounter.status === "archived";
  const canDeleteUnlinked =
    conditionLinks.length === 0 &&
    medicationEvents.length === 0 &&
    linkedDocuments.length === 0;

  useEffect(() => {
    let active = true;

    loadEncounterAuditHistoryAction(encounter.id)
      .then((res) => {
        if (!active) return;
        if (res.status === "success") {
          setAuditState({
            key: auditRequestKey,
            items: res.items,
            error: null,
          });
        } else {
          setAuditState({
            key: auditRequestKey,
            items: [],
            error:
              res.message ?? "Unable to load audit history for this encounter.",
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setAuditState({
          key: auditRequestKey,
          items: [],
          error: "Unable to load audit history for this encounter.",
        });
      });

    return () => {
      active = false;
    };
  }, [encounter.id, auditRequestKey]);

  useEffect(() => {
    if (!previewAccess) {
      return;
    }
    const timer = window.setInterval(() => {
      setPreviewRemainingSeconds((prev) =>
        prev === null ? null : Math.max(0, prev - 1)
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [previewAccess]);

  const conditionById = useMemo(() => {
    const map = new Map<string, EncounterConditionOption>();
    for (const c of allConditions) {
      map.set(c.id, c);
    }
    return map;
  }, [allConditions]);

  const medicationById = useMemo(() => {
    const map = new Map<string, EncounterMedicationOption>();
    for (const m of allMedications) {
      map.set(m.id, m);
    }
    return map;
  }, [allMedications]);

  const medEventById = useMemo(() => {
    const map = new Map<string, MedicalEncounterMedicationRow>();
    for (const evt of medicationEvents) {
      map.set(evt.id, evt);
    }
    return map;
  }, [medicationEvents]);

  const availableConditionsToLink = useMemo(() => {
    const linkedSet = new Set(conditionLinks.map((l) => l.condition_id));
    return allConditions.filter((c) => !linkedSet.has(c.id));
  }, [allConditions, conditionLinks]);

  const availableDocsToLink = useMemo(() => {
    return allDocuments.filter((d) => d.related_encounter_id !== encounter.id);
  }, [allDocuments, encounter.id]);

  const annotatedMedEvents = useMemo(
    () => resolveEncounterMedicationEventStates(medicationEvents),
    [medicationEvents]
  );

  const visibleMedEvents = useMemo(() => {
    if (showSupersededHistory) {
      return annotatedMedEvents;
    }
    return annotatedMedEvents.filter((item) => item.isEffectiveActive);
  }, [annotatedMedEvents, showSupersededHistory]);

  async function runLifecycleAction(
    fn: () => Promise<EncounterActionState>,
    closeOnDone: boolean
  ) {
    if (isWorking) return;
    setActionError(null);
    setIsWorking(true);
    try {
      const res = await fn();
      setIsWorking(false);
      if (res.status !== "success") {
        setActionError(res.message ?? "Action could not be completed.");
        return;
      }
      setConfirmAction(null);
      onMutated(res.message ?? "Encounter updated.", closeOnDone);
    } catch {
      setIsWorking(false);
      setActionError("Unable to complete this action right now.");
    }
  }

  async function handleLinkCondition(e: FormEvent) {
    e.preventDefault();
    if (!selectedConditionId || isWorking) return;
    setActionError(null);
    setIsWorking(true);
    const payload = new FormData();
    payload.set("encounterId", encounter.id);
    payload.set("conditionId", selectedConditionId);
    payload.set("relationshipType", relationshipType);
    payload.set("clinicalNotes", conditionNotes);
    try {
      const res = await linkConditionToEncounterAction(payload);
      setIsWorking(false);
      if (res.status !== "success") {
        setActionError(res.message ?? "Unable to link medical condition.");
        return;
      }
      setSelectedConditionId("");
      setConditionNotes("");
      setShowConditionForm(false);
      onMutated(res.message ?? "Condition linked to encounter.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to link medical condition.");
    }
  }

  async function handleUnlinkCondition(linkId: string) {
    if (isWorking) return;
    setActionError(null);
    setIsWorking(true);
    try {
      const res = await unlinkConditionFromEncounterAction(linkId);
      setIsWorking(false);
      if (res.status !== "success") {
        setActionError(res.message ?? "Unable to unlink condition.");
        return;
      }
      if (editingConditionLinkId === linkId) {
        setEditingConditionLinkId(null);
      }
      onMutated(res.message ?? "Condition unlinked from encounter.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to unlink condition.");
    }
  }

  function handleStartEditCondition(link: MedicalEncounterConditionRow) {
    setEditingConditionLinkId(link.id);
    setEditRelationshipType(link.relationship_type);
    setEditConditionNotes(link.clinical_notes ?? "");
    setActionError(null);
  }

  async function handleSaveConditionEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingConditionLinkId || isWorking) return;
    setActionError(null);
    setIsWorking(true);
    const payload = new FormData();
    payload.set("relationshipType", editRelationshipType);
    payload.set("clinicalNotes", editConditionNotes);
    try {
      const res = await updateEncounterConditionLinkAction(
        editingConditionLinkId,
        payload
      );
      setIsWorking(false);
      if (res.status !== "success") {
        setActionError(res.message ?? "Unable to update condition link.");
        return;
      }
      setEditingConditionLinkId(null);
      onMutated(res.message ?? "Condition link details updated.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to update condition link.");
    }
  }

  async function handleCreateMedEvent(e: FormEvent) {
    e.preventDefault();
    if (!selectedMedicationId || isWorking) return;
    setActionError(null);
    setIsWorking(true);

    const parsedDate = Date.parse(eventAtInput);
    const isoEventAt = Number.isNaN(parsedDate)
      ? new Date().toISOString()
      : new Date(parsedDate).toISOString();

    const payload = new FormData();
    payload.set("encounterId", encounter.id);
    payload.set("medicationId", selectedMedicationId);
    payload.set("changeType", changeType);
    payload.set("dosageSnapshot", dosageSnapshot);
    payload.set("frequencySnapshot", frequencySnapshot);
    payload.set("routeSnapshot", routeSnapshot);
    payload.set("statusSnapshot", statusSnapshot);
    payload.set("eventAt", isoEventAt);
    payload.set("changeNotes", medChangeNotes);

    try {
      const res = await createEncounterMedicationEventAction(payload);
      setIsWorking(false);
      if (res.status !== "success") {
        setActionError(res.message ?? "Unable to record medication event.");
        return;
      }
      setSelectedMedicationId("");
      setDosageSnapshot("");
      setFrequencySnapshot("");
      setRouteSnapshot("");
      setStatusSnapshot("");
      setMedChangeNotes("");
      setShowMedEventForm(false);
      onMutated(res.message ?? "Medication lifecycle event recorded.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to record medication event.");
    }
  }

  function openCorrectionDrawer(evt: MedicalEncounterMedicationRow) {
    setCorrectingEvent(evt);
    setCorrectionKind("corrected");
    setCorrDosage(evt.dosage_snapshot ?? "");
    setCorrFrequency(evt.frequency_snapshot ?? "");
    setCorrRoute(evt.route_snapshot ?? "");
    setCorrStatus(evt.status_snapshot ?? "");
    setCorrNotes("");
    setActionError(null);
  }

  async function handleSubmitCorrection(e: FormEvent) {
    e.preventDefault();
    if (!correctingEvent || isWorking) return;
    setActionError(null);
    setIsWorking(true);

    const payload = new FormData();
    payload.set("encounterId", encounter.id);
    payload.set("medicationId", correctingEvent.medication_id);
    payload.set("supersedesEventId", correctingEvent.id);
    payload.set("correctionKind", correctionKind);
    payload.set("dosageSnapshot", corrDosage);
    payload.set("frequencySnapshot", corrFrequency);
    payload.set("routeSnapshot", corrRoute);
    payload.set("statusSnapshot", corrStatus);
    payload.set("changeNotes", corrNotes);

    try {
      const res = await correctEncounterMedicationEventAction(payload);
      setIsWorking(false);
      if (res.status !== "success") {
        setActionError(res.message ?? "Unable to record correction.");
        return;
      }
      setCorrectingEvent(null);
      setCorrNotes("");
      onMutated(res.message ?? "Medication event correction saved.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to record correction.");
    }
  }

  async function handleAttachDocument(e: FormEvent) {
    e.preventDefault();
    if (!selectedDocumentId || isWorking) return;
    setActionError(null);
    setIsWorking(true);
    try {
      const res = await updateDocumentAssociationAction(
        selectedDocumentId,
        "encounter",
        encounter.id
      );
      setIsWorking(false);
      if (!res.ok) {
        setActionError(res.error.message);
        return;
      }
      setSelectedDocumentId("");
      onMutated("Medical document linked to this encounter.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to link medical document.");
    }
  }

  async function handleDetachDocument(documentId: string) {
    if (isWorking) return;
    setActionError(null);
    setIsWorking(true);
    try {
      const res = await updateDocumentAssociationAction(
        documentId,
        "encounter",
        null
      );
      setIsWorking(false);
      if (!res.ok) {
        setActionError(res.error.message);
        return;
      }
      onMutated("Medical document unlinked from this encounter.");
    } catch {
      setIsWorking(false);
      setActionError("Unable to unlink medical document.");
    }
  }

  async function requestPreviewForDocument(doc: MedicalDocumentSummary) {
    setPreviewDoc(doc);
    setPreviewAccess(null);
    setPreviewRemainingSeconds(null);
    setPreviewImageError(false);
    setPreviewError(null);
    setIsLoadingPreview(true);
    try {
      const result = await getDocumentPreviewUrlAction(doc.id);
      if (!result.ok) {
        setPreviewError(
          mapLibraryActionError({
            code: result.error.code,
            message: result.error.message,
          })
        );
        return;
      }
      setPreviewAccess(result.data);
      setPreviewRemainingSeconds(result.data.expiresInSeconds);
    } catch {
      setPreviewError(mapLibraryActionError({}));
    } finally {
      setIsLoadingPreview(false);
    }
  }

  async function handleDownloadDocument(doc: MedicalDocumentSummary) {
    if (downloadingDocId === doc.id) return;
    setDownloadingDocId(doc.id);
    setActionError(null);
    try {
      const result = await getDocumentDownloadUrlAction(doc.id);
      if (!result.ok) {
        setActionError(result.error.message);
        return;
      }
      const anchor = window.document.createElement("a");
      anchor.href = result.data.signedUrl;
      anchor.download = result.data.originalFilename;
      anchor.rel = "noopener noreferrer";
      window.document.body.appendChild(anchor);
      anchor.click();
      window.document.body.removeChild(anchor);
    } catch {
      setActionError("Unable to prepare secure document download.");
    } finally {
      setDownloadingDocId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="encounter-detail-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-border bg-surface shadow-modal">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex flex-wrap items-start justify-between gap-4 border-b border-border bg-surface px-6 py-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">
                {formatEncounterType(encounter.encounter_type)}
              </Badge>
              <Badge variant={encounterStatusBadgeVariant(encounter.status)}>
                {formatEncounterStatus(encounter.status)}
              </Badge>
            </div>
            <h2
              id="encounter-detail-modal-title"
              className="text-[20px] font-semibold text-primary"
            >
              {encounter.title}
            </h2>
            <ProvenanceBadges
              source={encounter.source}
              verificationStatus={encounter.verification_status}
              verifiedAt={encounter.verified_at}
              verificationNotes={encounter.verification_notes}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/portal/reminders?category=medical_followup&encounterId=${encodeURIComponent(
                encounter.id
              )}`}
              className={buttonStyles({ variant: "secondary", size: "sm" })}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              <span>Follow-Up Reminder</span>
            </Link>
            {!isLockedError ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onEdit}
                disabled={isWorking}
              >
                <Edit3 className="h-4 w-4" aria-hidden="true" />
                <span>Edit</span>
              </Button>
            ) : null}

            {!isLockedError && !isArchived ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setConfirmAction("archive")}
                disabled={isWorking}
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                <span>Archive</span>
              </Button>
            ) : null}

            {isArchived ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  runLifecycleAction(
                    () => restoreArchivedEncounterAction(encounter.id),
                    false
                  )
                }
                disabled={isWorking}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Restore</span>
              </Button>
            ) : null}

            {!isLockedError ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmAction("entered_in_error")}
                disabled={isWorking}
              >
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                <span>Entered in Error</span>
              </Button>
            ) : null}

            {canDeleteUnlinked ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmAction("delete")}
                disabled={isWorking}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Delete Draft</span>
              </Button>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isWorking}
              aria-label="Close encounter details"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="space-y-6 p-6">
          {actionError ? (
            <Alert variant="error" title="Action could not be completed">
              {actionError}
            </Alert>
          ) : null}

          {isLockedError ? (
            <Alert variant="error" title="Marked Entered in Error">
              This encounter was marked as entered in error and is locked against
              clinical edits. Existing links and append-only audit logs remain
              preserved for traceability.
            </Alert>
          ) : null}

          {confirmAction === "archive" ? (
            <Alert variant="caution" title="Archive this medical encounter?">
              <div className="space-y-3">
                <p>
                  Archiving removes this encounter from your default active view
                  while preserving all clinical details, linked conditions,
                  medication events, and documents. You can restore it later.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      runLifecycleAction(
                        () => archiveEncounterAction(encounter.id),
                        false
                      )
                    }
                    loading={isWorking}
                  >
                    Confirm Archive
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmAction(null)}
                    disabled={isWorking}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </Alert>
          ) : null}

          {confirmAction === "entered_in_error" ? (
            <Alert variant="error" title="Mark encounter as Entered in Error?">
              <div className="space-y-3">
                <p>
                  This permanently marks the encounter as erroneously recorded.
                  You will not be able to reactivate or edit it afterward, and
                  linked history remains preserved cleanly in the audit log.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                      runLifecycleAction(
                        () => markEncounterEnteredInErrorAction(encounter.id),
                        false
                      )
                    }
                    loading={isWorking}
                  >
                    Confirm Entered in Error
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmAction(null)}
                    disabled={isWorking}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </Alert>
          ) : null}

          {confirmAction === "delete" ? (
            <Alert variant="error" title="Delete unlinked encounter draft?">
              <div className="space-y-3">
                <p>
                  This encounter has no linked conditions, medication events, or
                  medical documents. Deleting removes this empty draft
                  permanently.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                      runLifecycleAction(
                        () => deleteUnlinkedEncounterAction(encounter.id),
                        true
                      )
                    }
                    loading={isWorking}
                  >
                    Permanently Delete Draft
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmAction(null)}
                    disabled={isWorking}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </Alert>
          ) : null}

          {/* Core Dates & Facility Details */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Encounter Date</span>
              </div>
              <p className="mt-1 text-[14px] font-semibold text-primary tabular-nums">
                {formatDateValue(encounter.encounter_date)}
                {encounter.encounter_end_date
                  ? ` – ${formatDateValue(encounter.encounter_end_date)}`
                  : ""}
              </p>
            </div>

            {encounter.admission_date || encounter.discharge_date ? (
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3.5">
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hospital Admission / Discharge</span>
                </div>
                <p className="mt-1 text-[14px] font-semibold text-primary tabular-nums">
                  {encounter.admission_date
                    ? formatDateValue(encounter.admission_date)
                    : "Not specified"}{" "}
                  →{" "}
                  {encounter.discharge_date
                    ? formatDateValue(encounter.discharge_date)
                    : "Ongoing / Not recorded"}
                </p>
              </div>
            ) : null}

            {encounter.facility_name || encounter.department ? (
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3.5">
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Facility & Department</span>
                </div>
                <p className="mt-1 text-[14px] font-semibold text-primary">
                  {encounter.facility_name ?? "Facility not specified"}
                </p>
                {encounter.department ? (
                  <p className="text-[12px] text-secondary">
                    {encounter.department}
                  </p>
                ) : null}
              </div>
            ) : null}

            {encounter.clinician_name || encounter.clinician_specialty ? (
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3.5">
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clinician</span>
                </div>
                <p className="mt-1 text-[14px] font-semibold text-primary">
                  {encounter.clinician_name ?? "Clinician not specified"}
                </p>
                {encounter.clinician_specialty ? (
                  <p className="text-[12px] text-secondary">
                    {encounter.clinician_specialty}
                  </p>
                ) : null}
              </div>
            ) : null}

            {encounter.follow_up_date ? (
              <div className="rounded-lg border border-border-subtle bg-subtle/50 p-3.5">
                <div className="text-[12px] font-medium text-muted">
                  Recommended Follow-up
                </div>
                <p className="mt-1 text-[14px] font-semibold text-primary tabular-nums">
                  {formatDateValue(encounter.follow_up_date)}
                </p>
              </div>
            ) : null}
          </div>

          {/* Clinical Narratives */}
          <div className="grid gap-4 sm:grid-cols-2">
            {encounter.reason_for_visit ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Reason for Visit
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.reason_for_visit}
                </p>
              </div>
            ) : null}
            {encounter.chief_complaint ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Chief Complaint
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.chief_complaint}
                </p>
              </div>
            ) : null}
            {encounter.symptoms ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Symptoms
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.symptoms}
                </p>
              </div>
            ) : null}
            {encounter.clinical_summary ? (
              <div className="rounded-lg border border-border-subtle p-4 sm:col-span-2">
                <h3 className="text-[13px] font-semibold text-primary">
                  Clinical Summary
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.clinical_summary}
                </p>
              </div>
            ) : null}
            {encounter.treatment_summary ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Treatment Summary
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.treatment_summary}
                </p>
              </div>
            ) : null}
            {encounter.outcome_notes ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Outcome Notes
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.outcome_notes}
                </p>
              </div>
            ) : null}
            {encounter.follow_up_instructions ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Follow-up Instructions
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.follow_up_instructions}
                </p>
              </div>
            ) : null}
            {encounter.patient_notes ? (
              <div className="rounded-lg border border-border-subtle p-4">
                <h3 className="text-[13px] font-semibold text-primary">
                  Patient Notes
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-[14px] text-secondary">
                  {encounter.patient_notes}
                </p>
              </div>
            ) : null}
          </div>

          {/* Section 1: Associated Medical Conditions */}
          <section className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardList
                  className="h-4 w-4 text-brand"
                  aria-hidden="true"
                />
                <h3 className="text-[15px] font-semibold text-primary">
                  Associated Medical Conditions ({conditionLinks.length})
                </h3>
              </div>

              {!isLockedError && availableConditionsToLink.length > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowConditionForm((v) => !v)}
                  disabled={isWorking}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Link Condition</span>
                </Button>
              ) : null}
            </div>

            {showConditionForm ? (
              <form
                onSubmit={handleLinkCondition}
                className="space-y-3 rounded-lg border border-blue-accent bg-light-blue/35 p-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField
                    id="link-condition-select"
                    label="Medical Condition"
                  >
                    <Select
                      id="link-condition-select"
                      value={selectedConditionId}
                      onChange={(e) => setSelectedConditionId(e.target.value)}
                    >
                      <option value="">Select recorded condition...</option>
                      {availableConditionsToLink.map((cond) => (
                        <option key={cond.id} value={cond.id}>
                          {cond.condition_name}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="link-condition-rel"
                    label="Relationship to Encounter"
                  >
                    <Select
                      id="link-condition-rel"
                      value={relationshipType}
                      onChange={(e) => setRelationshipType(e.target.value)}
                    >
                      {ENCOUNTER_CONDITION_RELATIONSHIP_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>

                <FormField
                  id="link-condition-notes"
                  label="Clinical Context"
                  optional
                >
                  <Input
                    id="link-condition-notes"
                    value={conditionNotes}
                    onChange={(e) => setConditionNotes(e.target.value)}
                    placeholder="e.g., Reviewed A1C control during consultation"
                    maxLength={1000}
                  />
                </FormField>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    loading={isWorking}
                    disabled={!selectedConditionId}
                  >
                    Save Link
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowConditionForm(false)}
                    disabled={isWorking}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            {conditionLinks.length > 0 ? (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {conditionLinks.map((link) => {
                  const cond = conditionById.get(link.condition_id);
                  const isEditingThis = editingConditionLinkId === link.id;
                  return (
                    <li key={link.id} className="p-3.5 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold text-primary">
                              {cond?.condition_name ?? "Linked Medical Condition"}
                            </span>
                            <Badge variant="info">
                              {formatEncounterConditionRelationship(
                                link.relationship_type
                              )}
                            </Badge>
                          </div>
                          {link.clinical_notes ? (
                            <p className="text-[13px] text-secondary">
                              {link.clinical_notes}
                            </p>
                          ) : null}
                        </div>

                        {!isLockedError && !isEditingThis ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStartEditCondition(link)}
                              disabled={isWorking}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleUnlinkCondition(link.id)}
                              disabled={isWorking}
                            >
                              <Link2Off
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Unlink</span>
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      {isEditingThis ? (
                        <form
                          onSubmit={handleSaveConditionEdit}
                          className="space-y-3 rounded-lg border border-blue-accent bg-light-blue/35 p-3"
                        >
                          <div className="grid gap-3 sm:grid-cols-2">
                            <FormField
                              id={`edit-cond-rel-${link.id}`}
                              label="Relationship to Encounter"
                            >
                              <Select
                                id={`edit-cond-rel-${link.id}`}
                                value={editRelationshipType}
                                onChange={(e) =>
                                  setEditRelationshipType(e.target.value)
                                }
                              >
                                {ENCOUNTER_CONDITION_RELATIONSHIP_OPTIONS.map(
                                  (opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  )
                                )}
                              </Select>
                            </FormField>
                            <FormField
                              id={`edit-cond-notes-${link.id}`}
                              label="Clinical Context"
                              optional
                            >
                              <Input
                                id={`edit-cond-notes-${link.id}`}
                                value={editConditionNotes}
                                onChange={(e) =>
                                  setEditConditionNotes(e.target.value)
                                }
                                placeholder="e.g., Reviewed A1C control during consultation"
                                maxLength={1000}
                              />
                            </FormField>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="submit"
                              size="sm"
                              loading={isWorking}
                            >
                              Save Changes
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setEditingConditionLinkId(null)}
                              disabled={isWorking}
                            >
                              Cancel
                            </Button>
                          </div>
                        </form>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[13px] text-secondary">
                No medical conditions linked to this encounter yet.{" "}
                {allConditions.length === 0 ? (
                  <Link
                    href="/portal/medical-history"
                    className="font-medium text-brand hover:underline"
                  >
                    Add conditions in Health History first.
                  </Link>
                ) : null}
              </p>
            )}
          </section>

          {/* Section 2: Append-Only Medication Lifecycle Events */}
          <section className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Pill className="h-4 w-4 text-brand" aria-hidden="true" />
                <div>
                  <h3 className="text-[15px] font-semibold text-primary">
                    Medication Lifecycle Events ({medicationEvents.length})
                  </h3>
                  <p className="text-[12px] text-secondary">
                    Append-only chronological record. Mistakes are corrected or
                    marked entered in error without deleting history.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {annotatedMedEvents.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowSupersededHistory((v) => !v)}
                  >
                    <History className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {showSupersededHistory
                        ? "Hide Superseded"
                        : "Show Full Chain"}
                    </span>
                  </Button>
                ) : null}

                {!isLockedError && allMedications.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowMedEventForm((v) => !v)}
                    disabled={isWorking}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Log Medication Event</span>
                  </Button>
                ) : null}
              </div>
            </div>

            {showMedEventForm ? (
              <form
                onSubmit={handleCreateMedEvent}
                className="space-y-4 rounded-lg border border-blue-accent bg-light-blue/35 p-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField
                    id="enc-med-select"
                    label="Medication"
                  >
                    <Select
                      id="enc-med-select"
                      value={selectedMedicationId}
                      onChange={(e) => {
                        const medId = e.target.value;
                        setSelectedMedicationId(medId);
                        const med = medicationById.get(medId);
                        if (med) {
                          setDosageSnapshot(
                            [med.dosage_amount, med.dosage_unit]
                              .filter(Boolean)
                              .join(" ") ||
                              [med.strength, med.strength_unit]
                                .filter(Boolean)
                                .join(" ")
                          );
                          setFrequencySnapshot(med.frequency ?? "");
                          setRouteSnapshot(med.route ?? "");
                          setStatusSnapshot(med.status);
                        }
                      }}
                    >
                      <option value="">Select patient medication...</option>
                      {allMedications.map((med) => (
                        <option key={med.id} value={med.id}>
                          {med.medication_name} ({formatMedicationStatus(med.status)})
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="enc-med-action"
                    label="Action During Encounter"
                  >
                    <Select
                      id="enc-med-action"
                      value={changeType}
                      onChange={(e) => setChangeType(e.target.value)}
                    >
                      {ENCOUNTER_MEDICATION_CHANGE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="enc-med-time"
                    label="Event Timestamp"
                  >
                    <Input
                      id="enc-med-time"
                      type="datetime-local"
                      value={eventAtInput}
                      onChange={(e) => setEventAtInput(e.target.value)}
                    />
                  </FormField>

                  <FormField
                    id="enc-med-status-snap"
                    label="Medication Status Snapshot"
                    optional
                  >
                    <Select
                      id="enc-med-status-snap"
                      value={statusSnapshot}
                      onChange={(e) => setStatusSnapshot(e.target.value)}
                    >
                      <option value="">Not specified</option>
                      {ENCOUNTER_MEDICATION_STATUS_SNAPSHOTS.map((st) => (
                        <option key={st} value={st}>
                          {formatMedicationStatus(st)}
                        </option>
                      ))}
                    </Select>
                  </FormField>

                  <FormField
                    id="enc-med-dosage"
                    label="Dosage Snapshot"
                    optional
                  >
                    <Input
                      id="enc-med-dosage"
                      value={dosageSnapshot}
                      onChange={(e) => setDosageSnapshot(e.target.value)}
                      placeholder="e.g., 1 tablet (10 mg)"
                      maxLength={160}
                    />
                  </FormField>

                  <FormField
                    id="enc-med-freq"
                    label="Frequency Snapshot"
                    optional
                  >
                    <Input
                      id="enc-med-freq"
                      value={frequencySnapshot}
                      onChange={(e) => setFrequencySnapshot(e.target.value)}
                      placeholder="e.g., Once daily"
                      maxLength={160}
                    />
                  </FormField>
                </div>

                <FormField
                  id="enc-med-notes"
                  label="Event Notes"
                  optional
                >
                  <Textarea
                    id="enc-med-notes"
                    rows={2}
                    value={medChangeNotes}
                    onChange={(e) => setMedChangeNotes(e.target.value)}
                    placeholder="Reason for starting, adjusting dose, holding, or stopping..."
                    maxLength={1000}
                  />
                </FormField>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    loading={isWorking}
                    disabled={!selectedMedicationId}
                  >
                    Record Medication Event
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowMedEventForm(false)}
                    disabled={isWorking}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            {/* Inline Correction / Retraction Panel */}
            {correctingEvent ? (
              <form
                onSubmit={handleSubmitCorrection}
                className="space-y-4 rounded-lg border border-caution bg-caution-bg/35 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-[14px] font-semibold text-primary">
                      Correct or Retract Medication Event
                    </h4>
                    <p className="text-[12px] text-secondary">
                      Creates a new superseding event linked to{" "}
                      {medicationById.get(correctingEvent.medication_id)
                        ?.medication_name ?? "medication"}{" "}
                      ({formatEncounterMedicationChangeType(correctingEvent.change_type)}).
                      The original row remains preserved.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCorrectingEvent(null)}
                    disabled={isWorking}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>

                <FormField
                  id="corr-kind"
                  label="Correction Type"
                >
                  <Select
                    id="corr-kind"
                    value={correctionKind}
                    onChange={(e) =>
                      setCorrectionKind(
                        e.target.value as "corrected" | "entered_in_error"
                      )
                    }
                  >
                    <option value="corrected">
                      Corrected — replace dosage / frequency / notes
                    </option>
                    <option value="entered_in_error">
                      Entered in Error — retract without replacement
                    </option>
                  </Select>
                </FormField>

                {correctionKind === "corrected" ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <FormField id="corr-dosage" label="Corrected Dosage" optional>
                      <Input
                        id="corr-dosage"
                        value={corrDosage}
                        onChange={(e) => setCorrDosage(e.target.value)}
                        maxLength={160}
                      />
                    </FormField>
                    <FormField
                      id="corr-frequency"
                      label="Corrected Frequency"
                      optional
                    >
                      <Input
                        id="corr-frequency"
                        value={corrFrequency}
                        onChange={(e) => setCorrFrequency(e.target.value)}
                        maxLength={160}
                      />
                    </FormField>
                    <FormField
                      id="corr-status"
                      label="Corrected Status Snapshot"
                      optional
                    >
                      <Select
                        id="corr-status"
                        value={corrStatus}
                        onChange={(e) => setCorrStatus(e.target.value)}
                      >
                        <option value="">Not specified</option>
                        {ENCOUNTER_MEDICATION_STATUS_SNAPSHOTS.map((st) => (
                          <option key={st} value={st}>
                            {formatMedicationStatus(st)}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  </div>
                ) : null}

                <FormField
                  id="corr-notes"
                  label="Reason for Correction / Error Retraction"
                >
                  <Textarea
                    id="corr-notes"
                    rows={2}
                    value={corrNotes}
                    onChange={(e) => setCorrNotes(e.target.value)}
                    placeholder="Explain what needed correction or why this event was entered in error..."
                    maxLength={1000}
                  />
                </FormField>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant={
                      correctionKind === "entered_in_error"
                        ? "destructive"
                        : "primary"
                    }
                    size="sm"
                    loading={isWorking}
                    disabled={corrNotes.trim().length < 2}
                  >
                    Submit Superseding Event
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setCorrectingEvent(null)}
                    disabled={isWorking}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}

            <div className="flex items-start gap-2 rounded-lg border border-blue-accent/70 bg-light-blue/35 px-3 py-2 text-[12px] text-secondary">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
              <span>
                These events capture visit-level changes only and do not overwrite
                your current active prescription schedule.{" "}
                <Link
                  href="/portal/medications"
                  className="font-medium text-brand hover:underline"
                >
                  Open Medications Registry
                </Link>
              </span>
            </div>

            {visibleMedEvents.length > 0 ? (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {visibleMedEvents.map((item) => {
                  const evt = item.event;
                  const med = medicationById.get(evt.medication_id);
                  const supersededTarget = evt.supersedes_event_id
                    ? medEventById.get(evt.supersedes_event_id) ?? null
                    : null;
                  const successorEvent = item.supersededByEventId
                    ? medEventById.get(item.supersededByEventId) ?? null
                    : null;
                  return (
                    <li
                      key={evt.id}
                      className={`p-3.5 space-y-1.5 ${
                        item.isSuperseded || item.isRetracted
                          ? "bg-subtle/60 opacity-85"
                          : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold text-primary">
                              {med?.medication_name ?? "Patient Medication"}
                            </span>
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
                              <Badge variant="neutral">
                                {successorEvent
                                  ? `Superseded by Seq #${successorEvent.event_sequence}`
                                  : "Superseded"}
                              </Badge>
                            ) : null}
                            {item.isRetracted &&
                            evt.change_type !== "entered_in_error" ? (
                              <Badge variant="error">Retracted</Badge>
                            ) : null}
                            {item.isEffectiveActive ? (
                              <Badge
                                variant="verified"
                                icon={
                                  <CheckCircle2
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                }
                              >
                                Current Event
                              </Badge>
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
                            {evt.route_snapshot ? ` • ${evt.route_snapshot}` : ""}
                            {evt.status_snapshot
                              ? ` • Status: ${formatMedicationStatus(
                                  evt.status_snapshot
                                )}`
                              : ""}
                          </p>

                          {supersededTarget ? (
                            <p className="text-[12px] text-muted tabular-nums">
                              Supersedes:{" "}
                              {formatEncounterMedicationChangeType(
                                supersededTarget.change_type
                              )}{" "}
                              ({formatDateValue(supersededTarget.event_at, true)}{" "}
                              • Seq #{supersededTarget.event_sequence})
                            </p>
                          ) : null}

                          {evt.change_notes ? (
                            <p className="text-[13px] text-secondary">
                              {evt.change_notes}
                            </p>
                          ) : null}
                        </div>

                        {item.canCorrectOrRetract && !isLockedError ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openCorrectionDrawer(evt)}
                            disabled={isWorking}
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Correct / Retract</span>
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[13px] text-secondary">
                No medication lifecycle events logged for this encounter yet.{" "}
                {allMedications.length === 0 ? (
                  <Link
                    href="/portal/medications"
                    className="font-medium text-brand hover:underline"
                  >
                    Add medications in Medications first.
                  </Link>
                ) : null}
              </p>
            )}
          </section>

          {/* Section 3: Linked Medical Documents */}
          <section className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-brand" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold text-primary">
                  Linked Medical Documents ({linkedDocuments.length})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isLockedError ? (
                  <Link
                    href={`/portal/documents?encounterId=${encodeURIComponent(encounter.id)}#upload-document-section`}
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Upload New Document</span>
                  </Link>
                ) : null}
                <Link
                  href="/portal/documents"
                  className={buttonStyles({ variant: "ghost", size: "sm" })}
                >
                  <span>Open Documents Vault</span>
                </Link>
              </div>
            </div>

            {!isLockedError && availableDocsToLink.length > 0 ? (
              <form
                onSubmit={handleAttachDocument}
                className="flex flex-wrap items-end gap-2 rounded-lg border border-border-subtle bg-subtle/40 p-3"
              >
                <div className="min-w-[220px] flex-1">
                  <FormField
                    id="enc-attach-doc"
                    label="Attach Existing Document"
                  >
                    <Select
                      id="enc-attach-doc"
                      value={selectedDocumentId}
                      onChange={(e) => setSelectedDocumentId(e.target.value)}
                    >
                      <option value="">Choose an uploaded document...</option>
                      {availableDocsToLink.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.title} ({formatDocumentCategory(doc.category)})
                        </option>
                      ))}
                    </Select>
                  </FormField>
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  loading={isWorking}
                  disabled={!selectedDocumentId}
                >
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  <span>Attach Document</span>
                </Button>
              </form>
            ) : null}

            {linkedDocuments.length > 0 ? (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {linkedDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5"
                  >
                    <div className="space-y-0.5">
                      <p className="text-[14px] font-semibold text-primary">
                        {doc.title}
                      </p>
                      <p className="text-[12px] text-secondary">
                        {formatDocumentCategory(doc.category)} •{" "}
                        {formatFileSize(doc.file_size)}
                        {doc.document_date
                          ? ` • ${formatDateValue(doc.document_date)}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void requestPreviewForDocument(doc)}
                        disabled={isWorking}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>View</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={downloadingDocId === doc.id}
                        loadingText="Preparing..."
                        onClick={() => void handleDownloadDocument(doc)}
                        disabled={isWorking}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </Button>
                      {!isLockedError ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDetachDocument(doc.id)}
                          disabled={isWorking}
                        >
                          <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Unlink</span>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-secondary">
                No medical documents attached to this encounter yet.
              </p>
            )}
          </section>

          {/* Section 3B: Linked Measurements & Laboratory Results */}
          <section className="space-y-4 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-brand" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold text-primary">
                  Measurements &amp; Laboratory Results (
                  {linkedMeasurements.length + linkedLabResults.length})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/portal/measurements?encounterId=${encodeURIComponent(
                    encounter.id
                  )}`}
                  className={buttonStyles({
                    variant: "secondary",
                    size: "sm",
                  })}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Log Measurement
                </Link>
                <Link
                  href={`/portal/laboratory?encounterId=${encodeURIComponent(
                    encounter.id
                  )}`}
                  className={buttonStyles({
                    variant: "secondary",
                    size: "sm",
                  })}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Log Lab Result
                </Link>
              </div>
            </div>

            {linkedMeasurements.length === 0 && linkedLabResults.length === 0 ? (
              <p className="text-[13px] text-secondary">
                No measurements or laboratory results linked to this encounter yet.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {linkedMeasurements.map((meas) => (
                  <div
                    key={meas.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 p-3 text-[13px]"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Activity
                          className="h-3.5 w-3.5 text-brand"
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-primary">
                          {meas.measurement_label ||
                            formatMeasurementType(meas.measurement_type)}
                        </span>
                      </div>
                      <p className="font-medium text-primary tabular-nums">
                        {formatMeasurementValueDisplay(meas)}
                      </p>
                      <p className="text-[12px] text-muted tabular-nums">
                        Measured {formatDateValue(meas.measured_at, true)}
                      </p>
                    </div>
                    <Link
                      href={`/portal/measurements?measurementId=${encodeURIComponent(
                        meas.id
                      )}`}
                      className={buttonStyles({
                        variant: "ghost",
                        size: "sm",
                      })}
                    >
                      Open
                    </Link>
                  </div>
                ))}
                {linkedLabResults.map((lab) => (
                  <div
                    key={lab.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-border-subtle bg-subtle/40 p-3 text-[13px]"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <FlaskConical
                          className="h-3.5 w-3.5 text-brand"
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-primary">
                          {lab.test_name}
                        </span>
                        {lab.abnormal_flag !== "not_specified" ? (
                          <Badge
                            variant={labAbnormalFlagBadgeVariant(
                              lab.abnormal_flag
                            )}
                          >
                            {formatLabAbnormalFlag(lab.abnormal_flag)}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="font-medium text-primary">
                        {lab.result_type === "numeric" &&
                        lab.numeric_value !== null
                          ? `${lab.numeric_value}${lab.unit ? ` ${lab.unit}` : ""}`
                          : lab.result_type === "qualitative" &&
                              lab.qualitative_value
                            ? formatLabQualitativeValue(lab.qualitative_value)
                            : lab.result_text ?? "Recorded"}
                      </p>
                      <p className="text-[12px] text-muted tabular-nums">
                        {formatLabTestCategory(lab.test_category)} •{" "}
                        {formatDateValue(lab.test_date)}
                      </p>
                    </div>
                    <Link
                      href={`/portal/laboratory?labResultId=${encodeURIComponent(
                        lab.id
                      )}`}
                      className={buttonStyles({
                        variant: "ghost",
                        size: "sm",
                      })}
                    >
                      Open
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section 4: Provenance, Verification & Supporting Document Trust Context */}
          <section className="space-y-3">
            <RecordTrustDetailsPanel
              inspection={buildRecordTrustInspection({
                source: encounter.source,
                verificationStatus: encounter.verification_status,
                verifiedAt: encounter.verified_at,
                verificationNotes: encounter.verification_notes,
                lifecycleStatus: encounter.status,
                supportingDocument: linkedDocuments[0] ?? null,
                auditItems: encounterAuditItems,
              })}
              recordedAt={encounter.created_at}
              updatedAt={encounter.updated_at}
              sourceDetails={encounter.source_details}
            />
          </section>

          {/* Section 5: Per-Encounter Audit History */}
          <section className="space-y-3">
            {isLoadingAudit ? (
              <div className="flex items-center gap-2 rounded-xl border border-border p-4 text-[13px] text-secondary">
                <Spinner size="sm" label="Loading encounter audit history" />
                <span>Loading audit history for this encounter...</span>
              </div>
            ) : auditError ? (
              <Alert variant="error" title="Encounter audit history unavailable">
                {auditError}
              </Alert>
            ) : (
              <RecordAuditHistoryCard
                title="Encounter Audit Trail"
                description="Chronological provenance and status history recorded specifically for this encounter."
                items={encounterAuditItems}
                emptyTitle="No audit history recorded for this encounter yet"
                emptyDescription="Future edits, lifecycle transitions, and verification updates will appear here automatically."
              />
            )}
          </section>
        </div>
      </div>

      {previewDoc ? (
        <DocumentPreviewModal
          document={previewDoc}
          access={previewAccess}
          remainingSeconds={previewRemainingSeconds}
          isExpired={previewExpired}
          isLoading={isLoadingPreview}
          previewImageError={previewImageError}
          error={previewError}
          isDownloading={downloadingDocId === previewDoc.id}
          onClose={() => {
            setPreviewDoc(null);
            setPreviewAccess(null);
            setPreviewRemainingSeconds(null);
            setPreviewError(null);
          }}
          onRefreshLink={() => void requestPreviewForDocument(previewDoc)}
          onDownload={() => void handleDownloadDocument(previewDoc)}
          onImageError={() => setPreviewImageError(true)}
        />
      ) : null}
    </div>
  );
}
