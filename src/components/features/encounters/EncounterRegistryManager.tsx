"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Calendar,
  ClipboardList,
  Eye,
  FileText,
  History,
  MapPin,
  Pill,
  Plus,
  Search,
  Stethoscope,
} from "lucide-react";
import { loadEncounterAuditHistoryAction } from "@/app/(portal)/portal/encounters/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  ProvenanceBadges,
  RecordAuditHistoryCard,
  Select,
  Spinner,
} from "@/components/ui";
import {
  encounterStatusBadgeVariant,
  formatDateValue,
  formatEncounterStatus,
  formatEncounterType,
} from "@/lib/utils/format";
import {
  ENCOUNTER_STATUS_OPTIONS,
  ENCOUNTER_TYPE_OPTIONS,
  type encounterSortOptions,
} from "@/lib/validations/encounters";
import {
  filterAndSortEncounters,
  type EncounterRegistryData,
} from "@/services/encounters.service";
import type { PatientAuditHistoryItem } from "@/services/provenance-audit.service";
import type {
  EncounterStatus,
  EncounterType,
  MedicalEncounterRow,
} from "@/types/database";
import { EncounterDetailModal } from "./EncounterDetailModal";
import { EncounterFormModal } from "./EncounterFormModal";

type EncounterSortOption = (typeof encounterSortOptions)[number];

interface EncounterRegistryManagerProps {
  data: EncounterRegistryData;
  initialAuditHistory: PatientAuditHistoryItem[];
  initialEncounterId?: string;
}

