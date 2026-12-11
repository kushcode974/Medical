"use client";

import { useState, type FormEvent } from "react";
import { Save, X } from "lucide-react";
import {
  Alert,
  Button,
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import {
  createEncounterAction,
  updateEncounterAction,
  type EncounterActionState,
} from "@/app/(portal)/portal/encounters/actions";
import { PATIENT_SELECTABLE_SOURCE_OPTIONS } from "@/lib/provenance/provenance";
import { extractFieldErrors } from "@/lib/validations/auth";
import {
  ENCOUNTER_EDITABLE_STATUSES,
  ENCOUNTER_STATUS_OPTIONS,
  ENCOUNTER_TYPE_OPTIONS,
  encounterCreateSchema,
} from "@/lib/validations/encounters";
import type { MedicalEncounterRow } from "@/types/database";

interface EncounterFormModalProps {
  mode: "create" | "edit";
  encounter?: MedicalEncounterRow | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function EncounterFormModal({
  mode,
  encounter,
  onClose,
  onSaved,
}: EncounterFormModalProps) {
  const [encounterType, setEncounterType] = useState<string>(
    encounter?.encounter_type ?? "clinic_consultation"
  );
  const [title, setTitle] = useState(encounter?.title ?? "");
  const [status, setStatus] = useState<string>(
    encounter?.status ?? "completed"
  );
  const [encounterDate, setEncounterDate] = useState(
    encounter?.encounter_date ?? ""
  );
  const [encounterEndDate, setEncounterEndDate] = useState(
    encounter?.encounter_end_date ?? ""
  );
  const [admissionDate, setAdmissionDate] = useState(
    encounter?.admission_date ?? ""
  );
  const [dischargeDate, setDischargeDate] = useState(
    encounter?.discharge_date ?? ""
  );
  const [facilityName, setFacilityName] = useState(
    encounter?.facility_name ?? ""
  );
  const [department, setDepartment] = useState(encounter?.department ?? "");
  const [clinicianName, setClinicianName] = useState(
    encounter?.clinician_name ?? ""
  );
  const [clinicianSpecialty, setClinicianSpecialty] = useState(
    encounter?.clinician_specialty ?? ""
  );
  const [reasonForVisit, setReasonForVisit] = useState(
    encounter?.reason_for_visit ?? ""
  );
  const [chiefComplaint, setChiefComplaint] = useState(
    encounter?.chief_complaint ?? ""
  );
  const [symptoms, setSymptoms] = useState(encounter?.symptoms ?? "");
  const [clinicalSummary, setClinicalSummary] = useState(
    encounter?.clinical_summary ?? ""
  );
  const [treatmentSummary, setTreatmentSummary] = useState(
    encounter?.treatment_summary ?? ""
  );
  const [outcomeNotes, setOutcomeNotes] = useState(
    encounter?.outcome_notes ?? ""
  );
  const [followUpInstructions, setFollowUpInstructions] = useState(
    encounter?.follow_up_instructions ?? ""
  );
  const [followUpDate, setFollowUpDate] = useState(
    encounter?.follow_up_date ?? ""
  );
  const [patientNotes, setPatientNotes] = useState(
    encounter?.patient_notes ?? ""
  );
  const [source, setSource] = useState<string>(
    encounter?.source === "unknown" ? "unknown" : "patient_reported"
  );
  const [sourceDetails, setSourceDetails] = useState(
    encounter?.source_details ?? ""
  );

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const editableStatusOptions = ENCOUNTER_STATUS_OPTIONS.filter((opt) =>
    (ENCOUNTER_EDITABLE_STATUSES as readonly string[]).includes(opt.value)
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) {
      return;
    }

    const clientCheck = encounterCreateSchema.safeParse({
      encounterType,
      title,
      encounterDate,
      encounterEndDate,
      admissionDate,
      dischargeDate,
      status,
      facilityName,
      department,
      clinicianName,
      clinicianSpecialty,
      reasonForVisit,
      chiefComplaint,
      symptoms,
      clinicalSummary,
      treatmentSummary,
      outcomeNotes,
      followUpInstructions,
      followUpDate,
      patientNotes,
      source,
      sourceDetails,
    });

    if (!clientCheck.success) {
      setFieldErrors(extractFieldErrors(clientCheck.error));
      setSubmitError("Please review the highlighted encounter fields.");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setIsSaving(true);

    const payload = new FormData();
    payload.set("encounterType", encounterType);
    payload.set("title", title);
    payload.set("status", status);
    payload.set("encounterDate", encounterDate);
    payload.set("encounterEndDate", encounterEndDate);
    payload.set("admissionDate", admissionDate);
    payload.set("dischargeDate", dischargeDate);
    payload.set("facilityName", facilityName);
    payload.set("department", department);
    payload.set("clinicianName", clinicianName);
    payload.set("clinicianSpecialty", clinicianSpecialty);
    payload.set("reasonForVisit", reasonForVisit);
    payload.set("chiefComplaint", chiefComplaint);
    payload.set("symptoms", symptoms);
    payload.set("clinicalSummary", clinicalSummary);
    payload.set("treatmentSummary", treatmentSummary);
    payload.set("outcomeNotes", outcomeNotes);
    payload.set("followUpInstructions", followUpInstructions);
    payload.set("followUpDate", followUpDate);
    payload.set("patientNotes", patientNotes);
    payload.set("source", source);
    payload.set("sourceDetails", sourceDetails);

    let result: EncounterActionState;
    try {
      result =
        mode === "edit" && encounter
          ? await updateEncounterAction(encounter.id, payload)
          : await createEncounterAction(payload);
    } catch {
      setIsSaving(false);
      setSubmitError("Unable to save this encounter right now. Please retry.");
      return;
    }

    setIsSaving(false);
    if (result.status !== "success") {
      setFieldErrors(result.fieldErrors ?? {});
      setSubmitError(result.message ?? "Unable to save encounter.");
      return;
    }

    onSaved(
      result.message ??
        (mode === "edit"
          ? "Medical encounter updated."
          : "Medical encounter added.")
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="encounter-form-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-surface shadow-modal">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-border bg-surface px-6 py-4">
          <div>
            <h2
              id="encounter-form-modal-title"
              className="text-[18px] font-semibold text-primary"
            >
              {mode === "edit"
                ? "Edit Medical Encounter"
                : "Record Medical Encounter"}
            </h2>
            <p className="text-[13px] text-secondary">
              Patient-entered records are stored privately as unverified until
              reviewed by a clinician.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close encounter form"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          {submitError ? (
            <Alert variant="error" title="Could not save encounter">
              {submitError}
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="enc-type"
              label="Encounter Type"
              error={fieldErrors.encounterType}
            >
              <Select
                id="enc-type"
                value={encounterType}
                onChange={(e) => setEncounterType(e.target.value)}
                hasError={Boolean(fieldErrors.encounterType)}
              >
                {ENCOUNTER_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="enc-status"
              label="Encounter Status"
              error={fieldErrors.status}
            >
              <Select
                id="enc-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                hasError={Boolean(fieldErrors.status)}
              >
                {editableStatusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField
            id="enc-title"
            label="Encounter Title"
            helperText="Clear summary title such as Cardiology Consultation or City Hospital ER Visit."
            error={fieldErrors.title}
          >
            <Input
              id="enc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Cardiology Follow-up Consultation"
              maxLength={160}
              hasError={Boolean(fieldErrors.title)}
            />
          </FormField>

          <div className="rounded-lg border border-border-subtle bg-subtle/50 p-4 space-y-4">
            <p className="text-[13px] font-semibold text-primary">
              Encounter & Hospital Dates
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="enc-date"
                label="Encounter Date"
                error={fieldErrors.encounterDate}
              >
                <Input
                  id="enc-date"
                  type="date"
                  value={encounterDate}
                  onChange={(e) => setEncounterDate(e.target.value)}
                  hasError={Boolean(fieldErrors.encounterDate)}
                />
              </FormField>

              <FormField
                id="enc-end-date"
                label="Encounter End Date"
                optional
                helperText="Optional (multi-day visits)."
                error={fieldErrors.encounterEndDate}
              >
                <Input
                  id="enc-end-date"
                  type="date"
                  value={encounterEndDate}
                  onChange={(e) => setEncounterEndDate(e.target.value)}
                  hasError={Boolean(fieldErrors.encounterEndDate)}
                />
              </FormField>

              <FormField
                id="enc-admission-date"
                label="Admission Date"
                optional
                helperText="For hospital stays."
                error={fieldErrors.admissionDate}
              >
                <Input
                  id="enc-admission-date"
                  type="date"
                  value={admissionDate}
                  onChange={(e) => setAdmissionDate(e.target.value)}
                  hasError={Boolean(fieldErrors.admissionDate)}
                />
              </FormField>

              <FormField
                id="enc-discharge-date"
                label="Discharge Date"
                optional
                helperText="For completed hospital stays."
                error={fieldErrors.dischargeDate}
              >
                <Input
                  id="enc-discharge-date"
                  type="date"
                  value={dischargeDate}
                  onChange={(e) => setDischargeDate(e.target.value)}
                  hasError={Boolean(fieldErrors.dischargeDate)}
                />
              </FormField>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="enc-facility"
              label="Facility / Hospital / Clinic"
              optional
              error={fieldErrors.facilityName}
            >
              <Input
                id="enc-facility"
                value={facilityName}
                onChange={(e) => setFacilityName(e.target.value)}
                placeholder="e.g., St. Jude Medical Center"
                maxLength={160}
                hasError={Boolean(fieldErrors.facilityName)}
              />
            </FormField>

            <FormField
              id="enc-department"
              label="Department"
              optional
              error={fieldErrors.department}
            >
              <Input
                id="enc-department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g., Outpatient Cardiology"
                maxLength={120}
                hasError={Boolean(fieldErrors.department)}
              />
            </FormField>

            <FormField
              id="enc-clinician"
              label="Clinician Name"
              optional
              error={fieldErrors.clinicianName}
            >
              <Input
                id="enc-clinician"
                value={clinicianName}
                onChange={(e) => setClinicianName(e.target.value)}
                placeholder="e.g., Dr. Elena Morales"
                maxLength={120}
                hasError={Boolean(fieldErrors.clinicianName)}
              />
            </FormField>

            <FormField
              id="enc-specialty"
              label="Clinician Specialty"
              optional
              error={fieldErrors.clinicianSpecialty}
            >
              <Input
                id="enc-specialty"
                value={clinicianSpecialty}
                onChange={(e) => setClinicianSpecialty(e.target.value)}
                placeholder="e.g., Internal Medicine"
                maxLength={120}
                hasError={Boolean(fieldErrors.clinicianSpecialty)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="enc-reason"
              label="Reason for Visit"
              optional
              error={fieldErrors.reasonForVisit}
            >
              <Textarea
                id="enc-reason"
                rows={2}
                value={reasonForVisit}
                onChange={(e) => setReasonForVisit(e.target.value)}
                placeholder="Primary purpose of the visit or admission..."
                maxLength={500}
                hasError={Boolean(fieldErrors.reasonForVisit)}
              />
            </FormField>

            <FormField
              id="enc-complaint"
              label="Chief Complaint"
              optional
              error={fieldErrors.chiefComplaint}
            >
              <Textarea
                id="enc-complaint"
                rows={2}
                value={chiefComplaint}
                onChange={(e) => setChiefComplaint(e.target.value)}
                placeholder="Main concern reported during the visit..."
                maxLength={500}
                hasError={Boolean(fieldErrors.chiefComplaint)}
              />
            </FormField>
          </div>

          <FormField
            id="enc-symptoms"
            label="Symptoms"
            optional
            error={fieldErrors.symptoms}
          >
            <Textarea
              id="enc-symptoms"
              rows={2}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="Symptoms experienced leading up to or during this encounter..."
              maxLength={1000}
              hasError={Boolean(fieldErrors.symptoms)}
            />
          </FormField>

          <FormField
            id="enc-summary"
            label="Clinical Summary"
            optional
            error={fieldErrors.clinicalSummary}
          >
            <Textarea
              id="enc-summary"
              rows={3}
              value={clinicalSummary}
              onChange={(e) => setClinicalSummary(e.target.value)}
              placeholder="Key findings, assessments, tests performed, or consultation overview..."
              maxLength={4000}
              hasError={Boolean(fieldErrors.clinicalSummary)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="enc-treatment"
              label="Treatment Summary"
              optional
              error={fieldErrors.treatmentSummary}
            >
              <Textarea
                id="enc-treatment"
                rows={3}
                value={treatmentSummary}
                onChange={(e) => setTreatmentSummary(e.target.value)}
                placeholder="Procedures, therapies, or medication adjustments discussed..."
                maxLength={2000}
                hasError={Boolean(fieldErrors.treatmentSummary)}
              />
            </FormField>

            <FormField
              id="enc-outcome"
              label="Outcome Notes"
              optional
              error={fieldErrors.outcomeNotes}
            >
              <Textarea
                id="enc-outcome"
                rows={3}
                value={outcomeNotes}
                onChange={(e) => setOutcomeNotes(e.target.value)}
                placeholder="Condition at discharge or conclusion of the encounter..."
                maxLength={2000}
                hasError={Boolean(fieldErrors.outcomeNotes)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="enc-followup-instructions"
              label="Follow-up Instructions"
              optional
              error={fieldErrors.followUpInstructions}
            >
              <Textarea
                id="enc-followup-instructions"
                rows={2}
                value={followUpInstructions}
                onChange={(e) => setFollowUpInstructions(e.target.value)}
                placeholder="Next steps, precautions, or follow-up labs recommended..."
                maxLength={2000}
                hasError={Boolean(fieldErrors.followUpInstructions)}
              />
            </FormField>

            <FormField
              id="enc-followup-date"
              label="Recommended Follow-up Date"
              optional
              error={fieldErrors.followUpDate}
            >
              <Input
                id="enc-followup-date"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                hasError={Boolean(fieldErrors.followUpDate)}
              />
            </FormField>
          </div>

          <FormField
            id="enc-patient-notes"
            label="Patient Notes"
            optional
            error={fieldErrors.patientNotes}
          >
            <Textarea
              id="enc-patient-notes"
              rows={2}
              value={patientNotes}
              onChange={(e) => setPatientNotes(e.target.value)}
              placeholder="Personal reminders or context for future visits..."
              maxLength={2000}
              hasError={Boolean(fieldErrors.patientNotes)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="enc-source"
              label="Information Source"
              helperText="Patients may classify records as Patient Reported or Unknown."
              error={fieldErrors.source}
            >
              <Select
                id="enc-source"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                {PATIENT_SELECTABLE_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              id="enc-source-details"
              label="Source Details"
              optional
              error={fieldErrors.sourceDetails}
            >
              <Input
                id="enc-source-details"
                value={sourceDetails}
                onChange={(e) => setSourceDetails(e.target.value)}
                placeholder="e.g., Recalled from paper discharge packet"
                maxLength={500}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button type="submit" loading={isSaving}>
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>
                {mode === "edit" ? "Save Encounter Changes" : "Save Encounter"}
              </span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
