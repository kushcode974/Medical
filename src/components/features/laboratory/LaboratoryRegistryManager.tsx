"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bell,
  Calendar,
  Eye,
  FileText,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  Stethoscope,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  createLaboratoryResultAction,
  deleteLaboratoryResultAction,
  loadLaboratoryAuditAction,
  updateLaboratoryResultAction,
  type LaboratoryActionState,
} from "@/app/(portal)/portal/laboratory/actions";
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
  formatLabAbnormalFlag,
  formatLabQualitativeValue,
  formatLabResultType,
  formatLabTestCategory,
  labAbnormalFlagBadgeVariant,
} from "@/lib/utils/format";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  LAB_ABNORMAL_FLAG_OPTIONS,
  LAB_CATEGORY_OPTIONS,
  LAB_QUALITATIVE_VALUE_OPTIONS,
  LAB_RESULT_TYPE_OPTIONS,
  laboratoryResultCreateSchema,
  type laboratorySortOptions,
} from "@/lib/validations/laboratory";
import {
  buildLaboratoryTrendSeries,
  filterAndSortLaboratoryResults,
  type LaboratoryRegistryData,
} from "@/services/laboratory.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  LabAbnormalFlag,
  LabQualitativeValue,
  LabResultType,
  LabTestCategory,
  PatientLaboratoryResultRow,
  PatientSelectableRecordSource,
} from "@/types/database";

type LabSortOption = (typeof laboratorySortOptions)[number];

interface LaboratoryRegistryManagerProps {
  data: LaboratoryRegistryData;
  initialAuditHistory: PatientAuditHistoryItem[];
  initialLabResultId?: string;
  initialEncounterId?: string;
}

const initialActionState: LaboratoryActionState = { status: "idle" };

function defaultSelectableSource(
  source: string | null | undefined
): PatientSelectableRecordSource {
  return source === "unknown" ? "unknown" : "patient_reported";
}

function formatLabDisplayValue(row: PatientLaboratoryResultRow): string {
  if (row.result_type === "numeric" && row.numeric_value !== null) {
    return `${row.numeric_value}${row.unit ? ` ${row.unit}` : ""}`;
  }
  if (row.result_type === "qualitative") {
    if (row.qualitative_value) {
      const label = formatLabQualitativeValue(row.qualitative_value);
      return row.result_text &&
        row.result_text.toLowerCase() !== label.toLowerCase()
        ? `${label} (${row.result_text})`
        : label;
    }
    return row.result_text ?? "Recorded";
  }
  return row.result_text ?? "—";
}

