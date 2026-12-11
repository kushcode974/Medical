import { NextResponse } from "next/server";
import { verifyReminderSchedulerSecret } from "@/services/reminders.service";

export const dynamic = "force-dynamic";

/**
 * Protected scheduled reminder processing endpoint.
 * Rejects unauthenticated or browser callers with 401/503; requires a configured
 * server-side cron secret (MEDPASS_REMINDER_CRON_SECRET >= 16 chars) and never
 * runs privileged batch notifications without dedicated server credentials.
 */
export async function POST(request: Request) {
  const authHeader =
    request.headers.get("authorization") ??
    request.headers.get("x-medpass-scheduler-secret");

  if (!process.env.MEDPASS_REMINDER_CRON_SECRET?.trim()) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "scheduler_unconfigured",
          message:
            "Background reminder scheduler secret is not configured in this environment.",
        },
      },
      { status: 503 }
    );
  }

  if (!verifyReminderSchedulerSecret(authHeader)) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "unauthorized",
          message: "Unauthorized reminder scheduler invocation.",
        },
      },
      { status: 401 }
    );
  }

  // Note: MedPass does not embed Supabase service_role credentials in application code;
  // scheduled delivery inside user sessions runs automatically via processDuePatientNotifications,
  // while cross-account cron execution requires dedicated Supabase pg_cron / Edge Function wiring.
  return NextResponse.json(
    {
      ok: true,
      mode: "verified_scheduler_acknowledged",
      processedAt: new Date().toISOString(),
    },
    { status: 200 }
  );
}
