import { Card, CardContent, Spinner } from "@/components/ui";

export default function HealthPassportLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="flex items-center gap-3 border-b border-border-subtle pb-5">
        <Spinner size="md" label="Loading Health Passport" />
        <div className="space-y-1">
          <p className="text-[16px] font-semibold text-primary">
            Preparing your Patient Health Passport...
          </p>
          <p className="text-[13px] text-secondary">
            Consolidating verified identity details, history, measurements,
            laboratory results, encounters, and documents.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="h-44 pt-6 animate-pulse bg-subtle/40">
          <span className="sr-only">Loading Health Passport sections</span>
        </CardContent>
      </Card>
    </div>
  );
}
