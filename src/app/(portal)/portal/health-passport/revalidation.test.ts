import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidatePathMock = vi.fn();
const getCurrentUserMock = vi.fn();
const requireVerifiedPatientMock = vi.fn();
const createSupabaseServerClientMock = vi.fn();

const savePersonalInfoMock = vi.fn();
const createConditionEntryMock = vi.fn();
const updateDocumentMetadataCoreMock = vi.fn();
const deleteDocumentCoreMock = vi.fn();
const handleDocumentUploadFormDataMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/supabase/env", () => ({
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/auth/session", () => ({
  getCurrentUser: getCurrentUserMock,
  requireVerifiedPatient: requireVerifiedPatientMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
}));

vi.mock("@/services/onboarding.service", () => ({
  savePersonalInfo: savePersonalInfoMock,
  saveBasicMedicalInfo: vi.fn(),
  addEmergencyContact: vi.fn(),
  setPrimaryEmergencyContact: vi.fn(),
  removeEmergencyContact: vi.fn(),
  addFamilyHistoryEntry: vi.fn(),
  removeFamilyHistoryEntry: vi.fn(),
  addMedicalCondition: vi.fn(),
  removeMedicalCondition: vi.fn(),
  completePatientOnboarding: vi.fn(),
}));

vi.mock("@/services/medical-history.service", () => ({
  createConditionEntry: createConditionEntryMock,
  updateConditionEntry: vi.fn(),
  updateConditionStatusEntry: vi.fn(),
  deleteConditionEntry: vi.fn(),
}));

const createAllergyEntryMock = vi.fn();
const updateAllergyDeclarationStatusMock = vi.fn();
const createMedicationEntryMock = vi.fn();
const changeMedicationStatusMock = vi.fn();

vi.mock("@/services/allergies.service", () => ({
  createAllergyEntry: createAllergyEntryMock,
  updateAllergyEntry: vi.fn(),
  updateAllergyStatusEntry: vi.fn(),
  updateAllergyDeclarationStatus: updateAllergyDeclarationStatusMock,
  deleteAllergyEntry: vi.fn(),
}));

vi.mock("@/services/medications.service", () => ({
  createMedicationEntry: createMedicationEntryMock,
  updateMedicationEntry: vi.fn(),
  changeMedicationStatus: changeMedicationStatusMock,
  deleteMedicationEntry: vi.fn(),
  getMedicationAuditHistory: vi.fn(),
}));

vi.mock("@/app/(portal)/portal/documents/document-actions", () => ({
  fetchDocumentsListCore: vi.fn(),
  getSignedDocumentAccessCore: vi.fn(),
  updateDocumentMetadataCore: updateDocumentMetadataCoreMock,
  updateDocumentAssociationCore: vi.fn(),
  deleteDocumentCore: deleteDocumentCoreMock,
}));

vi.mock("@/app/api/portal/documents/upload/handler", () => ({
  handleDocumentUploadFormData: handleDocumentUploadFormDataMock,
}));

