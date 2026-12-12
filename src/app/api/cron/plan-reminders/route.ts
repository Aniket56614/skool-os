import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { cronUnauthorized, recordCronRun } from "@/lib/cron";
import { runInvoiceJobs, runRenewalReminders } from "@/lib/billing";
import { deliverDueAnnouncements } from "@/lib/announcements";
import { notifyContractRenewals, notifySchoolsAtLimit, sendNoteReminders, sendSetupNudges } from "@/lib/platform-jobs";

export const dynamic = "force-dynamic";

/** Keep in sync with the schedule in vercel.json — 03:30 UTC is 9am IST. */
const SCHEDULE = "30 3 * * *";

/**
 * Daily billing run: renewal reminders 30, 7 and 1 days before a plan ends,
 * automatic invoices, overdue-invoice reminders, and any scheduled
 * announcement that is due (they also go out on page loads; this is the backstop).
 */
export async function GET(request: Request) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  return Sentry.withMonitor(
    "plan-reminders",
    () =>
      recordCronRun("plan-reminders", async () => ({
        renewals: await runRenewalReminders(),
        invoices: await runInvoiceJobs(),
        announcements: await deliverDueAnnouncements(),
        limits: await notifySchoolsAtLimit(),
        setupNudges: await sendSetupNudges(),
        noteReminders: await sendNoteReminders(),
        contractRenewals: await notifyContractRenewals(),
      })).then((summary) => NextResponse.json(summary)),
    { schedule: { type: "crontab", value: SCHEDULE }, timezone: "Etc/UTC", checkinMargin: 30, maxRuntime: 10 }
  );
}
