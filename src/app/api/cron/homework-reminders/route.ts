import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordCronRun } from "@/lib/cron";
import { runHomeworkReminders } from "@/lib/homework-reminders";

export const dynamic = "force-dynamic";

/** Keep in sync with the schedule in vercel.json — 12:30 UTC is 6pm IST. */
const SCHEDULE = "30 12 * * *";

/**
 * Evening "due tomorrow" homework reminders. Same contract as
 * /api/cron/alerts: GET once a day with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return Sentry.withMonitor(
    "homework-reminders",
    () => recordCronRun("homework-reminders", async () => {
      const schools = await prisma.school.findMany({ where: { isActive: true }, select: { id: true } });
      const results: Record<string, unknown> = {};
      for (const school of schools) {
        try {
          results[school.id] = await runHomeworkReminders(school.id);
        } catch (err) {
          console.error(`[homework-reminders] failed for school ${school.id}`, err);
          Sentry.captureException(err, { tags: { cron: "homework-reminders", schoolId: school.id } });
          results[school.id] = { error: "reminders failed" };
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
