import { VerificationTrustOverview } from "@/components/features/verification/VerificationTrustOverview";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPatientVerificationTrustSummary } from "@/services/verification-trust.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Record Verification",
};

export default async function VerificationTrustPage() {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const trustResult = await getPatientVerificationTrustSummary(
    supabase,
    patient.id
  );

  if (!trustResult.ok) {
    return (
      <Alert variant="error" title="Unable to load verification summary">
        {trustResult.error.message}
      </Alert>
    );
  }

  return <VerificationTrustOverview data={trustResult.data} />;
}