export function LaboratoryRegistryManager({
  data,
  initialAuditHistory,
  initialLabResultId,
  initialEncounterId,
}: LaboratoryRegistryManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const todayIso = new Date().toISOString().slice(0, 10);

  // Filters & Trend State
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<LabTestCategory | "all">(
    "all"
  );
  const [resultTypeFilter, setResultTypeFilter] = useState<
    LabResultType | "all"
  >("all");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<LabSortOption>("test_date_desc");

  const defaultTrendTest = useMemo(
    () =>
      data.comparableTests.find((t) => t.numericCount > 0)?.displayName ??
      data.comparableTests[0]?.displayName ??
      "",
    [data.comparableTests]
  );
  const [trendTestName, setTrendTestName] = useState(defaultTrendTest);
  const [trendUnit, setTrendUnit] = useState("");

  // Form State
  const [editorMode, setEditorMode] = useState<"closed" | "add" | "edit">(
    initialEncounterId ? "add" : "closed"
  );
  const [editingRecord, setEditingRecord] =
    useState<PatientLaboratoryResultRow | null>(null);
  const [testName, setTestName] = useState("");
  const [testCategory, setTestCategory] = useState<LabTestCategory>("other");
  const [resultType, setResultType] = useState<LabResultType>("numeric");
  const [numericValue, setNumericValue] = useState("");
  const [resultText, setResultText] = useState("");
  const [qualitativeValue, setQualitativeValue] = useState<
    LabQualitativeValue | ""
  >("");
  const [unit, setUnit] = useState("");
  const [refRangeText, setRefRangeText] = useState("");
  const [refRangeLow, setRefRangeLow] = useState("");
  const [refRangeHigh, setRefRangeHigh] = useState("");
  const [abnormalFlag, setAbnormalFlag] =
    useState<LabAbnormalFlag>("not_specified");
  const [specimenType, setSpecimenType] = useState("");
  const [performingLaboratory, setPerformingLaboratory] = useState("");
  const [orderingClinician, setOrderingClinician] = useState("");
  const [testDate, setTestDate] = useState(todayIso);
  const [resultDate, setResultDate] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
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
    useState<LaboratoryActionState>(initialActionState);

  // Detail & Delete Modals
  const [inspectingId, setInspectingId] = useState<string | null>(
    initialLabResultId ?? null
  );
  const [inspectingAuditItems, setInspectingAuditItems] = useState<
    PatientAuditHistoryItem[]
  >([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [confirmDeleteRecord, setConfirmDeleteRecord] =
    useState<PatientLaboratoryResultRow | null>(null);

  const inspectingRecord = useMemo(
    () =>
      inspectingId
        ? data.results.find((r) => r.id === inspectingId) ?? null
        : null,
    [data.results, inspectingId]
  );

  const filteredResults = useMemo(
    () =>
      filterAndSortLaboratoryResults(data.results, {
        query: searchQuery,
        category: categoryFilter,
        resultType: resultTypeFilter,
        flaggedOnly,
        sortBy,
      }),
    [
      data.results,
      searchQuery,
      categoryFilter,
      resultTypeFilter,
      flaggedOnly,
      sortBy,
    ]
  );

  const trendSeries = useMemo(
    () =>
      trendTestName
        ? buildLaboratoryTrendSeries(
            data.results,
            trendTestName,
            trendUnit || undefined
          )
        : null,
    [data.results, trendTestName, trendUnit]
  );

  function openAddForm() {
    setEditorMode("add");
    setEditingRecord(null);
    setTestName("");
    setTestCategory("other");
    setResultType("numeric");
    setNumericValue("");
    setResultText("");
    setQualitativeValue("");
    setUnit("");
    setRefRangeText("");
    setRefRangeLow("");
    setRefRangeHigh("");
    setAbnormalFlag("not_specified");
    setSpecimenType("");
    setPerformingLaboratory("");
    setOrderingClinician("");
    setTestDate(todayIso);
    setResultDate("");
    setClinicalNotes("");
    setRelatedEncounterId(initialEncounterId ?? "");
    setRelatedDocumentId("");
    setOtherEncounterNote("");
    setOtherDocumentNote("");
    setRecordSource("patient_reported");
    setFormErrors({});
    setActionState(initialActionState);
  }

  function openEditForm(record: PatientLaboratoryResultRow) {
    setEditorMode("edit");
    setEditingRecord(record);
    setTestName(record.test_name);
    setTestCategory(record.test_category);
    setResultType(record.result_type);
    setNumericValue(
      record.numeric_value !== null ? String(record.numeric_value) : ""
    );
    setResultText(record.result_text ?? "");
    setQualitativeValue(record.qualitative_value ?? "");
    setUnit(record.unit ?? "");
    setRefRangeText(record.reference_range_text ?? "");
    setRefRangeLow(
      record.reference_range_low !== null
        ? String(record.reference_range_low)
        : ""
    );
    setRefRangeHigh(
      record.reference_range_high !== null
        ? String(record.reference_range_high)
        : ""
    );
    setAbnormalFlag(record.abnormal_flag);
    setSpecimenType(record.specimen_type ?? "");
    setPerformingLaboratory(record.performing_laboratory ?? "");
    setOrderingClinician(record.ordering_clinician ?? "");
    setTestDate(record.test_date);
    setResultDate(record.result_date ?? "");
    setClinicalNotes(record.clinical_notes ?? "");
    setRelatedEncounterId(record.related_encounter_id ?? "");
    setRelatedDocumentId(record.related_document_id ?? "");
    setOtherEncounterNote("");
    setOtherDocumentNote("");
    setRecordSource(defaultSelectableSource(record.source));
    setFormErrors({});
    setActionState(initialActionState);
    setInspectingId(null);
  }

  async function openInspectRecord(record: PatientLaboratoryResultRow) {
    setInspectingId(record.id);
    setIsLoadingAudit(true);
    setAuditError(null);
    setInspectingAuditItems([]);
    try {
      const res = await loadLaboratoryAuditAction(record.id);
      if (res.status === "success") {
        setInspectingAuditItems(res.items);
      } else {
        setAuditError(res.message ?? "Unable to load laboratory audit trail.");
      }
    } catch {
      setAuditError("Unable to load laboratory audit trail.");
    } finally {
      setIsLoadingAudit(false);
    }
  }

  function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    const combinedClinicalNotes = [clinicalNotes.trim(), ...extraOtherNotes]
      .filter((entry) => entry.length > 0)
      .join("\n")
      .slice(0, 1000);

    const parsed = laboratoryResultCreateSchema.safeParse({
      testName,
      testCategory,
      resultType,
      numericValue,
      resultText,
      qualitativeValue,
      unit,
      referenceRangeText: refRangeText,
      referenceRangeLow: refRangeLow,
      referenceRangeHigh: refRangeHigh,
      abnormalFlag,
      specimenType,
      performingLaboratory,
      orderingClinician,
      testDate,
      resultDate,
      clinicalNotes: combinedClinicalNotes,
      relatedEncounterId: effectiveEncounterId,
      relatedDocumentId: effectiveDocumentId,
      source: recordSource,
    });

    if (!parsed.success) {
      setFormErrors(extractFieldErrors(parsed.error));
      setActionState({
        status: "error",
        message: "Please review the highlighted laboratory fields.",
      });
      return;
    }

    setFormErrors({});
    setActionState(initialActionState);

    const payload = new FormData();
    payload.set("testName", testName);
    payload.set("testCategory", testCategory);
    payload.set("resultType", resultType);
    payload.set("numericValue", numericValue);
    payload.set("resultText", resultText);
    payload.set("qualitativeValue", qualitativeValue);
    payload.set("unit", unit);
    payload.set("referenceRangeText", refRangeText);
    payload.set("referenceRangeLow", refRangeLow);
    payload.set("referenceRangeHigh", refRangeHigh);
    payload.set("abnormalFlag", abnormalFlag);
    payload.set("specimenType", specimenType);
    payload.set("performingLaboratory", performingLaboratory);
    payload.set("orderingClinician", orderingClinician);
    payload.set("testDate", testDate);
    payload.set("resultDate", resultDate);
    payload.set("clinicalNotes", combinedClinicalNotes);
    payload.set("relatedEncounterId", effectiveEncounterId);
    payload.set("relatedDocumentId", effectiveDocumentId);
    payload.set("source", recordSource);

    startTransition(async () => {
      const res =
        editorMode === "edit" && editingRecord
          ? await updateLaboratoryResultAction(editingRecord.id, payload)
          : await createLaboratoryResultAction(payload);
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
      const res = await deleteLaboratoryResultAction(targetId);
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

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PortalPageHeader
        icon={<FlaskConical className="h-6 w-6" />}
        badges={
          <>
            <Badge
              variant="info"
              icon={<FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Lab Results
            </Badge>
            <Badge variant="neutral">Original Values &amp; Units Preserved</Badge>
          </>
        }
        title="Lab Results"
        description="Store numeric, qualitative, and text laboratory results, preserve exact reported reference ranges and units, link original lab PDFs and encounters, and track comparable test trends safely."
        actions={
          <>
            <Link
              href="/portal/measurements"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <span>Open Health Measurements</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Button type="button" onClick={openAddForm}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Lab Result</span>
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
        <Alert variant="error" title="Unable to save laboratory result">
          {actionState.message}
        </Alert>
      ) : null}

      {/* Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Total Lab Results
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.totalCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              {data.comparableTests.length} distinct test{" "}
              {data.comparableTests.length === 1 ? "name" : "names"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Result Formats
            </p>
            <p className="mt-1.5 text-[22px] font-semibold text-primary tabular-nums">
              {data.summary.numericCount} / {data.summary.qualitativeOrTextCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Numeric • Qualitative or text
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Source-Flagged Results
            </p>
            <p className="mt-1.5 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.flaggedCount}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              Only shown when flagged by source report
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-5">
            <p className="text-[12px] font-medium uppercase tracking-wide text-muted">
              Most Recent Test Date
            </p>
            <p className="mt-1.5 text-[18px] font-semibold text-primary tabular-nums">
              {data.summary.mostRecentTestDate
                ? formatDateValue(data.summary.mostRecentTestDate)
                : "None recorded"}
            </p>
            <p className="mt-1 text-[12px] text-secondary">
              {data.summary.verifiedCount} verified •{" "}
              {data.summary.unverifiedCount} patient-entered
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Add / Edit Laboratory Form */}
      {editorMode !== "closed" ? (
        <Card className="border-brand/40 shadow-sm">
          <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border-subtle">
            <div>
              <CardTitle>
                {editorMode === "edit"
                  ? "Edit Laboratory Result"
                  : "Record Laboratory Result"}
              </CardTitle>
              <CardDescription>
                Enter numeric, qualitative, or narrative test findings faithfully
                without altering original units or flags.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setEditorMode("closed")}
              aria-label="Close laboratory form"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSaveSubmit} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  id="lab-name"
                  label="Laboratory Test Name"
                  error={formErrors.testName}
                >
                  <Input
                    id="lab-name"
                    value={testName}
                    onChange={(e) => setTestName(e.target.value)}
                    placeholder="e.g., Hemoglobin A1C, TSH, SARS-CoV-2 PCR"
                    maxLength={160}
                  />
                </FormField>

                <FormField id="lab-cat" label="Test Category">
                  <Select
                    id="lab-cat"
                    value={testCategory}
                    onChange={(e) =>
                      setTestCategory(e.target.value as LabTestCategory)
                    }
                  >
                    {LAB_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField id="lab-result-type" label="Result Format">
                  <Select
                    id="lab-result-type"
                    value={resultType}
                    onChange={(e) =>
                      setResultType(e.target.value as LabResultType)
                    }
                  >
                    {LAB_RESULT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>

                {resultType === "numeric" ? (
                  <>
                    <FormField
                      id="lab-num"
                      label="Numeric Result Value"
                      error={formErrors.numericValue}
                    >
                      <Input
                        id="lab-num"
                        type="number"
                        step="any"
                        value={numericValue}
                        onChange={(e) => setNumericValue(e.target.value)}
                        placeholder="e.g., 5.8"
                      />
                    </FormField>
                    <FormField id="lab-unit" label="Unit" optional error={formErrors.unit}>
                      <Input
                        id="lab-unit"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                        placeholder="e.g., %, mg/dL, mmol/L"
                        maxLength={40}
                      />
                    </FormField>
                  </>
                ) : resultType === "qualitative" ? (
                  <>
                    <FormField
                      id="lab-qual"
                      label="Qualitative Result"
                      error={formErrors.qualitativeValue}
                    >
                      <Select
                        id="lab-qual"
                        value={qualitativeValue}
                        onChange={(e) => {
                          const val = e.target.value as LabQualitativeValue | "";
                          setQualitativeValue(val);
                          if (val && !resultText) {
                            setResultText(formatLabQualitativeValue(val));
                          }
                        }}
                      >
                        <option value="">Select outcome...</option>
                        {LAB_QUALITATIVE_VALUE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    <FormField
                      id="lab-text"
                      label="Exact Reported Wording"
                      optional
                      error={formErrors.resultText}
                    >
                      <Input
                        id="lab-text"
                        value={resultText}
                        onChange={(e) => setResultText(e.target.value)}
                        placeholder="e.g., Negative for antigen"
                        maxLength={500}
                      />
                    </FormField>
                  </>
                ) : (
                  <FormField
                    id="lab-text"
                    label="Text / Narrative Result"
                    error={formErrors.resultText}
                  >
                    <Input
                      id="lab-text"
                      value={resultText}
                      onChange={(e) => setResultText(e.target.value)}
                      placeholder="Exact finding from laboratory report"
                      maxLength={500}
                    />
                  </FormField>
                )}

                <FormField id="lab-flag" label="Reported Abnormal Flag">
                  <Select
                    id="lab-flag"
                    value={abnormalFlag}
                    onChange={(e) =>
                      setAbnormalFlag(e.target.value as LabAbnormalFlag)
                    }
                  >
                    {LAB_ABNORMAL_FLAG_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="lab-ref-text"
                  label="Reference Range (from report)"
                  optional
                >
                  <Input
                    id="lab-ref-text"
                    value={refRangeText}
                    onChange={(e) => setRefRangeText(e.target.value)}
                    placeholder="e.g., 4.0–5.6 %"
                    maxLength={160}
                  />
                </FormField>
                <FormField
                  id="lab-ref-low"
                  label="Reference Lower Bound"
                  optional
                  error={formErrors.referenceRangeLow}
                >
                  <Input
                    id="lab-ref-low"
                    type="number"
                    step="any"
                    value={refRangeLow}
                    onChange={(e) => setRefRangeLow(e.target.value)}
                  />
                </FormField>
                <FormField
                  id="lab-ref-high"
                  label="Reference Upper Bound"
                  optional
                  error={formErrors.referenceRangeHigh}
                >
                  <Input
                    id="lab-ref-high"
                    type="number"
                    step="any"
                    value={refRangeHigh}
                    onChange={(e) => setRefRangeHigh(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField
                  id="lab-test-date"
                  label="Test / Collection Date"
                  error={formErrors.testDate}
                >
                  <Input
                    id="lab-test-date"
                    type="date"
                    max={todayIso}
                    value={testDate}
                    onChange={(e) => setTestDate(e.target.value)}
                  />
                </FormField>
                <FormField
                  id="lab-result-date"
                  label="Result Date"
                  optional
                  error={formErrors.resultDate}
                >
                  <Input
                    id="lab-result-date"
                    type="date"
                    max={todayIso}
                    min={testDate || undefined}
                    value={resultDate}
                    onChange={(e) => setResultDate(e.target.value)}
                  />
                </FormField>
                <FormField id="lab-specimen" label="Specimen" optional>
                  <Input
                    id="lab-specimen"
                    value={specimenType}
                    onChange={(e) => setSpecimenType(e.target.value)}
                    placeholder="e.g., Venous Blood, Serum, Urine"
                    maxLength={100}
                  />
                </FormField>
                <FormField
                  id="lab-facility"
                  label="Laboratory / Provider"
                  optional
                >
                  <Input
                    id="lab-facility"
                    value={performingLaboratory}
                    onChange={(e) => setPerformingLaboratory(e.target.value)}
                    placeholder="e.g., Quest Diagnostics"
                    maxLength={160}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="lab-encounter"
                  label="Associated Medical Encounter"
                  optional
                  helperText={
                    data.encounters.length > 0
                      ? `${data.encounters.length} recorded encounter(s) available, or choose Other.`
                      : "No encounters recorded yet. Choose Other or add one in Encounters."
                  }
                >
                  <Select
                    id="lab-encounter"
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
                  id="lab-document"
                  label="Original Laboratory Report"
                  optional
                  helperText={
                    data.documents.length > 0
                      ? `${data.documents.length} uploaded document(s) available, or choose Other.`
                      : "No documents uploaded yet. Choose Other or upload in Documents."
                  }
                >
                  <Select
                    id="lab-document"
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

                <FormField id="lab-source" label="Record Source">
                  <Select
                    id="lab-source"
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
                      id="lab-other-encounter"
                      label="Other Encounter Details"
                      optional
                    >
                      <Input
                        id="lab-other-encounter"
                        value={otherEncounterNote}
                        onChange={(e) => setOtherEncounterNote(e.target.value)}
                        placeholder="e.g., Outpatient consultation at City Clinic"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}

                  {relatedDocumentId === "__other__" ? (
                    <FormField
                      id="lab-other-document"
                      label="Other Laboratory Report Details"
                      optional
                    >
                      <Input
                        id="lab-other-document"
                        value={otherDocumentNote}
                        onChange={(e) => setOtherDocumentNote(e.target.value)}
                        placeholder="e.g., Printed lab report PDF pending upload"
                        maxLength={160}
                      />
                    </FormField>
                  ) : null}
                </div>
              ) : null}

              <FormField id="lab-notes" label="Clinical Notes" optional>
                <Textarea
                  id="lab-notes"
                  rows={2}
                  value={clinicalNotes}
                  onChange={(e) => setClinicalNotes(e.target.value)}
                  placeholder="Optional fasting conditions or clinician remarks..."
                  maxLength={1000}
                />
              </FormField>

              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={isPending}>
                  {editorMode === "edit"
                    ? "Save Laboratory Changes"
                    : "Save Laboratory Result"}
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

      {/* Comparable Laboratory Test Trend Chart */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <TrendingUp
              className="mt-0.5 h-5 w-5 text-brand shrink-0"
              aria-hidden="true"
            />
            <div>
              <CardTitle>Test-Specific Laboratory Trends</CardTitle>
              <CardDescription>
                Only genuinely comparable numeric results sharing the same unit
                are plotted together.
              </CardDescription>
            </div>
          </div>

          {data.comparableTests.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Select laboratory test to trend"
                value={trendTestName}
                onChange={(e) => {
                  setTrendTestName(e.target.value);
                  setTrendUnit("");
                }}
                className="w-auto min-w-[210px]"
              >
                {data.comparableTests.map((group) => (
                  <option key={group.normalizedName} value={group.displayName}>
                    {group.displayName} ({group.totalCount})
                  </option>
                ))}
              </Select>

              {trendSeries && trendSeries.availableUnits.length > 1 ? (
                <Select
                  aria-label="Select laboratory unit for trend"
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
          ) : null}
        </CardHeader>

        <CardContent className="space-y-3">
          {trendSeries && trendSeries.excludedIncompatibleCount > 0 ? (
            <Alert variant="info" title="Incompatible units separated">
              {trendSeries.excludedIncompatibleCount} numeric result(s) for{" "}
              <strong>{trendSeries.testName}</strong> in other units were
              excluded to avoid distorting the trend. Switch the unit filter
              above to inspect them separately.
            </Alert>
          ) : null}

          {trendSeries ? (
            <TrendLineChart
              title={trendSeries.testName}
              unit={trendSeries.selectedUnit || "value"}
              primarySeriesLabel={trendSeries.testName}
              referenceLow={trendSeries.referenceLow}
              referenceHigh={trendSeries.referenceHigh}
              referenceRangeText={trendSeries.referenceRangeText}
              points={trendSeries.points.map((pt) => ({
                id: pt.id,
                label: trendSeries.testName,
                dateValue: pt.testDate,
                primaryValue: pt.numericValue,
                unit: pt.unit,
                isFlagged:
                  pt.abnormalFlag !== "not_specified" &&
                  pt.abnormalFlag !== "normal",
              }))}
              emptyMessage={
                trendSeries.nonComparableCount > 0
                  ? `"${trendSeries.testName}" contains qualitative or narrative text results only, which cannot be plotted on a numeric axis.`
                  : "Record numeric results for a named test to view historical trends."
              }
            />
          ) : (
            <div className="rounded-xl border border-border-subtle bg-subtle/40 px-4 py-8 text-center text-[13px] text-secondary">
              Record numeric laboratory results to unlock longitudinal test trend
              charts.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Search, Filtering & Historical Lab Records */}
      <Card>
        <CardHeader>
          <CardTitle>Historical Laboratory Results ({filteredResults.length})</CardTitle>
          <CardDescription>
            Filter by category, result format, or abnormal flag, or search test
            names, specimen types, and laboratories.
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
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search test name, lab, specimen, value..."
                aria-label="Search laboratory results"
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                aria-label="Filter by test category"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as LabTestCategory | "all")
                }
              >
                <option value="all">All Categories</option>
                {LAB_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-2">
              <Select
                aria-label="Filter by result format"
                value={resultTypeFilter}
                onChange={(e) =>
                  setResultTypeFilter(e.target.value as LabResultType | "all")
                }
              >
                <option value="all">All Formats</option>
                {LAB_RESULT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-3 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-[13px] text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border text-brand"
                  checked={flaggedOnly}
                  onChange={(e) => setFlaggedOnly(e.target.checked)}
                />
                <span>Flagged only</span>
              </label>

              <Select
                aria-label="Sort laboratory results"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as LabSortOption)}
                className="w-auto"
              >
                <option value="test_date_desc">Newest First</option>
                <option value="test_date_asc">Oldest First</option>
                <option value="name_asc">Test Name (A–Z)</option>
              </Select>
            </div>
          </div>

          {filteredResults.length > 0 ? (
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {filteredResults.map((row) => {
                const enc = row.related_encounter_id
                  ? data.encountersById[row.related_encounter_id]
                  : undefined;
                const doc = row.related_document_id
                  ? data.documentsById[row.related_document_id]
                  : undefined;

                return (
                  <li
                    key={row.id}
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 hover:bg-subtle/40 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-primary">
                          {row.test_name}
                        </span>
                        <Badge variant="info">
                          {formatLabTestCategory(row.test_category)}
                        </Badge>
                        <Badge variant="neutral">
                          {formatLabResultType(row.result_type)}
                        </Badge>
                        {row.abnormal_flag !== "not_specified" ? (
                          <Badge
                            variant={labAbnormalFlagBadgeVariant(
                              row.abnormal_flag
                            )}
                          >
                            {formatLabAbnormalFlag(row.abnormal_flag)}
                          </Badge>
                        ) : null}
                      </div>

                      <p className="text-[17px] font-semibold text-brand tabular-nums">
                        {formatLabDisplayValue(row)}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-secondary tabular-nums">
                        <span>Test date: {formatDateValue(row.test_date)}</span>
                        {row.reference_range_text ? (
                          <span>Reference: {row.reference_range_text}</span>
                        ) : row.reference_range_low !== null &&
                          row.reference_range_high !== null ? (
                          <span>
                            Reference: {row.reference_range_low}–
                            {row.reference_range_high}{" "}
                            {row.unit ?? ""}
                          </span>
                        ) : null}
                        {row.performing_laboratory ? (
                          <span>{row.performing_laboratory}</span>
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
                        source={row.source}
                        verificationStatus={row.verification_status}
                        verifiedAt={row.verified_at}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void openInspectRecord(row)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditForm(row)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-error-text hover:bg-error-bg/50"
                        onClick={() => setConfirmDeleteRecord(row)}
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
              icon={<FlaskConical className="h-5 w-5" aria-hidden="true" />}
              title={
                data.summary.totalCount === 0
                  ? "No laboratory results recorded yet"
                  : "No laboratory results match these filters"
              }
              description={
                data.summary.totalCount === 0
                  ? "Record blood panels, metabolic tests, thyroid panels, or qualitative results with original report links."
                  : "Try clearing your search or resetting category filters."
              }
              action={
                data.summary.totalCount === 0 ? (
                  <Button type="button" size="sm" onClick={openAddForm}>
                    Add First Laboratory Result
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setCategoryFilter("all");
                      setResultTypeFilter("all");
                      setFlaggedOnly(false);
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
        title="Laboratory Change & Provenance Log"
        description="Immutable database record of additions, corrections, and removals preserving prior reported values."
        items={initialAuditHistory}
      />

      {/* Detail Modal */}
      {inspectingRecord ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lab-detail-title"
        >
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
            <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border-subtle">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle id="lab-detail-title">
                    {inspectingRecord.test_name}
                  </CardTitle>
                  {inspectingRecord.abnormal_flag !== "not_specified" ? (
                    <Badge
                      variant={labAbnormalFlagBadgeVariant(
                        inspectingRecord.abnormal_flag
                      )}
                    >
                      {formatLabAbnormalFlag(inspectingRecord.abnormal_flag)}
                    </Badge>
                  ) : null}
                </div>
                <CardDescription>
                  {formatLabTestCategory(inspectingRecord.test_category)} •{" "}
                  {formatLabResultType(inspectingRecord.result_type)}
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setInspectingId(null)}
                aria-label="Close laboratory detail"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </CardHeader>

            <CardContent className="pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ProvenanceBadges
                  source={inspectingRecord.source}
                  verificationStatus={inspectingRecord.verification_status}
                  verifiedAt={inspectingRecord.verified_at}
                  verificationNotes={inspectingRecord.verification_notes}
                />
                <Link
                  href={`/portal/reminders?category=laboratory_test&labResultId=${encodeURIComponent(
                    inspectingRecord.id
                  )}`}
                  className={buttonStyles({ variant: "secondary", size: "sm" })}
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Repeat Lab Reminder</span>
                </Link>
              </div>

              <dl className="grid gap-3 sm:grid-cols-2 rounded-lg border border-border-subtle bg-subtle/40 p-4 text-[13px]">
                <div>
                  <dt className="text-muted font-medium">Reported Result</dt>
                  <dd className="text-[18px] font-semibold text-primary tabular-nums mt-0.5">
                    {formatLabDisplayValue(inspectingRecord)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Reference Range</dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.reference_range_text ??
                      (inspectingRecord.reference_range_low !== null &&
                      inspectingRecord.reference_range_high !== null
                        ? `${inspectingRecord.reference_range_low}–${inspectingRecord.reference_range_high} ${inspectingRecord.unit ?? ""}`
                        : "Not specified")}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Test Date</dt>
                  <dd className="text-primary tabular-nums mt-0.5">
                    {formatDateValue(inspectingRecord.test_date)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Result Date</dt>
                  <dd className="text-primary tabular-nums mt-0.5">
                    {inspectingRecord.result_date
                      ? formatDateValue(inspectingRecord.result_date)
                      : "Not recorded"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">Specimen</dt>
                  <dd className="text-primary mt-0.5">
                    {inspectingRecord.specimen_type ?? "Not specified"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted font-medium">
                    Laboratory / Clinician
                  </dt>
                  <dd className="text-primary mt-0.5">
                    {[
                      inspectingRecord.performing_laboratory,
                      inspectingRecord.ordering_clinician,
                    ]
                      .filter(Boolean)
                      .join(" • ") || "Not specified"}
                  </dd>
                </div>
                {inspectingRecord.clinical_notes ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted font-medium">Clinical Notes</dt>
                    <dd className="text-primary mt-0.5">
                      {inspectingRecord.clinical_notes}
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
                    <p className="text-[12px] text-muted">
                      Original Laboratory Report
                    </p>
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
                    Preview Lab Report
                  </Link>
                </div>
              ) : null}

              {isLoadingAudit ? (
                <p className="text-[13px] text-secondary">
                  Loading laboratory audit trail...
                </p>
              ) : auditError ? (
                <Alert variant="caution" title="Audit trail unavailable">
                  {auditError}
                </Alert>
              ) : (
                <RecordAuditHistoryCard
                  title="Laboratory Result Edit History"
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
          aria-labelledby="lab-delete-title"
        >
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader className="border-b border-border-subtle">
              <CardTitle id="lab-delete-title">
                Remove laboratory result?
              </CardTitle>
              <CardDescription>
                {confirmDeleteRecord.test_name} •{" "}
                {formatLabDisplayValue(confirmDeleteRecord)}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              <p className="text-[14px] text-secondary">
                Removing this entry deletes it from your active list while
                recording the action in your audit log.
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
                  Remove Lab Result
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
