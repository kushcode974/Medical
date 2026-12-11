"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Calculator,
  Calendar,
  Eye,
  FileText,
  Pencil,
  Plus,
  Search,
  Stethoscope,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  createMeasurementAction,
  deleteMeasurementAction,
  loadMeasurementAuditAction,
  updateMeasurementAction,
  type MeasurementActionState,
} from "@/app/(portal)/portal/measurements/actions";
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
  TrendLineChart,
} from "@/components/ui";
import { PATIENT_SELECTABLE_SOURCE_OPTIONS } from "@/lib/provenance/provenance";
import {
  formatDateValue,
  formatDocumentCategory,
  formatEncounterType,
  formatMeasurementCategory,
  formatMeasurementType,
  formatMeasurementValueDisplay,
} from "@/lib/utils/format";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  MEASUREMENT_CATEGORY_OPTIONS,
  MEASUREMENT_TYPE_METADATA,
  MEASUREMENT_TYPE_OPTIONS,
  getAllowedUnitsForMeasurementType,
  getCategoryForMeasurementType,
  measurementCreateSchema,
  type measurementSortOptions,
} from "@/lib/validations/measurements";
import {
  buildMeasurementTrendSeries,
  filterAndSortMeasurements,
  type MeasurementsRegistryData,
} from "@/services/measurements.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  MeasurementCategory,
  MeasurementType,
  PatientMeasurementRow,
  PatientSelectableRecordSource,
} from "@/types/database";

type MeasurementSortOption = (typeof measurementSortOptions)[number];

interface MeasurementsRegistryManagerProps {
  data: MeasurementsRegistryData;
  initialAuditHistory: PatientAuditHistoryItem[];
  initialMeasurementId?: string;
  initialEncounterId?: string;
}

const initialActionState: MeasurementActionState = { status: "idle" };

function defaultSelectableSource(
  source: string | null | undefined
): PatientSelectableRecordSource {
  return source === "unknown" ? "unknown" : "patient_reported";
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) {
    return new Date().toISOString().slice(0, 16);
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return new Date().toISOString().slice(0, 16);
  }
  return new Date(ms).toISOString().slice(0, 16);
}

