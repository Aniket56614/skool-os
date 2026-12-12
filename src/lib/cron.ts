import "server-only";

import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notifySuperAdmins } from "@/lib/platform-notify";

/** The shared-secret check every scheduled endpoint uses: `Authorization: Bearer $CRON_SECRET`. */
export function cronUnauthorized(request: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

/**
 * Runs a scheduled job and records the outcome in CronRun, which the platform
 * status page reads. The job's own result is returned (or its error rethrown).
 */
export async function recordCronRun<T>(job: string, run: () => Promise<T>): Promise<T> {
  const startedAt = new Date();
  try {
    const result = await run();
    await prisma.cronRun
      .create({ data: { job, ok: true, startedAt, finishedAt: new Date(), summary: JSON.parse(JSON.stringify(result ?? null)) as Prisma.InputJsonValue } })
      .catch((err) => console.error(`[cron] could not record run of ${job}`, err));
    return result;
  } catch (err) {
    await prisma.cronRun
      .create({ data: { job, ok: false, startedAt, finishedAt: new Date(), error: err instanceof Error ? err.message : String(err) } })
      .catch((e) => console.error(`[cron] could not record failed run of ${job}`, e));
    await notifySuperAdmins({
      kind: "job-failed",
      title: `The daily job "${job}" failed`,
      body: (err instanceof Error ? err.message : String(err)).slice(0, 200),
      href: "/platform/status#jobs",
      permission: "platform.editSchools",
      dedupeKey: `job:${job}:${startedAt.toISOString().slice(0, 10)}`,
    });
    throw err;
  }
}
