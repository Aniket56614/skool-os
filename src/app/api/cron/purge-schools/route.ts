import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { cronUnauthorized, recordCronRun } from "@/lib/cron";
import { purgeSchool } from "@/lib/school-purge";
import { pruneLoginEvents } from "@/lib/login-events";
import { prunePlatformNotifications } from "@/lib/platform-notify";

export const dynamic = "force-dynamic";

/** Keep in sync with the schedule in vercel.json. */
const SCHEDULE = "0 21 * * *";

/** Permanently deletes schools whose 30-day deletion grace period has passed, and prunes old sign-in history. */
export async function GET(request: Request) {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  return Sentry.withMonitor(
    "purge-schools",
    () =>
      recordCronRun("purge-schools", async () => {
        const due = await prisma.school.findMany({
          where: { isActive: false, deletionScheduledAt: { not: null, lte: new Date() } },
          select: { id: true, name: true },
        });
        const purged: string[] = [];
        const failed: string[] = [];
        // One school that can't be purged mustn't block the others (or the pruning below); it retries tomorrow.
        for (const school of due) {
          try {
            await purgeSchool(school.id);
            purged.push(school.name);
          } catch (err) {
            console.error(`[purge] could not purge school ${school.id}`, err);
            Sentry.captureException(err, { tags: { cron: "purge-schools", schoolId: school.id } });
            failed.push(school.name);
          }
        }
        return { purged, failed, loginEventsPruned: await pruneLoginEvents(), notificationsPruned: await prunePlatformNotifications() };
      }).then((summary) => NextResponse.json(summary)),
    { schedule: { type: "crontab", value: SCHEDULE }, timezone: "Etc/UTC", checkinMargin: 30, maxRuntime: 10 }
  );
}
