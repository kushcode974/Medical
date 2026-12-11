import { describe, expect, it } from "vitest";
import {
  DOCUMENT_CATEGORIES,
  MAX_DOCUMENT_FILE_SIZE_BYTES,
  documentFilterSchema,
  updateDocumentMetadataSchema,
  uploadDocumentMetadataSchema,
  validateDocumentFile,
} from "@/lib/validations/documents";

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

describe("document file validation", () => {
  it("accepts valid PDF files with matching signature and extension", () => {
    const res = validateDocumentFile({
      originalFilename: "cbc-lab-report.pdf",
      mimeType: "application/pdf",
      size: PDF_BYTES.byteLength,
      bytes: PDF_BYTES,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.mimeType).toBe("application/pdf");
      expect(res.data.extension).toBe("pdf");
    }
  });

  it("accepts valid JPEG, PNG, and WEBP image files", () => {
    const jpeg = validateDocumentFile({
      originalFilename: "prescription.jpeg",
      mimeType: "image/jpeg",
      size: JPEG_BYTES.byteLength,
      bytes: JPEG_BYTES,
    });
    const png = validateDocumentFile({
      originalFilename: "xray-chest.png",
      mimeType: "image/png",
      size: PNG_BYTES.byteLength,
      bytes: PNG_BYTES,
    });
    const webp = validateDocumentFile({
      originalFilename: "vaccine-card.webp",
      mimeType: "image/webp",
      size: WEBP_BYTES.byteLength,
      bytes: WEBP_BYTES,
    });

    expect(jpeg.ok).toBe(true);
    expect(png.ok).toBe(true);
    expect(webp.ok).toBe(true);
  });

  it("rejects empty files and invalid filenames", () => {
    const emptyRes = validateDocumentFile({
      originalFilename: "empty.pdf",
      mimeType: "application/pdf",
      size: 0,
      bytes: new Uint8Array(0),
    });
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.error.code).toBe("invalid_file");
    }

    const traversalRes = validateDocumentFile({
      originalFilename: "../secret.pdf",
      mimeType: "application/pdf",
      size: PDF_BYTES.byteLength,
      bytes: PDF_BYTES,
    });
    expect(traversalRes.ok).toBe(false);
    if (!traversalRes.ok) {
      expect(traversalRes.error.code).toBe("invalid_file");
    }
  });

  it("rejects files larger than 10 MB", () => {
    const oversizedBytes = new Uint8Array(MAX_DOCUMENT_FILE_SIZE_BYTES + 1);
    oversizedBytes.set(PDF_BYTES, 0);

    const res = validateDocumentFile({
      originalFilename: "oversized.pdf",
      mimeType: "application/pdf",
      size: oversizedBytes.byteLength,
      bytes: oversizedBytes,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("file_too_large");
    }
  });

  it("rejects unsupported MIME types and mismatched file extensions", () => {
    const htmlScript = new TextEncoder().encode("<script>alert(1)</script>");
    const badMime = validateDocumentFile({
      originalFilename: "report.html",
      mimeType: "text/html",
      size: htmlScript.byteLength,
      bytes: htmlScript,
    });
    expect(badMime.ok).toBe(false);
    if (!badMime.ok) {
      expect(badMime.error.code).toBe("unsupported_file_format");
    }

    const mismatchedExt = validateDocumentFile({
      originalFilename: "spoofed.png",
      mimeType: "application/pdf",
      size: PDF_BYTES.byteLength,
      bytes: PDF_BYTES,
    });
    expect(mismatchedExt.ok).toBe(false);
    if (!mismatchedExt.ok) {
      expect(mismatchedExt.error.code).toBe("unsupported_file_format");
    }
  });

  it("rejects files whose magic bytes do not match declared format", () => {
    const disguisedScript = new TextEncoder().encode("<html>not a pdf</html>");
    const fakePdf = validateDocumentFile({
      originalFilename: "fake.pdf",
      mimeType: "application/pdf",
      size: disguisedScript.byteLength,
      bytes: disguisedScript,
    });
    expect(fakePdf.ok).toBe(false);
    if (!fakePdf.ok) {
      expect(fakePdf.error.code).toBe("invalid_file");
    }

    const pngClaimingJpeg = validateDocumentFile({
      originalFilename: "renamed.jpg",
      mimeType: "image/jpeg",
      size: PNG_BYTES.byteLength,
      bytes: PNG_BYTES,
    });
    expect(pngClaimingJpeg.ok).toBe(false);
    if (!pngClaimingJpeg.ok) {
      expect(pngClaimingJpeg.error.code).toBe("invalid_file");
    }
  });
});

describe("document metadata validation schemas", () => {
  it("validates upload metadata and enforces category & date bounds", () => {
    expect(DOCUMENT_CATEGORIES).toHaveLength(14);

    const valid = uploadDocumentMetadataSchema.safeParse({
      title: "  Annual CBC Report  ",
      category: "laboratory_reports",
      documentDate: "2025-11-20",
      issuingOrganization: "  Apollo Diagnostics  ",
      issuingAuthority: "",
      description: "Routine blood panel",
      relatedConditionId: "",
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.title).toBe("Annual CBC Report");
      expect(valid.data.issuingOrganization).toBe("Apollo Diagnostics");
      expect(valid.data.issuingAuthority).toBeNull();
      expect(valid.data.relatedConditionId).toBeNull();
    }

    expect(
      uploadDocumentMetadataSchema.safeParse({
        title: "Future Lab Report",
        category: "laboratory_reports",
        documentDate: "2099-05-01",
      }).success
    ).toBe(false);

    expect(
      uploadDocumentMetadataSchema.safeParse({
        title: "Invalid Category",
        category: "tax_records",
      }).success
    ).toBe(false);
  });

  it("rejects forbidden or arbitrary fields on metadata update whitelist", () => {
    const allowed = updateDocumentMetadataSchema.safeParse({
      title: "Updated Lab Report",
      category: "imaging_reports",
      documentDate: "2026-01-15",
      issuingOrganization: "City Imaging",
      issuingAuthority: "Dr. Rao",
      description: null,
      relatedConditionId: null,
    });
    expect(allowed.success).toBe(true);

    const forbiddenKeys = [
      { patient_id: "11111111-1111-4111-8111-111111111111" },
      { storage_path: "other-user/hack.pdf" },
      { original_filename: "spoofed.pdf" },
      { mime_type: "image/png" },
      { file_size: 999 },
      { id: "11111111-1111-4111-8111-111111111111" },
      { created_at: "2020-01-01T00:00:00Z" },
      { updated_at: "2020-01-01T00:00:00Z" },
    ];

    for (const extra of forbiddenKeys) {
      const attempt = updateDocumentMetadataSchema.safeParse({
        title: "Updated Lab Report",
        category: "imaging_reports",
        ...extra,
      });
      expect(attempt.success).toBe(false);
    }
  });

  it("validates filter defaults and bounds", () => {
    const parsed = documentFilterSchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.category).toBe("all");
      expect(parsed.data.sortBy).toBe("uploaded_desc");
      expect(parsed.data.page).toBe(1);
      expect(parsed.data.pageSize).toBe(20);
    }
  });
});