export function MeasurementsRegistryManager({
  data,
  initialAuditHistory,
  initialMeasurementId,
  initialEncounterId,
}: MeasurementsRegistryManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Search, Filter & Trend Controls
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<
    MeasurementCategory | "all"
  >("all");
  const [typeFilter, setTypeFilter] = useState<MeasurementType | "all">("all");
  const [sortBy, setSortBy] = useState<MeasurementSortOption>("measured_desc");

  const defaultTrendType: MeasurementType = useMemo(() => {
    const preferredOrder: MeasurementType[] = [
      "blood_pressure",
      "weight",
      "heart_rate",
      "body_temperature",
      "oxygen_saturation",
      "blood_glucose",
      "bmi",
      "respiratory_rate",
      "waist_circumference",
      "height",
    ];
    for (const candidate of preferredOrder) {
      if (data.measurements.some((m) => m.measurement_type === candidate)) {
        return candidate;
      }
    }
    return "blood_pressure";
  }, [data.measurements]);

  const [trendType, setTrendType] = useState<MeasurementType>(defaultTrendType);
  const [trendUnit, setTrendUnit] = useState<string>("");

  // Form state (auto-opened if navigated with ?encounterId=)
  const [editorMode, setEditorMode] = useState<"closed" | "add" | "edit">(
    initialEncounterId ? "add" : "closed"
  );
  const [editingRecord, setEditingRecord] =
    useState<PatientMeasurementRow | null>(null);
  const [measurementType, setMeasurementType] =
    useState<MeasurementType>("blood_pressure");
  const [measurementLabel, setMeasurementLabel] = useState("");
  const [numericValue, setNumericValue] = useState("");
  const [secondaryValue, setSecondaryValue] = useState("");
  const [unit, setUnit] = useState("mmHg");
  const [measuredAt, setMeasuredAt] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [refRangeText, setRefRangeText] = useState("");
  const [refRangeLow, setRefRangeLow] = useState("");
  const [refRangeHigh, setRefRangeHigh] = useState("");
  const [isCalculated, setIsCalculated] = useState(false);
  const [notes, setNotes] = useState("");
  const [relatedEncounterId, setRelatedEncounterId] = useState(
    initialEncounterId ?? ""
  );
  const [relatedDocumentId, setRelatedDocumentId] = useState("");
  const [otherEncounterNote, setOtherEncounterNote] = useState("");
  const [otherDocumentNote, setOtherDocumentNote] = useState("");
  const [recordSource, setRecordSource] =
    useState<PatientSelectableRecordSource>("patient_reported");

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [actionState, setActionState] =
    useState<MeasurementActionState>(initialActionState);

  // Detail & Delete modals
  const [inspectingId, setInspectingId] = useState<string | null>(
    initialMeasurementId ?? null
  );
  const [inspectingAuditItems, setInspectingAuditItems] = useState<
    PatientAuditHistoryItem[]
  >([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [confirmDeleteRecord, setConfirmDeleteRecord] =
    useState<PatientMeasurementRow | null>(null);

  const inspectingRecord = useMemo(
    () =>
      inspectingId
        ? data.measurements.find((m) => m.id === inspectingId) ?? null
        : null,
    [data.measurements, inspectingId]
  );

  const filteredMeasurements = useMemo(
    () =>
      filterAndSortMeasurements(data.measurements, {
        query: searchQuery,
        category: categoryFilter,
        measurementType: typeFilter,
        sortBy,
      }),
    [data.measurements, searchQuery, categoryFilter, typeFilter, sortBy]
  );

  const trendSeries = useMemo(
    () =>
      buildMeasurementTrendSeries(
        data.measurements,
        trendType,
        trendUnit || undefined
      ),
    [data.measurements, trendType, trendUnit]
  );

  const allowedFormUnits = useMemo(
    () => getAllowedUnitsForMeasurementType(measurementType),
    [measurementType]
  );

  function handleSelectFormType(nextType: MeasurementType) {
    setMeasurementType(nextType);
    const meta = MEASUREMENT_TYPE_METADATA[nextType];
    setUnit(meta.defaultUnit);
    if (nextType !== "blood_pressure") {
      setSecondaryValue("");
    }
    if (nextType !== "bmi") {
      setIsCalculated(false);
    }
  }

  function openAddForm(presetBmi = false) {
    setEditorMode("add");
    setEditingRecord(null);
    if (presetBmi && data.calculatedBmiPreview) {
      setMeasurementType("bmi");
      setUnit("kg/m²");
      setNumericValue(String(data.calculatedBmiPreview.bmi));
      setSecondaryValue("");
      setIsCalculated(true);
      setNotes(data.calculatedBmiPreview.measuredAtNote);
    } else {
      setMeasurementType("blood_pressure");
      setUnit("mmHg");
      setNumericValue("");
      setSecondaryValue("");
      setIsCalculated(false);
      setNotes("");
    }
    setMeasurementLabel("");
    setMeasuredAt(new Date().toISOString().slice(0, 16));
    setRefRangeText("");
    setRefRangeLow("");
    setRefRangeHigh("");
    setRelatedEncounterId(initialEncounterId ?? "");
    setRelatedDocumentId("");
    setOtherEncounterNote("");
    setOtherDocumentNote("");
    setRecordSource("patient_reported");
    setFormErrors({});
    setActionState(initialActionState);
  }

  function openEditForm(record: PatientMeasurementRow) {
    setEditorMode("edit");
    setEditingRecord(record);
    setMeasurementType(record.measurement_type);
    setMeasurementLabel(record.measurement_label ?? "");
    setNumericValue(String(record.numeric_value));
    setSecondaryValue(
      record.secondary_value !== null ? String(record.secondary_value) : ""
    );
    setUnit(record.unit);
    setMeasuredAt(toDatetimeLocalValue(record.measured_at));
    setRefRangeText(record.reference_range_text ?? "");
    setRefRangeLow(
      record.reference_range_low !== null ? String(record.reference_range_low) : ""
    );
    setRefRangeHigh(
      record.reference_range_high !== null
        ? String(record.reference_range_high)
        : ""
    );
    setIsCalculated(record.is_calculated);
    setNotes(record.notes ?? "");
    setRelatedEncounterId(record.related_encounter_id ?? "");
    setRelatedDocumentId(record.related_document_id ?? "");
    setOtherEncounterNote("");
    setOtherDocumentNote("");
    setRecordSource(defaultSelectableSource(record.source));
    setFormErrors({});
    setActionState(initialActionState);
    setInspectingId(null);
  }

  async function openInspectRecord(record: PatientMeasurementRow) {
    setInspectingId(record.id);
    setIsLoadingAudit(true);
    setAuditError(null);
    setInspectingAuditItems([]);
    try {
      const res = await loadMeasurementAuditAction(record.id);
      if (res.status === "success") {
        setInspectingAuditItems(res.items);
      } else {
        setAuditError(
          res.message ?? "Unable to load measurement audit history."
        );
      }
    } catch {
      setAuditError("Unable to load measurement audit history.");
    } finally {
      setIsLoadingAudit(false);
    }
  }

  function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedDate = Date.parse(measuredAt);
    const isoMeasuredAt = Number.isNaN(parsedDate)
      ? ""
      : new Date(parsedDate).toISOString();

    const effectiveEncounterId =
      relatedEncounterId === "__other__" ? "" : relatedEncounterId;
    const effectiveDocumentId =
      relatedDocumentId === "__other__" ? "" : relatedDocumentId;
    const extraOtherNotes = [
      relatedEncounterId === "__other__" && otherEncounterNote.trim()
        ? `Other encounter: ${otherEncounterNote.trim()}`
        : null,
      relatedDocumentId === "__other__" && otherDocumentNote.trim()
        ? `Other document: ${otherDocumentNote.trim()}`
        : null,
    ].filter((entry): entry is string => Boolean(entry));
    const combinedNotes = [notes.trim(), ...extraOtherNotes]
      .filter((entry) => entry.length > 0)
      .join("\n")
      .slice(0, 1000);

    const parsed = measurementCreateSchema.safeParse({
      measurementCategory: getCategoryForMeasurementType(measurementType),
      measurementType,
      measurementLabel,
      numericValue,
      secondaryValue,
      unit,
      measuredAt: isoMeasuredAt,
      referenceRangeText: refRangeText,
      referenceRangeLow: refRangeLow,
      referenceRangeHigh: refRangeHigh,
      isCalculated,
      notes: combinedNotes,
      relatedEncounterId: effectiveEncounterId,
      relatedDocumentId: effectiveDocumentId,
      source: recordSource,
    });

    if (!parsed.success) {
      setFormErrors(extractFieldErrors(parsed.error));
      setActionState({
        status: "error",
        message: "Please review the highlighted measurement fields.",
      });
      return;
    }

    setFormErrors({});
    setActionState(initialActionState);

    const payload = new FormData();
    payload.set("measurementCategory", getCategoryForMeasurementType(measurementType));
    payload.set("measurementType", measurementType);
    payload.set("measurementLabel", measurementLabel);
    payload.set("numericValue", numericValue);
    payload.set("secondaryValue", secondaryValue);
    payload.set("unit", unit);
    payload.set("measuredAt", isoMeasuredAt);
    payload.set("referenceRangeText", refRangeText);
    payload.set("referenceRangeLow", refRangeLow);
    payload.set("referenceRangeHigh", refRangeHigh);
    payload.set("isCalculated", isCalculated ? "true" : "false");
    payload.set("notes", combinedNotes);
    payload.set("relatedEncounterId", effectiveEncounterId);
    payload.set("relatedDocumentId", effectiveDocumentId);
    payload.set("source", recordSource);

    startTransition(async () => {
      const res =
        editorMode === "edit" && editingRecord
          ? await updateMeasurementAction(editingRecord.id, payload)
          : await createMeasurementAction(payload);
      setActionState(res);
      if (res.fieldErrors) {
        setFormErrors(res.fieldErrors);
      }
      if (res.status === "success") {
        setEditorMode("closed");
        setEditingRecord(null);
        router.refresh();
      }
    });
  }

  function handleConfirmDelete() {
    if (!confirmDeleteRecord) return;
    const targetId = confirmDeleteRecord.id;
    startTransition(async () => {
      const res = await deleteMeasurementAction(targetId);
      setActionState(res);
      if (res.status === "success") {
        setConfirmDeleteRecord(null);
        if (inspectingId === targetId) {
          setInspectingId(null);
        }
        router.refresh();
      }
    });
  }

  const latestBp = data.latestByType.blood_pressure;
  const latestWeight = data.latestByType.weight;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PortalPageHeader
        icon={<Activity className="h-6 w-6" />}
        badges={
          <>
            <Badge
              variant="info"
              icon={<Activity className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Health Measurements
            </Badge>
            <Badge variant="neutral">Patient-Controlled Record</Badge>
          </>
        }
        title="Health Measurements"
        description="Track longitudinal blood pressure, heart rate, temperature, SpO2, weight, height, BMI, and glucose readings over time—with clear provenance and encounter context."
        actions={
          <>
            <Link
              href="/portal/laboratory"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <span>Open Lab Results</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Button type="button" onClick={() => openAddForm(false)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Measurement</span>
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
        <Alert variant="error" title="Unable to save measurement">
          {actionState.message}
        </Alert>
      ) : null}

      {/* Summary KPI Strip */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Recorded Readings
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.totalCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              {data.summary.vitalSignsCount} vitals •{" "}
              {data.summary.bodyMeasurementsCount} body metrics
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Latest Blood Pressure
            </p>
            <p className="mt-1.5 text-[22px] font-semibold text-primary tabular-nums">
              {latestBp ? formatMeasurementValueDisplay(latestBp) : "—"}
            </p>
            <p className="mt-1 text-[12px] text-secondary tabular-nums">
              {latestBp
                ? formatDateValue(latestBp.measured_at)
                : "No reading recorded"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Latest Weight
            </p>
            <p className="mt-1.5 text-[22px] font-semibold text-primary tabular-nums">
              {latestWeight ? formatMeasurementValueDisplay(latestWeight) : "—"}
            </p>
            <p className="mt-1 text-[12px] text-secondary tabular-nums">
              {latestWeight
                ? formatDateValue(latestWeight.measured_at)
                : "No reading recorded"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Derived BMI
              </p>
              {data.calculatedBmiPreview ? (
                <Badge variant="neutral">Calculated</Badge>
              ) : null}
            </div>
            <p className="mt-1.5 text-[22px] font-semibold text-primary tabular-nums">
              {data.calculatedBmiPreview
                ? `${data.calculatedBmiPreview.bmi} kg/m²`
                : "—"}
            </p>
            {data.calculatedBmiPreview ? (
              <button
                type="button"
                onClick={() => openAddForm(true)}
                className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline cursor-pointer"
              >
                <Calculator className="h-3 w-3" aria-hidden="true" />
                <span>Log calculated BMI snapshot</span>
              </button>
            ) : (
              <p className="mt-1 text-[12px] text-secondary">
                Add both height and weight to calculate
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Add / Edit Measurement Form */}
      {editorMode !== "closed" ? (
        <Card className="border-brand/40 shadow-sm">
          <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border-subtle">
            <div>
              <CardTitle>
                {editorMode === "edit"
                  ? "Edit Medical Measurement"
                  : "Record Medical Measurement"}
              </CardTitle>
              <CardDescription>
                Patient-reported readings keep unverified provenance until
                reviewed clinically.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setEditorMode("closed")}
              aria-label="Close measurement form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSaveSubmit} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  id="meas-type"
                  label="Measurement Type"
                  error={formErrors.measurementType}
                >
                  <Select
                    id="meas-type"
                    value={measurementType}
                    onChange={(e) =>
                      handleSelectFormType(e.target.value as MeasurementType)
                    }
                  >
                    {MEASUREMENT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                {measurementType === "other" ? (
                  <FormField
                    id="meas-label"
                    label="Custom Measurement Name"
                    error={formErrors.measurementLabel}
                  >
                    <Input
                      id="meas-label"
                      value={measurementLabel}
                      onChange={(e) => setMeasurementLabel(e.target.value)}
                      placeholder="e.g., Peak Expiratory Flow"
                      maxLength={120}
                    />
                  </FormField>
                ) : null}

                <FormField
                  id="meas-value"
                  label={
                    measurementType === "blood_pressure"
                      ? "Systolic Value (mmHg)"
                      : "Measured Value"
                  }
                  error={formErrors.numericValue}
                >
                  <Input
                    id="meas-value"
                    type="number"
                    step="any"
                    value={numericValue}
                    onChange={(e) => setNumericValue(e.target.value)}
                    placeholder={
                      measurementType === "blood_pressure" ? "120" : "72"
                    }
                  />
                </FormField>

                {measurementType === "blood_pressure" ? (
                  <FormField
                    id="meas-secondary"
                    label="Diastolic Value (mmHg)"
                    error={formErrors.secondaryValue}
                  >
                    <Input
                      id="meas-secondary"
                      type="number"
                      step="any"
                      value={secondaryValue}
                      onChange={(e) => setSecondaryValue(e.target.value)}
                      placeholder="80"
                    />
                  </FormField>
                ) : null}

                <FormField id="meas-unit" label="Unit" error={formErrors.unit}>
                  {allowedFormUnits.length > 0 ? (
                    <Select
                      id="meas-unit"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                    >
                      {allowedFormUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      id="meas-unit"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder="e.g., L/min"
                      maxLength={32}
                    />
                  )}
                </FormField>

                <FormField
                  id="meas-date"
                  label="Measurement Date & Time"
                  error={formErrors.measuredAt}
                >
                  <Input
                    id="meas-date"
                    type="datetime-local"
                    value={measuredAt}
                    onChange={(e) => setMeasuredAt(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="meas-ref-text"
                  label="Reference Range Label"
                  optional
                  error={formErrors.referenceRangeText}
                >
                  <Input
                    id="meas-ref-text"
                    value={refRangeText}
                    onChange={(e) => setRefRangeText(e.target.value)}
                    placeholder="e.g., 60–100 bpm resting"
                    maxLength={120}
                  />
                </FormField>

                <FormField
                  id="meas-ref-low"
                  label="Reference Lower Bound"
                  optional
                  error={formErrors.referenceRangeLow}
                >
                  <Input
                    id="meas-ref-low"
                    type="number"
                    step="any"
                    value={refRangeLow}
                    onChange={(e) => setRefRangeLow(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="meas-ref-high"
                  label="Reference Upper Bound"
                  optional
                  error={formErrors.referenceRangeHigh}
                >
                  <Input
                    id="meas-ref-high"
                    type="number"
                    step="any"
                    value={refRangeHigh}
                    onChange={(e) => setRefRangeHigh(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="meas-encounter"
                  label="Associated Medical Encounter"
                  optional
                  helperText={
                    data.encounters.length > 0
                      ? `${data.encounters.length} recorded encounter(s) available, or choose Other.`
                      : "No encounters recorded yet. Choose Other or add one in Encounters."
                  }
                >
                  <Select
                    id="meas-encounter"
                    value={relatedEncounterId}
                    onChange={(e) => {
                      setRelatedEncounterId(e.target.value);
                      if (e.target.value !== "__other__") {
                        setOtherEncounterNote("");
                      }
                    }}
                  >
                    <option value="">
                      {data.encounters.length > 0
                        ? `None (${data.encounters.length} available)`
                        : "None (no encounters yet)"}
                    </option>
                    {data.encounters.map((enc) => (
                      <option key={enc.id} value={enc.id}>
                        {enc.title} ({formatDateValue(enc.encounter_date)})
                      </option>
                    ))}
                    <option value="__other__">
                      Other (not recorded in Encounters)
                    </option>
                  </Select>
                </FormField>

                <FormField
                  id="meas-document"
                  label="Supporting Document"
                  optional
                  helperText={
                    data.documents.length > 0
                      ? `${data.documents.length} uploaded document(s) available, or choose Other.`
                      : "No documents uploaded yet. Choose Other or upload in Documents."
                  }
                >
                  <Select
                    id="meas-document"
                    value={relatedDocumentId}
                    onChange={(e) => {
                      setRelatedDocumentId(e.target.value);
                      if (e.target.value !== "__other__") {
                        setOtherDocumentNote("");
                      }
                    }}
                  >
                    <option value="">
                      {data.documents.length > 0
                        ? `None (${data.documents.length} available)`
                        : "None (no documents yet)"}
                    </option>
                    {data.documents.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.title} ({formatDocumentCategory(doc.category)})
                      </option>
                    ))}
                    <option value="__other__">
                      Other (not uploaded in Documents)
                    </option>
                  </Select>
                </FormField>

                <FormField id="meas-source" label="Record Source">
                  <Select
                    id="meas-source"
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

              {relatedEncounterId === "__other__" ||
              relatedDocumentId === "__other__" ? (
                <div className="grid gap-3 rounded-lg border border-border-subtle bg-subtle/40 p-3.5 sm:grid-cols-2">
                  {relatedEncounterId === "__other__" ? (
                    <FormField
                      id="meas-other-encounter"
                      label="Other Encounter Details"
                      optional
                    >
                      <Input
                        id="meas-other-encounter"
                        value={otherEncounterNote}
                        onChange={(e) => setOtherEncounterNote(e.target.value)}
                        placeholder="e.g., Home clinic vitals check"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}

                  {relatedDocumentId === "__other__" ? (
                    <FormField
                      id="meas-other-document"
                      label="Other Supporting Document Details"
                      optional
                    >
                      <Input
                        id="meas-other-document"
                        value={otherDocumentNote}
                        onChange={(e) => setOtherDocumentNote(e.target.value)}
                        placeholder="e.g., Paper vitals slip from Dr. Mehta"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}
                </div>
              ) : null}

              {measurementType === "bmi" ? (
                <label className="inline-flex items-center gap-2 text-[13px] text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-border text-brand"
                    checked={isCalculated}
                    onChange={(e) => setIsCalculated(e.target.checked)}
                  />
                  <span>
                    Mark as calculated BMI (distinguishes derived math from
                    clinic-measured BMI)
                  </span>
                </label>
              ) : null}

              <FormField id="meas-notes" label="Clinical Context / Notes" optional>
                <Textarea
                  id="meas-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional measurement posture, fasting state, or device context..."
                  maxLength={1000}
                />
              </FormField>

              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={isPending}>
                  {editorMode === "edit"
                    ? "Save Measurement Changes"
                    : "Save Measurement"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditorMode("closed")}
                  disabled={isPending}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Historical Measurement Trend Chart */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <TrendingUp
              className="mt-0.5 h-5 w-5 text-brand shrink-0"
              aria-hidden="true"
            />
            <div>
              <CardTitle>Measurement Trends Over Time</CardTitle>
              <CardDescription>
                Charts preserve original measurement units and separate
                incompatible units.
              </CardDescription>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Select measurement type to chart"
              value={trendType}
              onChange={(e) => {
                setTrendType(e.target.value as MeasurementType);
                setTrendUnit("");
              }}
              className="w-auto min-w-[200px]"
            >
              {MEASUREMENT_TYPE_OPTIONS.filter(
                (opt) => MEASUREMENT_TYPE_METADATA[opt.value].supportsTrend
              ).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            {trendSeries.availableUnits.length > 1 ? (
              <Select
                aria-label="Select measurement unit for trend chart"
                value={trendSeries.selectedUnit ?? ""}
                onChange={(e) => setTrendUnit(e.target.value)}
                className="w-auto"
              >
                {trendSeries.availableUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {trendSeries.excludedIncompatibleCount > 0 ? (
            <Alert variant="info" title="Comparable unit filter applied">
              {trendSeries.excludedIncompatibleCount} reading(s) in different
              units were excluded from this chart to keep plotted numbers
              accurate. Switch the unit selector above to view them separately.
            </Alert>
          ) : null}

          <TrendLineChart
            title={formatMeasurementType(trendType)}
            unit={
              trendSeries.selectedUnit ??
              MEASUREMENT_TYPE_METADATA[trendType].defaultUnit
            }
            primarySeriesLabel={
              trendType === "blood_pressure"
                ? "Systolic"
                : formatMeasurementType(trendType)
            }
            secondarySeriesLabel={
              trendType === "blood_pressure" ? "Diastolic" : undefined
            }
            referenceLow={trendSeries.referenceLow}
            referenceHigh={trendSeries.referenceHigh}
            referenceRangeText={trendSeries.referenceRangeText}
            points={trendSeries.points.map((pt) => ({
              id: pt.id,
              label: formatMeasurementType(trendType),
              dateValue: pt.dateLabel,
              primaryValue: pt.numericValue,
              secondaryValue: pt.secondaryValue,
              unit: pt.unit,
              isCalculated: pt.isCalculated,
            }))}
            emptyMessage={`No ${formatMeasurementType(trendType).toLowerCase()} readings recorded yet.`}
          />
        </CardContent>
      </Card>

      {/* Search & Filters + Historical Measurement List */}
      <Card>
        <CardHeader>
          <CardTitle>Historical Measurements ({filteredMeasurements.length})</CardTitle>
          <CardDescription>
            Filter by category, measurement type, or search notes and values.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search measurement, unit, range, or notes..."
                aria-label="Search medical measurements"
                className="pl-9"
              />
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by measurement category"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(
                    e.target.value as MeasurementCategory | "all"
                  )
                }
              >
                <option value="all">All Categories</option>
                {MEASUREMENT_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-3">
              <Select
                aria-label="Filter by measurement type"
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as MeasurementType | "all")
                }
              >
                <option value="all">All Types</option>
                {MEASUREMENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Sort measurements"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as MeasurementSortOption)
                }
              >
                <option value="measured_desc">Newest First</option>
                <option value="measured_asc">Oldest First</option>
                <option value="type_asc">Type (A–Z)</option>
              </Select>
            </div>
          </div>

          {filteredMeasurements.length > 0 ? (
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {filteredMeasurements.map((m) => {
                const enc = m.related_encounter_id
                  ? data.encountersById[m.related_encounter_id]
                  : undefined;
                const doc = m.related_document_id
                  ? data.documentsById[m.related_document_id]
                  : undefined;

                return (
                  <li
                    key={m.id}
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 hover:bg-subtle/40 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-primary">
                          {formatMeasurementType(
                            m.measurement_type,
                            m.measurement_label
                          )}
                        </span>
                        <Badge variant="info">
                          {formatMeasurementCategory(m.measurement_category)}
                        </Badge>
                        {m.is_calculated ? (
                          <Badge variant="neutral">Calculated</Badge>
                        ) : null}
                      </div>

                      <p className="text-[17px] font-semibold text-brand tabular-nums">
                        {formatMeasurementValueDisplay(m)}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-secondary tabular-nums">
                        <span>{formatDateValue(m.measured_at, true)}</span>
                        {m.reference_range_text ? (
                          <span>Reference: {m.reference_range_text}</span>
                        ) : m.reference_range_low !== null &&
                          m.reference_range_high !== null ? (
                          <span>
                            Reference: {m.reference_range_low}–
                            {m.reference_range_high} {m.unit}
                          </span>
                        ) : null}
                        {enc ? (
                          <Link
                            href={`/portal/encounters?encounterId=${encodeURIComponent(enc.id)}`}
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            <Stethoscope className="h-3 w-3" aria-hidden="true" />
                            <span>{enc.title}</span>
                          </Link>
                        ) : null}
                        {doc ? (
                          <Link
                            href={`/portal/documents?documentId=${encodeURIComponent(doc.id)}`}
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            <FileText className="h-3 w-3" aria-hidden="true" />
                            <span>{doc.title}</span>
                          </Link>
                        ) : null}
                      </div>

                      <ProvenanceBadges
                        source={m.source}
                        verificationStatus={m.verification_status}
                        verifiedAt={m.verified_at}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void openInspectRecord(m)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditForm(m)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-error-text hover:bg-error-bg/50"
                        onClick={() => setConfirmDeleteRecord(m)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={<Activity className="h-5 w-5" aria-hidden="true" />}
              title={
                data.summary.totalCount === 0
                  ? "No measurements recorded yet"
                  : "No measurements match these filters"
              }
              description={
                data.summary.totalCount === 0
                  ? "Log vital signs or body measurements to track your health trends over time."
                  : "Try clearing search or filter criteria."
              }
              action={
                data.summary.totalCount === 0 ? (
                  <Button type="button" size="sm" onClick={() => openAddForm(false)}>
                    Add First Measurement
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setCategoryFilter("all");
                      setTypeFilter("all");
                    }}
                  >
                    Reset Filters
                  </Button>
                )
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Audit History */}
      <RecordAuditHistoryCard
        title="Measurements Change & Provenance Log"
        description="Immutable database record of additions, edits, and removals for your measurements."
        items={initialAuditHistory}
      />

      {/* Detail Modal */}
      {inspectingRecord ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="meas-detail-title"
        >
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border-subtle">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle id="meas-detail-title">
                    {formatMeasurementType(
                      inspectingRecord.measurement_type,
                      inspectingRecord.measurement_label
                    )}
                  </CardTitle>
                  {inspectingRecord.is_calculated ? (
                    <Badge variant="neutral">Calculated</Badge>
                  ) : null}
                </div>
                <CardDescription>
                  {formatMeasurementCategory(
                    inspectingRecord.measurement_category
                  )}
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setInspectingId(null)}
                aria-label="Close measurement detail"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </CardHeader>

            <CardContent className="pt-5 space-y-4">
              <ProvenanceBadges
                source={inspectingRecord.source}
                verificationStatus={inspectingRecord.verification_status}
                verifiedAt={inspectingRecord.verified_at}
                verificationNotes={inspectingRecord.verification_notes}
              />

              <dl className="grid gap-3 sm:grid-cols-2 rounded-lg border border-border-subtle bg-subtle/40 p-4 text-[13px]">
                <div>
                  <dt className="text-muted font-medium">Value</dt>
                  <dd className="text-[18px] font-semibold text-primary tabular-nums mt-0.5">
                    {formatMeasurementValueDisplay(inspectingRecord)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Measured At</dt>
                  <dd className="text-primary tabular-nums mt-0.5">
                    {formatDateValue(inspectingRecord.measured_at, true)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Reference Range</dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.reference_range_text ??
                      (inspectingRecord.reference_range_low !== null &&
                      inspectingRecord.reference_range_high !== null
                        ? `${inspectingRecord.reference_range_low}–${inspectingRecord.reference_range_high} ${inspectingRecord.unit}`
                        : "Not specified")}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Updated</dt>
                  <dd className="text-primary tabular-nums mt-0.5">
                    {formatDateValue(inspectingRecord.updated_at, true)}
                  </dd>
                </div>
                {inspectingRecord.notes ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted font-medium">Notes</dt>
                    <dd className="text-primary mt-0.5">
                      {inspectingRecord.notes}
                    </dd>
                  </div>
                ) : null}
              </dl>

              {inspectingRecord.related_encounter_id &&
              data.encountersById[inspectingRecord.related_encounter_id] ? (
                <div className="flex items-center justify-between rounded-lg border border-border-subtle p-3 text-[13px]">
                  <div>
                    <p className="text-[12px] text-muted">Associated Encounter</p>
                    <p className="font-medium text-primary">
                      {
                        data.encountersById[
                          inspectingRecord.related_encounter_id
                        ]!.title
                      }{" "}
                      (
                      {formatEncounterType(
                        data.encountersById[
                          inspectingRecord.related_encounter_id
                        ]!.encounter_type
                      )}
                      )
                    </p>
                  </div>
                  <Link
                    href={`/portal/encounters?encounterId=${encodeURIComponent(inspectingRecord.related_encounter_id)}`}
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Open Encounter
                  </Link>
                </div>
              ) : null}

              {inspectingRecord.related_document_id &&
              data.documentsById[inspectingRecord.related_document_id] ? (
                <div className="flex items-center justify-between rounded-lg border border-border-subtle p-3 text-[13px]">
                  <div>
                    <p className="text-[12px] text-muted">Supporting Document</p>
                    <p className="font-medium text-primary">
                      {
                        data.documentsById[
                          inspectingRecord.related_document_id
                        ]!.title
                      }
                    </p>
                  </div>
                  <Link
                    href={`/portal/documents?documentId=${encodeURIComponent(inspectingRecord.related_document_id)}`}
                    className={buttonStyles({ variant: "secondary", size: "sm" })}
                  >
                    Preview Document
                  </Link>
                </div>
              ) : null}

              {isLoadingAudit ? (
                <p className="text-[13px] text-secondary">
                  Loading measurement audit trail...
                </p>
              ) : auditError ? (
                <Alert variant="caution" title="Audit trail unavailable">
                  {auditError}
                </Alert>
              ) : (
                <RecordAuditHistoryCard
                  title="Measurement Edit History"
                  items={inspectingAuditItems}
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4">
                <span className="inline-flex items-center gap-1.5 text-[12px] text-muted tabular-nums">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  Recorded {formatDateValue(inspectingRecord.created_at, true)}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditForm(inspectingRecord)}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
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

      {/* Delete Confirmation Modal */}
      {confirmDeleteRecord ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="meas-delete-title"
        >
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader className="border-b border-border-subtle">
              <CardTitle id="meas-delete-title">Remove measurement?</CardTitle>
              <CardDescription>
                {formatMeasurementType(
                  confirmDeleteRecord.measurement_type,
                  confirmDeleteRecord.measurement_label
                )}{" "}
                • {formatMeasurementValueDisplay(confirmDeleteRecord)}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <p className="text-[14px] text-secondary">
                Removing this entry removes it from your active measurement list
                and captures the deletion in your audit log.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => setConfirmDeleteRecord(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  loading={isPending}
                  onClick={handleConfirmDelete}
                >
                  Remove Measurement
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
