import { describe, expect, it } from "vitest";
import {
  computePostDeletePagination,
  getEmptyLibraryStateKind,
  getResultRange,
  getTotalPages,
  mapLibraryActionError,
  prefillEditFormValues,
  validateEditMetadataValues,
} from "@/components/features/documents/library-state";
import type { MedicalDocumentSummary } from "@/services/medical-documents.service";

const sampleSummary: MedicalDocumentSummary = {
  id: "33333333-3333-4333-8333-333333333333",
  patient_id: "22222222-2222-4222-8222-222222222222",
  related_condition_id: "44444444-4444-4444-8444-444444444444",
  related_allergy_id: null,
  related_medication_id: null,
  related_encounter_id: null,
  title: "Chest X-Ray Report",
  category: "imaging_reports",
  original_filename: "chest-xray.png",
  mime_type: "image/png",
  file_size: 256000,
  document_date: "2026-09-10",
  issuing_organization: "Sterling Hospital",
  issuing_authority: "Radiology Dept",
  description: "Clear baseline film",
  source: "hospital_record",
  verification_status: "unverified",
  verified_by: null,
  verified_at: null,
  verification_notes: null,
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

describe("Stage 6C library state, pagination, and empty states", () => {
  it("distinguishes no_documents, no_search_results, and no_category_results empty states", () => {
    expect(
      getEmptyLibraryStateKind({ itemCount: 2, query: "", category: "all" })
    ).toBe("has_results");

    expect(
      getEmptyLibraryStateKind({ itemCount: 0, query: "", category: "all" })
    ).toBe("no_documents");

    expect(
      getEmptyLibraryStateKind({
        itemCount: 0,
        query: "ultrasound",
        category: "all",
      })
    ).toBe("no_search_results");

    expect(
      getEmptyLibraryStateKind({
        itemCount: 0,
        query: "",
        category: "prescriptions",
      })
    ).toBe("no_category_results");
  });

  it("calculates pagination bounds and result ranges accurately", () => {
    expect(getTotalPages(0, 10)).toBe(1);
    expect(getTotalPages(25, 10)).toBe(3);
    expect(getResultRange(1, 10, 25)).toEqual({ start: 1, end: 10 });
    expect(getResultRange(3, 10, 25)).toEqual({ start: 21, end: 25 });
    expect(getResultRange(1, 10, 0)).toEqual({ start: 0, end: 0 });
  });
});

describe("Stage 6C metadata prefill, edit validation, and error mapping", () => {
  it("prefills all editable metadata fields from an existing document summary and clamps restricted sources to unknown", () => {
    const prefilled = prefillEditFormValues(sampleSummary);
    expect(prefilled).toEqual({
      title: "Chest X-Ray Report",
      category: "imaging_reports",
      source: "unknown",
      documentDate: "2026-09-10",
      issuingOrganization: "Sterling Hospital",
      issuingAuthority: "Radiology Dept",
      description: "Clear baseline film",
      relatedConditionId: "44444444-4444-4444-8444-444444444444",
      relatedAllergyId: "",
      relatedMedicationId: "",
      relatedEncounterId: "",
    });
  });

  it("rejects invalid title, future dates, and invalid category during metadata edit validation", () => {
    const base = prefillEditFormValues(sampleSummary);

    const badTitle = validateEditMetadataValues({ ...base, title: "A" });
    expect(badTitle.valid).toBe(false);
    expect(badTitle.fieldErrors.title).toBeTruthy();

    const futureDate = validateEditMetadataValues({
      ...base,
      documentDate: "2099-12-31",
    });
    expect(futureDate.valid).toBe(false);
    expect(futureDate.fieldErrors.documentDate).toBeTruthy();

    const badCategory = validateEditMetadataValues({
      ...base,
      category: "invalid_enum" as unknown as typeof base.category,
    });
    expect(badCategory.valid).toBe(false);
    expect(badCategory.fieldErrors.category).toBeTruthy();
  });

  it("maps expired sessions, ownership failures, and signed URL failures safely", () => {
    const authErr = mapLibraryActionError({ code: "authentication_failure" });
    expect(authErr.isAuthExpired).toBe(true);

    const ownershipErr = mapLibraryActionError({ code: "ownership_failure" });
    expect(ownershipErr.isAuthExpired).toBe(false);
    expect(ownershipErr.title).toBe("Document unavailable");

    const signedErr = mapLibraryActionError({ code: "signed_url_failure" });
    expect(signedErr.title).toBe("Temporary link unavailable");

    const storageDelErr = mapLibraryActionError({
      code: "storage_deletion_failure",
      message: "internal storage message",
    });
    expect(storageDelErr.partialFailure).toBe(false);
    expect(storageDelErr.title).toBe("Could not remove stored file");
    expect(storageDelErr.message).not.toContain("internal storage message");

    const partialDelErr = mapLibraryActionError({
      code: "metadata_deletion_failure",
      partialFailure: true,
    });
    expect(partialDelErr.partialFailure).toBe(true);
    expect(partialDelErr.title).toBe("Document partially removed");
    expect(partialDelErr.message).toContain("no longer available");
  });

  it("adjusts pagination to previous valid page when deleting the last item on a page", () => {
    expect(
      computePostDeletePagination({
        currentPage: 2,
        totalCount: 11,
        pageSize: 10,
      })
    ).toEqual({ nextTotalCount: 10, nextPage: 1 });

    expect(
      computePostDeletePagination({
        currentPage: 2,
        totalCount: 12,
        pageSize: 10,
      })
    ).toEqual({ nextTotalCount: 11, nextPage: 2 });

    expect(
      computePostDeletePagination({
        currentPage: 1,
        totalCount: 1,
        pageSize: 10,
      })
    ).toEqual({ nextTotalCount: 0, nextPage: 1 });
  });
});
