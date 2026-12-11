import Link from "next/link";
import { ArrowLeft, PhoneCall, UserRound } from "lucide-react";
import { EmergencyContactsManager } from "@/components/features/profile/EmergencyContactsManager";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import { Alert, Badge, buttonStyles } from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ensurePatientProfile } from "@/services/patient-profile.service";
import type { EmergencyContactRow } from "@/types/database";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Emergency Contacts",
};

export default async function EmergencyContactsPage() {
  const patient = await requireVerifiedPatient();
  const supabase = await createSupabaseServerClient();
  const profileResult = await ensurePatientProfile(supabase, patient.id);

  let contacts: EmergencyContactRow[] = [];
  if (profileResult.ok) {
    const { data: rows } = await supabase
      .from("emergency_contacts")
      .select("*")
      .eq("patient_id", profileResult.data.id)
      .order("is_secondary", { ascending: true })
      .order("created_at", { ascending: true });
    contacts = (rows ?? []) as EmergencyContactRow[];
  }

  return (
    <div className="space-y-8">
      <PortalPageHeader
        icon={<PhoneCall className="h-6 w-6" />}
        badges={
          <Badge variant="info" icon={<PhoneCall className="h-3.5 w-3.5" />}>
            Patient-Managed Contacts
          </Badge>
        }
        title="Emergency Contacts"
        description="Primary and secondary contacts to reach during urgent care situations. Emergency contact management is also available directly inside Personal Health Profile."
        actions={
          <>
            <Link
              href="/portal/profile#emergency-contacts"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <UserRound className="h-4 w-4" aria-hidden="true" />
              <span>Open in Profile</span>
            </Link>
            <Link
              href="/portal"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Overview</span>
            </Link>
          </>
        }
      />

      <Alert variant="info" title="Emergency Card quick access">
        Quick emergency viewing and call links are available anytime from the{" "}
        <strong>Emergency Card</strong> button in your dashboard header. You can
        add, edit, prioritize, or remove contacts below or in{" "}
        <Link
          href="/portal/profile#emergency-contacts"
          className="font-semibold underline underline-offset-2"
        >
          Personal Health Profile
        </Link>
        .
      </Alert>

      <EmergencyContactsManager initialContacts={contacts} />
    </div>
  );
}
