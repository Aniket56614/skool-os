import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { cronUnauthorized, recordCronRun } from "@/lib/cron";
import { sendWeeklyDigest } from "@/lib/platform-jobs";

export const dynamic = "force-dynamic";

/** Keep in sync with the schedule in vercel.json — Mondays 03:30 UTC is 9am IST. */
const SCHEDULE = "30 3 * * 1";

/** Emails each Super Admin (who hasn't turned it off) what needs attention on the platform this week. */
export async function GET(request: Request) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  return Sentry.withMonitor(
    "weekly-digest",
    () => recordCronRun("weekly-digest", sendWeeklyDigest).then((summary) => NextResponse.json(summary)),
    { schedule: { type: "crontab", value: SCHEDULE }, timezone: "Etc/UTC", checkinMargin: 30, maxRuntime: 10 }
  );
}
