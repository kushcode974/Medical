import { Card, CardContent, Spinner } from "@/components/ui";

export default function PortalDashboardLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="flex items-center gap-3 border-b border-border-subtle pb-5">
        <Spinner size="md" label="Loading Patient Overview" />
        <div className="space-y-1">
          <p className="text-[16px] font-semibold text-primary">
            Loading your MedPass overview...
          </p>
          <p className="text-[13px] text-secondary">
            Gathering your medical profile, conditions, medications, vitals,
            documents, and upcoming reminders.
          </p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardContent className="h-36 pt-6 animate-pulse bg-subtle/40">
            <span className="sr-only">Loading clinical summary card</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="h-36 pt-6 animate-pulse bg-subtle/40">
            <span className="sr-only">Loading activity summary card</span>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
