import { describe, expect, it } from "vitest";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_OPTIONS,
  DOCUMENT_LINK_TARGET_TYPES,
  createDocumentLinkSchema,
  documentFilterSchema,
  uploadDocumentMetadataSchema,
  uploadDocumentVersionSchema,
} from "@/lib/validations/documents";
import { GROUPED_DOCUMENT_CATEGORY_OPTIONS } from "@/components/features/documents/library-state";

describe("Stage 20 Medical Documents Vault Validations", () => {
  it("supports all 14 document categories grouped cleanly without overlaps", () => {
    expect(DOCUMENT_CATEGORIES).toHaveLength(14);
    expect(DOCUMENT_CATEGORY_OPTIONS).toHaveLength(14);

    const groupedCount = GROUPED_DOCUMENT_CATEGORY_OPTIONS.reduce(
      (sum, section) => sum + section.options.length,
      0
    );
    expect(groupedCount).toBe(14);

    const flatGroupedValues = GROUPED_DOCUMENT_CATEGORY_OPTIONS.flatMap((s) =>
      s.options.map((o) => o.value)
    );
    expect(new Set(flatGroupedValues).size).toBe(14);
  });

  it("preserves backwards-compatible documentFilterSchema defaults while validating Stage 20 filters", () => {
    const emptyParsed = documentFilterSchema.safeParse({});
    expect(emptyParsed.success).toBe(true);
    if (emptyParsed.success) {
      expect(emptyParsed.data).toEqual({
        query: "",
        category: "all",
        sortBy: "uploaded_desc",
        page: 1,
        pageSize: 20,
      });
    }

    const richParsed = documentFilterSchema.safeParse({
      query: "Lipid",
      category: "diagnostic_reports",
      mimeType: "application/pdf",
      relatedModule: "lab_result",
      relatedEncounterId: "11111111-1111-4111-8111-111111111111",
      uploadedAfter: "2026-01-01",
      uploadedBefore: "2026-12-10",
      documentDateAfter: "2025-01-01",
      documentDateBefore: "2026-12-10",
    });
    expect(richParsed.success).toBe(true);
    if (richParsed.success) {
      expect(richParsed.data.mimeType).toBe("application/pdf");
      expect(richParsed.data.relatedModule).toBe("lab_result");
    }
  });

  it("validates upload metadata with lab_result, measurement, and version notes while blocking future document dates", () => {
    const valid = uploadDocumentMetadataSchema.safeParse({
      title: "Comprehensive Metabolic Panel",
      category: "diagnostic_reports",
      source: "patient_reported",
      documentDate: "2026-10-01",
      relatedLabResultId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      relatedMeasurementId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      versionNotes: "Original lab portal export",
    });
    expect(valid.success).toBe(true);

    const futureDate = uploadDocumentMetadataSchema.safeParse({
      title: "Future Lab Report",
      category: "laboratory_reports",
      source: "patient_reported",
      documentDate: "2099-05-01",
    });
    expect(futureDate.success).toBe(false);
  });

  it("validates multi-record links across all 6 medical modules and version upload notes", () => {
    for (const targetType of DOCUMENT_LINK_TARGET_TYPES) {
      const parsed = createDocumentLinkSchema.safeParse({
        documentId: "11111111-1111-4111-8111-111111111111",
        targetType,
        targetId: "22222222-2222-4222-8222-222222222222",
        relationshipNote: `Linked to ${targetType}`,
      });
      expect(parsed.success).toBe(true);
    }

    const badTarget = createDocumentLinkSchema.safeParse({
      documentId: "11111111-1111-4111-8111-111111111111",
      targetType: "billing_invoice",
      targetId: "22222222-2222-4222-8222-222222222222",
    });
    expect(badTarget.success).toBe(false);

    const validVersion = uploadDocumentVersionSchema.safeParse({
      documentId: "11111111-1111-4111-8111-111111111111",
      versionNotes: "Signed copy with doctor stamp",
    });
    expect(validVersion.success).toBe(true);
  });
});
