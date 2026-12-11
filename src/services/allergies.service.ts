import type { SupabaseClient } from "@supabase/supabase-js";
import { mapDatabaseError, type DbResult } from "@/lib/db/errors";
import {
  evaluatePatientRecordMutationPolicy,
  resolvePreservedSourceOnUpdate,
  validatePatientProvenanceInput,
} from "@/lib/provenance/provenance";
import type { PatientAllergyInput } from "@/lib/validations/allergies";
import type { SafeLinkedDocumentSummary } from "@/services/medical-history.service";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type {
  AllergenCategory,
  AllergyDeclarationStatus,
  AllergyReactionType,
  AllergySeverity,
  AllergyStatus,
  Database,
  PatientAllergyRow,
  PatientAllergyUpdate,
  PatientProfileRow,
  VerificationStatus,
} from "@/types/database";

type TypedSupabaseClient = SupabaseClient<Database>;

export type AllergySortOption =
  | "severity_desc"
  | "updated_desc"
  | "first_reaction_desc"
  | "allergen_asc";

export interface AllergyFilterInput {
  query?: string;
  category?: AllergenCategory | "all";
  reactionType?: AllergyReactionType | "all";
  severity?: AllergySeverity | "all";
  status?: AllergyStatus | "all";
  verification?: VerificationStatus | "all";
  sortBy?: AllergySortOption;
}

export interface AllergyDeclarationConflict {
  hasConflict: boolean;
  message: string | null;
}

export interface AllergyRegistryData {
  profile: PatientProfileRow;
  allergies: PatientAllergyRow[];
  linkedDocumentsByAllergy: Record<string, SafeLinkedDocumentSummary[]>;
  declarationConflict: AllergyDeclarationConflict;
  summary: {
    totalCount: number;
    activeCount: number;
    underInvestigationCount: number;
    historicalOrResolvedCount: number;
    severeOrLifeThreateningCount: number;
    lifeThreateningCount: number;
    verifiedCount: number;
    mostRecentlyUpdated: PatientAllergyRow | null;
  };
}

const SEVERITY_RANK: Record<AllergySeverity, number> = {
  life_threatening: 5,
  severe: 4,
  moderate: 3,
  mild: 2,
  unknown: 1,
};

function normalizeAllergenMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findPotentialDuplicateAllergies(
  allergies: PatientAllergyRow[],
  candidateName: string,
  excludeAllergyId?: string
): PatientAllergyRow[] {
  const normalizedCandidate = normalizeAllergenMatch(candidateName);
  if (normalizedCandidate.length < 2) {
    return [];
  }

  return allergies.filter((item) => {
    if (excludeAllergyId && item.id === excludeAllergyId) {
      return false;
    }
    const existingNormalized = normalizeAllergenMatch(item.allergen_name);
    if (!existingNormalized) {
      return false;
    }
    if (existingNormalized === normalizedCandidate) {
      return true;
    }
    if (
      normalizedCandidate.length >= 4 &&
      existingNormalized.length >= 4 &&
      (existingNormalized.includes(normalizedCandidate) ||
        normalizedCandidate.includes(existingNormalized))
    ) {
      return true;
    }
    return false;
  });
}

export function evaluateAllergyDeclarationConflict(
  declarationStatus: AllergyDeclarationStatus,
  allergies: Pick<PatientAllergyRow, "status">[]
): AllergyDeclarationConflict {
  const activeOrInvestigating = allergies.filter(
    (item) => item.status === "active" || item.status === "under_investigation"
  ).length;

  if (declarationStatus === "no_known_allergies" && allergies.length > 0) {
    return {
      hasConflict: true,
      message:
        activeOrInvestigating > 0
          ? `Your declaration is currently set to "No Known Allergies", while ${allergies.length} allergy or reaction record(s) (${activeOrInvestigating} active or under investigation) exist in your registry. Review and update your declaration explicitly if this has changed.`
          : `Your declaration is set to "No Known Allergies", while ${allergies.length} historical or resolved reaction record(s) remain in your registry. Review your declaration to confirm it matches your medical history.`,
    };
  }

  if (
    (declarationStatus === "not_recorded" || declarationStatus === "unknown") &&
    activeOrInvestigating > 0
  ) {
    return {
      hasConflict: true,
      message:
        'You have recorded active or under-investigation reaction entries while your patient allergy declaration is still "Not Recorded" or "Unknown". Consider updating your declaration to "Known Allergies".',
    };
  }

  return { hasConflict: false, message: null };
}