describe("Stage 7.1 /portal/health-passport cache revalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createSupabaseServerClientMock.mockResolvedValue({});
    getCurrentUserMock.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      email: "maya@example.com",
      email_confirmed_at: "2026-12-01T08:00:00Z",
    });
    requireVerifiedPatientMock.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      email: "maya@example.com",
    });
  });

  it("revalidates /portal/health-passport after successful onboarding, history, and document mutations and skips on failure", async () => {
    const { savePersonalInfoAction } = await import(
      "@/app/(portal)/portal/onboarding/actions"
    );
    const { createMedicalConditionAction } = await import(
      "@/app/(portal)/portal/medical-history/actions"
    );
    const { deleteDocumentAction, updateDocumentMetadataAction } = await import(
      "@/app/(portal)/portal/documents/actions"
    );
    const { POST } = await import("@/app/api/portal/documents/upload/route");

    // Failed mutations must NOT revalidate
    savePersonalInfoMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "unknown_error", message: "fail" },
    });
    const personalFd = new FormData();
    personalFd.set("fullLegalName", "Maya Patel");
    personalFd.set("dateOfBirth", "1995-04-12");
    personalFd.set("biologicalSex", "female");
    await savePersonalInfoAction(personalFd);
    expect(revalidatePathMock).not.toHaveBeenCalled();

    createConditionEntryMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "unknown_error", message: "fail" },
    });
    const condFd = new FormData();
    condFd.set("conditionName", "Asthma");
    condFd.set("status", "active");
    await createMedicalConditionAction(condFd);
    expect(revalidatePathMock).not.toHaveBeenCalled();

    updateDocumentMetadataCoreMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "invalid_metadata", message: "fail" },
    });
    await updateDocumentMetadataAction("doc-1", {});
    expect(revalidatePathMock).not.toHaveBeenCalled();

    deleteDocumentCoreMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "storage_deletion_failure", message: "fail" },
    });
    await deleteDocumentAction("doc-1");
    expect(revalidatePathMock).not.toHaveBeenCalled();

    handleDocumentUploadFormDataMock.mockResolvedValueOnce({
      status: 400,
      body: { ok: false },
    });
    await POST(new Request("http://localhost/api/portal/documents/upload", {
      method: "POST",
      body: new FormData(),
    }));
    expect(revalidatePathMock).not.toHaveBeenCalled();

    // Successful mutations MUST revalidate /portal/health-passport plus existing routes
    savePersonalInfoMock.mockResolvedValueOnce({ ok: true, data: {} });
    await savePersonalInfoAction(personalFd);
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal");

    vi.clearAllMocks();
    createConditionEntryMock.mockResolvedValueOnce({ ok: true, data: {} });
    await createMedicalConditionAction(condFd);
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/medical-history");

    vi.clearAllMocks();
    updateDocumentMetadataCoreMock.mockResolvedValueOnce({ ok: true, data: {} });
    await updateDocumentMetadataAction("doc-1", {});
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/documents");

    vi.clearAllMocks();
    deleteDocumentCoreMock.mockResolvedValueOnce({
      ok: true,
      data: { deletedId: "doc-1" },
    });
    await deleteDocumentAction("doc-1");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/documents");

    vi.clearAllMocks();
    handleDocumentUploadFormDataMock.mockResolvedValueOnce({
      status: 201,
      body: { ok: true },
    });
    await POST(new Request("http://localhost/api/portal/documents/upload", {
      method: "POST",
      body: new FormData(),
    }));
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/documents");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/allergies");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/medications");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/medical-history");

    const { createAllergyAction, updateAllergyDeclarationAction } = await import(
      "@/app/(portal)/portal/allergies/actions"
    );

    vi.clearAllMocks();
    updateAllergyDeclarationStatusMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "unknown_error", message: "fail" },
    });
    await updateAllergyDeclarationAction("no_known_allergies");
    expect(revalidatePathMock).not.toHaveBeenCalled();

    updateAllergyDeclarationStatusMock.mockResolvedValueOnce({
      ok: true,
      data: {},
    });
    await updateAllergyDeclarationAction("no_known_allergies");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/allergies");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");

    vi.clearAllMocks();
    createAllergyEntryMock.mockResolvedValueOnce({ ok: true, data: {} });
    const allergyFd = new FormData();
    allergyFd.set("allergenName", "Penicillin");
    allergyFd.set("allergenCategory", "medication");
    allergyFd.set("reactionType", "confirmed_allergy");
    allergyFd.set("severity", "severe");
    allergyFd.set("status", "active");
    await createAllergyAction(allergyFd);
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/allergies");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");

    const { createMedicationAction, changeMedicationStatusAction } =
      await import("@/app/(portal)/portal/medications/actions");

    vi.clearAllMocks();
    createMedicationEntryMock.mockResolvedValueOnce({
      ok: false,
      error: { code: "unknown_error", message: "fail" },
    });
    const medFd = new FormData();
    medFd.set("medicationName", "Metformin");
    medFd.set("medicationCategory", "endocrine_metabolic");
    medFd.set("medicationType", "prescription");
    medFd.set("status", "active");
    await createMedicationAction(medFd);
    expect(revalidatePathMock).not.toHaveBeenCalled();

    createMedicationEntryMock.mockResolvedValueOnce({ ok: true, data: {} });
    await createMedicationAction(medFd);
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/medications");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/medical-history");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/documents");

    vi.clearAllMocks();
    changeMedicationStatusMock.mockResolvedValueOnce({ ok: true, data: {} });
    const statusFd = new FormData();
    statusFd.set("status", "discontinued");
    statusFd.set("discontinuationReason", "Switched by clinician");
    await changeMedicationStatusAction("med-1", statusFd);
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/medications");
    expect(revalidatePathMock).toHaveBeenCalledWith("/portal/health-passport");
  });
});
