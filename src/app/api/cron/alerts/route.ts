import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordCronRun } from "@/lib/cron";
import { runAlertScan } from "@/lib/alerts/engine";
import { effectiveModules } from "@/lib/plans";

export const dynamic = "force-dynamic";

/** Keep in sync with the schedule in vercel.json. */
const SCHEDULE = "30 1 * * *";

/**
 * Scheduled entry point for the alert engine. Point any scheduler (Vercel
 * Cron, GitHub Actions, cron-job.org) at GET /api/cron/alerts once a day with
 * `Authorization: Bearer $CRON_SECRET`.
 *
 * With Sentry configured, each run is a Sentry Cron Monitor check-in, so a
 * scan that fails, hangs or never starts raises an alert instead of silently
 * not happening.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return Sentry.withMonitor(
    "alert-scan",
    () => recordCronRun("alert-scan", async () => {
      // Smart alerts are a plan feature: only scan schools that have the module.
      const candidates = await prisma.school.findMany({
        where: { isActive: true },
        select: { id: true, plan: true, planExpiresAt: true, extraModules: true, disabledModules: true },
      });
      const schools = candidates.filter((school) => effectiveModules(school).includes("alerts"));
      const results: Record<string, unknown> = {};
      for (const school of schools) {
        try {
          results[school.id] = await runAlertScan(school.id);
        } catch (err) {
          console.error(`[alerts] scan failed for school ${school.id}`, err);
          Sentry.captureException(err, { tags: { cron: "alert-scan", schoolId: school.id } });
          results[school.id] = { error: "scan failed" };
        }
      }
      return { schools: schools.length, results };
    }).then((summary) => NextResponse.json(summary)),
    {
      schedule: { type: "crontab", value: SCHEDULE },
      timezone: "Etc/UTC",
      checkinMargin: 30,
      maxRuntime: 10,
    },
  );
}
