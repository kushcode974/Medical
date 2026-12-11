import { OnboardingWizard } from "@/components/features/onboarding/OnboardingWizard";
import { Alert } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  determineResumeStep,
  getOnboardingBundle,
} from "@/services/onboarding.service";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Patient Onboarding",
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string }>;
}) {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const bundleResult = await getOnboardingBundle(supabase, patient.id);
  const params = await searchParams;

  if (!bundleResult.ok) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Alert variant="error" title="Unable to load patient onboarding">
          {bundleResult.error.message}
        </Alert>
      </div>
    );
  }

  const parsedStep = Number.parseInt(params.step ?? "", 10);
  const initialStep =
    Number.isInteger(parsedStep) && parsedStep >= 1 && parsedStep <= 6
      ? parsedStep
      : determineResumeStep(bundleResult.data);

  return (
    <OnboardingWizard bundle={bundleResult.data} initialStep={initialStep} />
  );
}
