import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { cronUnauthorized, recordCronRun } from "@/lib/cron";
import { runDailyDigest } from "@/lib/daily-digest";

export const dynamic = "force-dynamic";

/** Keep in sync with the schedule in vercel.json — 12:00 UTC is 5:30pm IST. */
const SCHEDULE = "0 12 * * *";

/**
 * End-of-day summary email for principals, vice principals and school
 * admins. Same contract as the other crons: GET with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  return Sentry.withMonitor(
    "daily-digest",
    () =>
      recordCronRun("daily-digest", async () => {
        const schools = await prisma.school.findMany({ where: { isActive: true }, select: { id: true } });
        const results: Record<string, unknown> = {};
        // One school at a time: each digest runs a few batches of queries and the pooler is small.
        for (const school of schools) {
          try {
            results[school.id] = await runDailyDigest(school.id);
          } catch (err) {
            console.error(`[daily-digest] failed for school ${school.id}`, err);
            Sentry.captureException(err, { tags: { cron: "daily-digest", schoolId: school.id } });
            results[school.id] = { error: "digest failed" };
          }
        }
        return { schools: schools.length, results };
      }).then((summary) => NextResponse.json(summary)),
    { schedule: { type: "crontab", value: SCHEDULE }, timezone: "Etc/UTC", checkinMargin: 30, maxRuntime: 10 }
  );
}
