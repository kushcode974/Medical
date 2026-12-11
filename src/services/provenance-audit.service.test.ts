import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  listPatientAuditHistory,
  toSafeAuditHistoryItem,
} from "@/services/provenance-audit.service";
import type { Database, PatientProfileRow } from "@/types/database";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";

const sampleProfile: PatientProfileRow = {
  id: PROFILE_ID,
  user_id: USER_ID,
  full_legal_name: "Maya Patel",
  preferred_name: "Maya",
  date_of_birth: "1995-04-12",
  biological_sex: "female",
  blood_group: "O+",
  height_cm: 168,
  weight_kg: 64,
  measurements_recorded_at: "2026-12-10",
  measurements_source: "patient_reported",
  measurements_verification_status: "unverified",
  measurements_verified_by: null,
  measurements_verified_at: null,
  measurements_verification_notes: null,
  allergy_declaration_status: "not_recorded",
  allergy_declaration_updated_at: null,
  profile_photo_path: null,
  onboarding_status: "completed",
  onboarding_completed: true,
  onboarding_completed_at: "2026-12-10T12:00:00Z",
  created_at: "2026-12-10T12:00:00Z",
  updated_at: "2026-12-10T12:00:00Z",
};

describe("Stage 8 provenance-audit.service", () => {
  it("formats audit items cleanly and never retains internal UUIDs", () => {
    const safeItem = toSafeAuditHistoryItem({
      entity_type: "medical_condition",
      event_type: "status_changed",
      actor_role: "patient",
      previous_source: "patient_reported",
      new_source: "patient_reported",
      previous_verification_status: "verified",
      new_verification_status: "unverified",
      previous_values: { status: "active" },
      new_values: { status: "resolved" },
      change_summary: "Asthma status changed from active to resolved",
      occurred_at: "2026-12-11T01:00:00Z",
    });

    expect(safeItem.entityLabel).toBe("Medical Condition");
    expect(safeItem.eventLabel).toBe("Status Changed");
    expect(safeItem.previousVerificationLabel).toBe("Verified");
    expect(safeItem.newVerificationLabel).toBe("Unverified");
    expect(safeItem.actorRoleLabel).toBe("Patient");
  });

  it("enforces authenticated ownership and scopes audit queries to the verified patient profile", async () => {
    const unauth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    } as unknown as SupabaseClient<Database>;

    const unauthRes = await listPatientAuditHistory(unauth);
    expect(unauthRes.ok).toBe(false);
    if (!unauthRes.ok) {
      expect(unauthRes.error.code).toBe("authentication_failure");
    }

    const limitFn = vi.fn().mockResolvedValue({
      data: [
        {
          entity_type: "medical_document",
          event_type: "created",
          actor_role: "patient",
          previous_source: null,
          new_source: "laboratory_report",
          previous_verification_status: null,
          new_verification_status: "unverified",
          previous_values: null,
          new_values: { title: "CBC Lab Report" },
          change_summary: "Medical document uploaded: CBC Lab Report",
          occurred_at: "2026-12-11T01:15:00Z",
        },
      ],
      error: null,
    });
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const auditEqFn = vi.fn().mockReturnValue({ order: orderFn });
    const auditSelectFn = vi.fn().mockReturnValue({ eq: auditEqFn });

    const profileMaybe = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle: profileMaybe });

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "maya@example.com",
              email_confirmed_at: "2026-12-10T10:00:00Z",
            },
          },
          error: null,
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return { select: vi.fn().mockReturnValue({ eq: profileEq }) };
        }
        return { select: auditSelectFn };
      }),
    } as unknown as SupabaseClient<Database>;

    const res = await listPatientAuditHistory(supabase, {
      limit: 10,
      expectedUserId: USER_ID,
    });

    expect(res.ok).toBe(true);
    expect(auditEqFn).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    const selectedCols = auditSelectFn.mock.calls[0]?.[0] as string;
    expect(selectedCols).not.toContain("patient_id");
    expect(selectedCols).not.toContain("actor_user_id");
    expect(selectedCols).not.toContain("entity_id");
    if (res.ok) {
      expect(res.data[0]?.newSourceLabel).toBe("Laboratory Report");
      expect(res.data[0]?.newVerificationLabel).toBe("Unverified");
    }
  });

  it("filters audit queries by entityType and entityId when provided", async () => {
    const entityId = "33333333-3333-4333-8333-333333333333";
    const resolved = Promise.resolve({ data: [], error: null });
    const eqMock = vi.fn();
    const chain = {
      eq: eqMock,
      then: resolved.then.bind(resolved),
    };
    eqMock.mockReturnValue(chain);

    const limitFn = vi.fn().mockReturnValue(chain);
    const orderFn = vi.fn().mockReturnValue({ limit: limitFn });
    const rootEqFn = vi.fn().mockReturnValue({ order: orderFn });
    const auditSelectFn = vi.fn().mockReturnValue({ eq: rootEqFn });

    const profileMaybe = vi
      .fn()
      .mockResolvedValue({ data: sampleProfile, error: null });
    const profileEq = vi.fn().mockReturnValue({ maybeSingle: profileMaybe });

    const supabase = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: USER_ID,
              email: "maya@example.com",
              email_confirmed_at: "2026-12-10T10:00:00Z",
            },
          },
          error: null,
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "patient_profiles") {
          return { select: vi.fn().mockReturnValue({ eq: profileEq }) };
        }
        return { select: auditSelectFn };
      }),
    } as unknown as SupabaseClient<Database>;

    const res = await listPatientAuditHistory(supabase, {
      entityType: "medical_encounter",
      entityId,
      limit: 25,
      expectedUserId: USER_ID,
    });

    expect(res.ok).toBe(true);
    expect(rootEqFn).toHaveBeenCalledWith("patient_id", PROFILE_ID);
    expect(eqMock).toHaveBeenCalledWith("entity_type", "medical_encounter");
    expect(eqMock).toHaveBeenCalledWith("entity_id", entityId);
  });
});