export function filterAndSortAllergies(
  allergies: PatientAllergyRow[],
  filter: AllergyFilterInput
): PatientAllergyRow[] {
  const normalizedQuery = (filter.query ?? "").trim().toLowerCase();
  const categoryFilter = filter.category ?? "all";
  const reactionFilter = filter.reactionType ?? "all";
  const severityFilter = filter.severity ?? "all";
  const statusFilter = filter.status ?? "all";
  const verificationFilter = filter.verification ?? "all";
  const sortBy = filter.sortBy ?? "severity_desc";

  const filtered = allergies.filter((item) => {
    if (categoryFilter !== "all" && item.allergen_category !== categoryFilter) {
      return false;
    }
    if (reactionFilter !== "all" && item.reaction_type !== reactionFilter) {
      return false;
    }
    if (severityFilter !== "all" && item.severity !== severityFilter) {
      return false;
    }
    if (statusFilter !== "all" && item.status !== statusFilter) {
      return false;
    }
    if (
      verificationFilter !== "all" &&
      item.verification_status !== verificationFilter
    ) {
      return false;
    }
    if (normalizedQuery.length > 0) {
      const searchable = [
        item.allergen_name,
        item.symptoms,
        item.known_trigger,
        item.notes,
      ]
        .filter((val): val is string => typeof val === "string" && val.length > 0)
        .join(" ")
        .toLowerCase();
      if (!searchable.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === "updated_desc") {
      return b.updated_at.localeCompare(a.updated_at);
    }
    if (sortBy === "allergen_asc") {
      return a.allergen_name.localeCompare(b.allergen_name);
    }
    if (sortBy === "first_reaction_desc") {
      const da = a.first_reaction_date ?? "";
      const db = b.first_reaction_date ?? "";
      if (da && !db) return -1;
      if (!da && db) return 1;
      if (da && db) return db.localeCompare(da);
      return b.updated_at.localeCompare(a.updated_at);
    }

    // severity_desc: active/investigating prioritized with highest severity first
    const aActive =
      a.status === "active" || a.status === "under_investigation" ? 1 : 0;
    const bActive =
      b.status === "active" || b.status === "under_investigation" ? 1 : 0;
    if (aActive !== bActive) {
      return bActive - aActive;
    }
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) {
      return sevDiff;
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
}

export async function getAllergyRegistryData(
  supabase: TypedSupabaseClient,
  verifiedUserId: string
): Promise<DbResult<AllergyRegistryData>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const [allergiesRes, docsRes] = await Promise.all([
      supabase
        .from("patient_allergies")
        .select("*")
        .eq("patient_id", profile.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("medical_documents")
        .select(
          "id, title, category, document_date, mime_type, file_size, source, verification_status, created_at, related_allergy_id"
        )
        .eq("patient_id", profile.id)
        .not("related_allergy_id", "is", null)
        .order("created_at", { ascending: false }),
    ]);

    const firstError = allergiesRes.error ?? docsRes.error;
    if (firstError) {
      return { ok: false, error: mapDatabaseError(firstError) };
    }

    const allergies = allergiesRes.data ?? [];
    const linkedDocumentsByAllergy: Record<string, SafeLinkedDocumentSummary[]> =
      {};

    for (const doc of docsRes.data ?? []) {
      const allergyId = doc.related_allergy_id;
      if (!allergyId) {
        continue;
      }
      if (!linkedDocumentsByAllergy[allergyId]) {
        linkedDocumentsByAllergy[allergyId] = [];
      }
      linkedDocumentsByAllergy[allergyId].push({
        id: doc.id,
        title: doc.title,
        category: doc.category,
        document_date: doc.document_date,
        mime_type: doc.mime_type,
        file_size: doc.file_size,
        source: doc.source,
        verification_status: doc.verification_status,
        created_at: doc.created_at,
      });
    }

    const activeCount = allergies.filter((a) => a.status === "active").length;
    const underInvestigationCount = allergies.filter(
      (a) => a.status === "under_investigation"
    ).length;
    const historicalOrResolvedCount = allergies.filter(
      (a) => a.status === "historical" || a.status === "resolved"
    ).length;
    const lifeThreateningCount = allergies.filter(
      (a) => a.severity === "life_threatening"
    ).length;
    const severeOrLifeThreateningCount = allergies.filter(
      (a) => a.severity === "severe" || a.severity === "life_threatening"
    ).length;
    const verifiedCount = allergies.filter(
      (a) => a.verification_status === "verified"
    ).length;

    return {
      ok: true,
      data: {
        profile,
        allergies,
        linkedDocumentsByAllergy,
        declarationConflict: evaluateAllergyDeclarationConflict(
          profile.allergy_declaration_status,
          allergies
        ),
        summary: {
          totalCount: allergies.length,
          activeCount,
          underInvestigationCount,
          historicalOrResolvedCount,
          severeOrLifeThreateningCount,
          lifeThreateningCount,
          verifiedCount,
          mostRecentlyUpdated: allergies[0] ?? null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateAllergyDeclarationStatus(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  status: AllergyDeclarationStatus
): Promise<DbResult<PatientProfileRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data, error } = await supabase
      .from("patient_profiles")
      .update({
        allergy_declaration_status: status,
      })
      .eq("id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function createAllergyEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  input: PatientAllergyInput
): Promise<DbResult<PatientAllergyRow>> {
  const provenanceCheck = validatePatientProvenanceInput(
    input as unknown as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceCheck.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceCheck.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceCheck.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data, error } = await supabase
      .from("patient_allergies")
      .insert({
        patient_id: profile.id,
        allergen_name: input.allergenName,
        allergen_category: input.allergenCategory,
        reaction_type: input.reactionType,
        symptoms: input.symptoms ?? null,
        severity: input.severity ?? "unknown",
        first_reaction_date: input.firstReactionDate ?? null,
        last_reaction_date: input.lastReactionDate ?? null,
        status: input.status ?? "active",
        known_trigger: input.knownTrigger ?? null,
        notes: input.notes ?? null,
        source: provenanceCheck.source,
        verification_status: "unverified",
      })
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateAllergyEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  allergyId: string,
  input: PatientAllergyInput
): Promise<DbResult<PatientAllergyRow>> {
  const provenanceCheck = validatePatientProvenanceInput(
    input as unknown as Record<string, unknown>,
    { defaultSource: "patient_reported" }
  );
  if (!provenanceCheck.ok) {
    return {
      ok: false,
      error: {
        code:
          provenanceCheck.code === "unauthorized"
            ? "unauthorized"
            : "constraint_violation",
        message: provenanceCheck.message,
      },
    };
  }

  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_allergies")
      .select("*")
      .eq("id", allergyId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }

    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Allergy or adverse reaction record not found.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "edit",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    // Column-level GRANT UPDATE excludes verification_* columns;
    // trg_patient_allergies_provenance_guard automatically resets verification_status to 'unverified'.
    const updatePayload: PatientAllergyUpdate = {
      allergen_name: input.allergenName,
      allergen_category: input.allergenCategory,
      reaction_type: input.reactionType,
      symptoms: input.symptoms ?? null,
      severity: input.severity ?? existing.severity,
      first_reaction_date: input.firstReactionDate ?? null,
      last_reaction_date: input.lastReactionDate ?? null,
      status: input.status ?? existing.status,
      known_trigger: input.knownTrigger ?? null,
      notes: input.notes ?? null,
      source: resolvePreservedSourceOnUpdate(
        existing.source,
        input.source,
        provenanceCheck.source
      ),
    };

    const { data, error } = await supabase
      .from("patient_allergies")
      .update(updatePayload)
      .eq("id", allergyId)
      .eq("patient_id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function updateAllergyStatusEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  allergyId: string,
  nextStatus: AllergyStatus
): Promise<DbResult<PatientAllergyRow>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_allergies")
      .select("*")
      .eq("id", allergyId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }

    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Allergy or adverse reaction record not found.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "status_change",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const { data, error } = await supabase
      .from("patient_allergies")
      .update({
        status: nextStatus,
      })
      .eq("id", allergyId)
      .eq("patient_id", profile.id)
      .select("*")
      .single();

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}

export async function deleteAllergyEntry(
  supabase: TypedSupabaseClient,
  verifiedUserId: string,
  allergyId: string
): Promise<DbResult<{ deletedId: string }>> {
  const profileResult = await ensurePatientProfile(supabase, verifiedUserId);
  if (!profileResult.ok) {
    return profileResult;
  }

  const profile = profileResult.data;

  try {
    const { data: existing, error: fetchError } = await supabase
      .from("patient_allergies")
      .select("id, source, verification_status")
      .eq("id", allergyId)
      .eq("patient_id", profile.id)
      .maybeSingle();

    if (fetchError) {
      return { ok: false, error: mapDatabaseError(fetchError) };
    }
    if (!existing) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Allergy or adverse reaction record not found.",
        },
      };
    }

    const mutationPolicy = evaluatePatientRecordMutationPolicy({
      existingSource: existing.source,
      existingVerificationStatus: existing.verification_status,
      operation: "delete",
    });
    if (!mutationPolicy.allowed) {
      return {
        ok: false,
        error: {
          code: mutationPolicy.code,
          message: mutationPolicy.message,
        },
      };
    }

    const { data: deletedRows, error } = await supabase
      .from("patient_allergies")
      .delete()
      .eq("id", allergyId)
      .eq("patient_id", profile.id)
      .select("id");

    if (error) {
      return { ok: false, error: mapDatabaseError(error) };
    }

    if (!deletedRows || deletedRows.length === 0) {
      return {
        ok: false,
        error: {
          code: "missing_record",
          message: "Allergy or adverse reaction record not found.",
        },
      };
    }

    return { ok: true, data: { deletedId: allergyId } };
  } catch (err) {
    return { ok: false, error: mapDatabaseError(err) };
  }
}