export function EncounterRegistryManager({
  data,
  initialAuditHistory,
  initialEncounterId,
}: EncounterRegistryManagerProps) {
  const router = useRouter();
  const [isRefreshing, startRefreshTransition] = useTransition();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<EncounterStatus | "all">(
    "all"
  );
  const [typeFilter, setTypeFilter] = useState<EncounterType | "all">("all");
  const [includeArchived, setIncludeArchived] = useState(() => {
    if (!initialEncounterId) return false;
    const target = data.encounters.find((enc) => enc.id === initialEncounterId);
    return Boolean(
      target &&
        (target.status === "archived" || target.status === "entered_in_error")
    );
  });
  const [sortBy, setSortBy] = useState<EncounterSortOption>("date_desc");

  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingEncounter, setEditingEncounter] =
    useState<MedicalEncounterRow | null>(null);
  const [inspectingEncounterId, setInspectingEncounterId] = useState<
    string | null
  >(() => {
    if (
      initialEncounterId &&
      data.encounters.some((enc) => enc.id === initialEncounterId)
    ) {
      return initialEncounterId;
    }
    return null;
  });
  const [auditHistory, setAuditHistory] = useState<PatientAuditHistoryItem[]>(
    initialAuditHistory
  );

  const visibleEncounters = useMemo(
    () =>
      filterAndSortEncounters(data.encounters, {
        query,
        status: statusFilter,
        encounterType: typeFilter,
        includeArchived,
        sortBy,
      }),
    [data.encounters, query, statusFilter, typeFilter, includeArchived, sortBy]
  );

  const inspectingEncounter = useMemo(
    () =>
      data.encounters.find((e) => e.id === inspectingEncounterId) ?? null,
    [data.encounters, inspectingEncounterId]
  );

  async function refreshAll(message: string, closeDetail?: boolean) {
    setBannerMessage(message);
    setRefreshError(null);
    if (closeDetail) {
      setInspectingEncounterId(null);
    }
    startRefreshTransition(() => {
      router.refresh();
    });
    try {
      const historyRes = await loadEncounterAuditHistoryAction();
      if (historyRes.status === "success") {
        setAuditHistory(historyRes.items);
      } else {
        setRefreshError(
          historyRes.message ?? "Unable to refresh encounter audit history."
        );
      }
    } catch {
      setRefreshError("Unable to refresh encounter audit history.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <PortalPageHeader
        icon={<Stethoscope className="h-6 w-6" />}
        badges={
          <Badge variant="info" icon={<Stethoscope className="h-3.5 w-3.5" />}>
            Longitudinal Visit History
          </Badge>
        }
        title="Visit Records"
        description="Track hospital admissions, clinic consultations, emergency visits, diagnostic appointments, and linked conditions, medications, and documents."
        actions={
          <Button
            type="button"
            onClick={() => {
              setEditingEncounter(null);
              setModalMode("create");
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Encounter</span>
          </Button>
        }
      />

      {bannerMessage ? (
        <Alert variant="verified" title="Encounter history updated">
          {bannerMessage}
        </Alert>
      ) : null}

      {refreshError ? (
        <Alert variant="error" title="Audit refresh error">
          {refreshError}
        </Alert>
      ) : null}

      {/* Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Active & Planned Visits
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.activeCount}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              {data.summary.completedCount} completed •{" "}
              {data.summary.plannedCount} planned
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Most Recent Encounter
            </p>
            <p className="mt-1 truncate text-[16px] font-semibold text-primary">
              {data.summary.mostRecentEncounter
                ? data.summary.mostRecentEncounter.title
                : "None recorded"}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary tabular-nums">
              {data.summary.mostRecentEncounter
                ? formatDateValue(data.summary.mostRecentEncounter.encounter_date)
                : "Add your first medical visit"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Archived / Entered in Error
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.archivedCount + data.summary.enteredInErrorCount}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              {data.summary.archivedCount} archived •{" "}
              {data.summary.enteredInErrorCount} entered in error
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-[12px] font-medium text-muted">
              Verification Status
            </p>
            <p className="mt-1 text-[24px] font-semibold text-primary tabular-nums">
              {data.summary.verifiedCount} / {data.summary.totalCount}
            </p>
            <p className="mt-0.5 text-[12px] text-secondary">
              {data.summary.unverifiedCount} patient-entered or unverified
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Search & Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-[16px]">Filter Encounters</CardTitle>
          <CardDescription>
            Search across encounter titles, clinicians, facilities, symptoms,
            and clinical summaries.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="relative md:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by title, facility, clinician, reason..."
                className="pl-9"
                aria-label="Search medical encounters"
              />
            </div>

            <Select
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as EncounterType | "all")
              }
              aria-label="Filter by encounter type"
            >
              <option value="all">All encounter types</option>
              {ENCOUNTER_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>

            <Select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as EncounterStatus | "all")
              }
              aria-label="Filter by encounter status"
            >
              <option value="all">Default statuses</option>
              {ENCOUNTER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-lg border border-border-strong bg-subtle p-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setIncludeArchived(false);
                  }}
                  className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer ${
                    statusFilter !== "archived" && !includeArchived
                      ? "bg-brand text-white shadow-sm"
                      : "text-secondary hover:bg-light-blue hover:text-brand"
                  }`}
                >
                  Active & Planned ({data.summary.activeCount + data.summary.cancelledCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("archived");
                    setIncludeArchived(true);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer ${
                    statusFilter === "archived"
                      ? "bg-brand text-white shadow-sm"
                      : "text-secondary hover:bg-light-blue hover:text-brand"
                  }`}
                >
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Archived ({data.summary.archivedCount})</span>
                </button>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-secondary">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border text-brand focus:ring-brand"
                  checked={includeArchived}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeArchived(checked);
                    if (!checked && (statusFilter === "archived" || statusFilter === "entered_in_error")) {
                      setStatusFilter("all");
                    }
                  }}
                />
                <span>Include archived & entered-in-error</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="enc-sort-select"
                className="text-[12px] font-medium text-muted"
              >
                Sort by
              </label>
              <Select
                id="enc-sort-select"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as EncounterSortOption)
                }
                className="w-auto min-w-[180px]"
              >
                <option value="date_desc">Encounter date — newest</option>
                <option value="date_asc">Encounter date — oldest</option>
                <option value="updated_desc">Recently updated</option>
                <option value="title_asc">Title — alphabetical</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Chronological Encounters List */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Chronological Encounter Timeline</CardTitle>
            <CardDescription>
              Showing {visibleEncounters.length} of {data.summary.totalCount}{" "}
              recorded encounters. Select an encounter to manage linked
              conditions, medication events, and medical documents.
            </CardDescription>
          </div>
          {isRefreshing ? (
            <div className="inline-flex items-center gap-2 text-[13px] text-brand">
              <Spinner size="sm" label="Updating encounter list" />
              <span>Updating...</span>
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          {visibleEncounters.length > 0 ? (
            <ul className="space-y-4">
              {visibleEncounters.map((encounter) => {
                const condLinks =
                  data.conditionLinksByEncounter[encounter.id] ?? [];
                const medEvents =
                  data.medicationEventsByEncounter[encounter.id] ?? [];
                const docs =
                  data.linkedDocumentsByEncounter[encounter.id] ?? [];

                return (
                  <li
                    key={encounter.id}
                    className={`rounded-xl border p-5 transition-colors ${
                      encounter.status === "entered_in_error"
                        ? "border-danger/30 bg-danger-bg/25"
                        : encounter.status === "archived"
                          ? "border-border-subtle bg-subtle/60"
                          : "border-border bg-surface hover:border-brand/40"
                    }`}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="info">
                            {formatEncounterType(encounter.encounter_type)}
                          </Badge>
                          <Badge
                            variant={encounterStatusBadgeVariant(
                              encounter.status
                            )}
                          >
                            {formatEncounterStatus(encounter.status)}
                          </Badge>
                          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-secondary tabular-nums">
                            <Calendar
                              className="h-3.5 w-3.5 text-muted"
                              aria-hidden="true"
                            />
                            {formatDateValue(encounter.encounter_date)}
                            {encounter.encounter_end_date
                              ? ` – ${formatDateValue(encounter.encounter_end_date)}`
                              : ""}
                          </span>
                        </div>

                        <h3 className="text-[17px] font-semibold text-primary">
                          {encounter.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-secondary">
                          {encounter.facility_name ? (
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin
                                className="h-3.5 w-3.5 text-muted"
                                aria-hidden="true"
                              />
                              {encounter.facility_name}
                              {encounter.department
                                ? ` (${encounter.department})`
                                : ""}
                            </span>
                          ) : null}

                          {encounter.clinician_name ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Stethoscope
                                className="h-3.5 w-3.5 text-muted"
                                aria-hidden="true"
                              />
                              {encounter.clinician_name}
                              {encounter.clinician_specialty
                                ? ` • ${encounter.clinician_specialty}`
                                : ""}
                            </span>
                          ) : null}
                        </div>

                        {encounter.reason_for_visit ||
                        encounter.clinical_summary ? (
                          <p className="line-clamp-2 text-[14px] text-secondary">
                            {encounter.reason_for_visit ??
                              encounter.clinical_summary}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-3 text-[12px] text-secondary pt-0.5">
                          <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-subtle px-2 py-0.5">
                            <ClipboardList
                              className="h-3 w-3 text-brand"
                              aria-hidden="true"
                            />
                            {condLinks.length}{" "}
                            {condLinks.length === 1
                              ? "condition"
                              : "conditions"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-subtle px-2 py-0.5">
                            <Pill
                              className="h-3 w-3 text-brand"
                              aria-hidden="true"
                            />
                            {medEvents.length}{" "}
                            {medEvents.length === 1
                              ? "medication event"
                              : "medication events"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-subtle px-2 py-0.5">
                            <FileText
                              className="h-3 w-3 text-brand"
                              aria-hidden="true"
                            />
                            {docs.length}{" "}
                            {docs.length === 1 ? "document" : "documents"}
                          </span>
                        </div>

                        <ProvenanceBadges
                          source={encounter.source}
                          verificationStatus={encounter.verification_status}
                          verifiedAt={encounter.verified_at}
                          verificationNotes={encounter.verification_notes}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setInspectingEncounterId(encounter.id)}
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                          <span>Inspect & Link Records</span>
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={
                data.summary.totalCount === 0 ? (
                  <Stethoscope className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <History className="h-6 w-6" aria-hidden="true" />
                )
              }
              title={
                data.summary.totalCount === 0
                  ? "No medical encounters recorded yet"
                  : "No encounters match your current filters"
              }
              description={
                data.summary.totalCount === 0
                  ? "Record hospital stays, clinic consultations, ER visits, or telehealth appointments to build an organized visit timeline."
                  : "Clear your search or enable archived and entered-in-error encounters to see hidden visits."
              }
              action={
                data.summary.totalCount === 0 ? (
                  <Button
                    type="button"
                    onClick={() => {
                      setEditingEncounter(null);
                      setModalMode("create");
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Add First Encounter</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setQuery("");
                      setStatusFilter("all");
                      setTypeFilter("all");
                      setIncludeArchived(true);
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
        title="Encounter Audit & Provenance Log"
        description="Immutable database-captured history of encounter creations, edits, archival, condition links, and append-only medication lifecycle events."
        items={auditHistory}
        emptyTitle="No encounter audit activity yet"
        emptyDescription="Actions taken on your medical encounters will be recorded automatically here."
      />

      {/* Create / Edit Modal */}
      {modalMode ? (
        <EncounterFormModal
          mode={modalMode}
          encounter={editingEncounter}
          onClose={() => {
            setModalMode(null);
            setEditingEncounter(null);
          }}
          onSaved={(msg) => {
            setModalMode(null);
            setEditingEncounter(null);
            void refreshAll(msg);
          }}
        />
      ) : null}

      {/* Detail Inspection Modal */}
      {inspectingEncounter ? (
        <EncounterDetailModal
          encounter={inspectingEncounter}
          conditionLinks={
            data.conditionLinksByEncounter[inspectingEncounter.id] ?? []
          }
          medicationEvents={
            data.medicationEventsByEncounter[inspectingEncounter.id] ?? []
          }
          linkedDocuments={
            data.linkedDocumentsByEncounter[inspectingEncounter.id] ?? []
          }
          linkedMeasurements={
            data.linkedMeasurementsByEncounter[inspectingEncounter.id] ?? []
          }
          linkedLabResults={
            data.linkedLabResultsByEncounter[inspectingEncounter.id] ?? []
          }
          allConditions={data.conditions}
          allMedications={data.medications}
          allDocuments={data.documents}
          onClose={() => setInspectingEncounterId(null)}
          onEdit={() => {
            setEditingEncounter(inspectingEncounter);
            setInspectingEncounterId(null);
            setModalMode("edit");
          }}
          onMutated={(msg, closeModal) => {
            void refreshAll(msg, closeModal);
          }}
        />
      ) : null}
    </div>
  );
}
