import { describe, expect, it } from "vitest";
import { evaluateRouteAccess } from "@/lib/auth/route-guard";
import {
  MAX_DOCUMENT_FILE_SIZE_BYTES,
  validateDocumentFileHeader,
} from "@/lib/validations/documents";
import {
  INITIAL_UPLOAD_FORM_VALUES,
  deriveUploadStatusBeforeSubmit,
  mapUploadFailureForPatient,
  validateUploadFormValues,
  type SelectedFileSummary,
} from "@/components/features/documents/upload-state";

const VALID_FILE_SUMMARY: SelectedFileSummary = {
  originalFilename: "cbc-report.pdf",
  mimeType: "application/pdf",
  fileSize: 2048,
  formatLabel: "PDF (application/pdf)",
  validationError: null,
  validationCode: null,
};

describe("Stage 6B upload route protection", () => {
  it("blocks unauthenticated and unverified visitors from /portal/documents", () => {
    expect(
      evaluateRouteAccess({
        pathname: "/portal/documents",
        isAuthenticated: false,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/login?next=%2Fportal%2Fdocuments",
    });

    expect(
      evaluateRouteAccess({
        pathname: "/portal/documents",
        isAuthenticated: true,
        isEmailVerified: false,
      })
    ).toEqual({
      action: "redirect",
      destination: "/verify-email",
    });

    expect(
      evaluateRouteAccess({
        pathname: "/portal/documents",
        isAuthenticated: true,
        isEmailVerified: true,
      })
    ).toEqual({ action: "allow" });
  });
});

describe("Stage 6B client pre-validation and upload state transitions", () => {
  it("validates file headers in browser pre-checks before full upload", () => {
    const valid = validateDocumentFileHeader({
      originalFilename: "scan.png",
      mimeType: "image/png",
      size: 512000,
      headerBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    expect(valid.ok).toBe(true);

    const tooLarge = validateDocumentFileHeader({
      originalFilename: "large.pdf",
      mimeType: "application/pdf",
      size: MAX_DOCUMENT_FILE_SIZE_BYTES + 1,
      headerBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.error.code).toBe("file_too_large");
    }
  });

  it("transitions cleanly across no_file, file_selected, validation_failed, and ready_to_upload", () => {
    expect(
      deriveUploadStatusBeforeSubmit({
        selectedFile: null,
        formValues: INITIAL_UPLOAD_FORM_VALUES,
        hasAttemptedSubmit: false,
      })
    ).toBe("no_file");

    expect(
      deriveUploadStatusBeforeSubmit({
        selectedFile: {
          ...VALID_FILE_SUMMARY,
          validationError: "Unsupported file format.",
          validationCode: "unsupported_file_format",
        },
        formValues: INITIAL_UPLOAD_FORM_VALUES,
        hasAttemptedSubmit: false,
      })
    ).toBe("validation_failed");

    expect(
      deriveUploadStatusBeforeSubmit({
        selectedFile: VALID_FILE_SUMMARY,
        formValues: INITIAL_UPLOAD_FORM_VALUES,
        hasAttemptedSubmit: false,
      })
    ).toBe("file_selected");

    expect(
      deriveUploadStatusBeforeSubmit({
        selectedFile: VALID_FILE_SUMMARY,
        formValues: INITIAL_UPLOAD_FORM_VALUES,
        hasAttemptedSubmit: true,
      })
    ).toBe("validation_failed");

    expect(
      deriveUploadStatusBeforeSubmit({
        selectedFile: VALID_FILE_SUMMARY,
        formValues: {
          ...INITIAL_UPLOAD_FORM_VALUES,
          title: "Complete Blood Count Report",
          category: "laboratory_reports",
        },
        hasAttemptedSubmit: true,
      })
    ).toBe("ready_to_upload");
  });

  it("validates required metadata and rejects future dates", () => {
    const missing = validateUploadFormValues(INITIAL_UPLOAD_FORM_VALUES);
    expect(missing.valid).toBe(false);
    expect(missing.fieldErrors.title).toBeTruthy();
    expect(missing.fieldErrors.category).toBeTruthy();

    const futureDate = validateUploadFormValues({
      ...INITIAL_UPLOAD_FORM_VALUES,
      title: "Complete Blood Count Report",
      category: "laboratory_reports",
      documentDate: "2099-01-01",
    });
    expect(futureDate.valid).toBe(false);
    expect(futureDate.fieldErrors.documentDate).toBeTruthy();
  });

  it("maps expired sessions, missing profiles, and storage errors without leaking raw internals", () => {
    const expired = mapUploadFailureForPatient({
      httpStatus: 401,
      code: "authentication_failure",
    });
    expect(expired.isAuthExpired).toBe(true);
    expect(expired.message).toContain("session");

    const missingProfile = mapUploadFailureForPatient({
      httpStatus: 404,
      code: "patient_profile_not_found",
    });
    expect(missingProfile.isMissingProfile).toBe(true);

    const storageErr = mapUploadFailureForPatient({
      httpStatus: 500,
      code: "storage_upload_failure",
      message: "raw stack should not leak",
    });
    expect(storageErr.message).not.toContain("raw stack");
  });
});
