import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock, KeyRound, LogOut, Settings } from "lucide-react";
import { signOutAction } from "@/app/auth/actions";
import { PortalPageHeader } from "@/components/layout/PortalPageHeader";
import {
  Alert,
  Badge,
  Button,
  buttonStyles,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { requireVerifiedPatient } from "@/lib/auth/session";
import { formatDateValue } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Account Settings",
};

export default async function SettingsPage() {
  const patient = await requireVerifiedPatient();

  return (
    <div className="space-y-8">
      <PortalPageHeader
        icon={<Settings className="h-6 w-6" />}
        badges={
          <>
            <Badge
              variant="verified"
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            >
              Verified Account
            </Badge>
            <Badge variant="caution" icon={<Clock className="h-3.5 w-3.5" />}>
              Preferences Coming Soon
            </Badge>
          </>
        }
        title="Settings"
        description="Manage your MedPass authentication security and active session."
        actions={
          <Link
            href="/portal"
            className={buttonStyles({ variant: "secondary", size: "md" })}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Overview</span>
          </Link>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Authentication &amp; Session</CardTitle>
          <CardDescription>
            Active verified credentials and security actions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-blue-accent bg-light-blue p-4">
              <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Verified Email
              </dt>
              <dd className="mt-1 text-[14px] font-medium text-primary break-all">
                {patient.email}
              </dd>
            </div>
            <div className="rounded-lg border border-blue-accent bg-light-blue p-4">
              <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">
                Last Sign-In
              </dt>
              <dd className="mt-1 text-[14px] text-primary tabular-nums">
                {formatDateValue(patient.lastSignInAt, true) ?? "Not available"}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/reset-password"
              className={buttonStyles({ variant: "secondary", size: "md" })}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>Change Password</span>
            </Link>

            <form action={signOutAction}>
              <Button type="submit" variant="destructive" size="md">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <Alert variant="info" title="Additional preferences coming soon">
        Measurement unit preferences (metric/imperial), notification controls, and
        account export options will be introduced in later stages.
      </Alert>
    </div>
  );
}
