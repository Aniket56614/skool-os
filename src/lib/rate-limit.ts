import "server-only";

import { headers } from "next/headers";
import { prisma } from "@/lib/db";

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

/**
 * Fixed-window counter stored in Postgres, so every app instance (and every
 * serverless invocation) shares one count. The increment and the window reset
 * happen in a single atomic upsert: parallel requests can't all read "under
 * the limit" before any of them is counted.
 *
 * Times are computed in the database (UTC, matching how Prisma stores
 * DateTime) so app-server clock skew can't widen or shrink a window.
 */
export async function consumeRateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  const [row] = await prisma.$queryRaw<{ count: number; retryAfterSeconds: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${key}, 1, now() AT TIME ZONE 'UTC')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimit"."windowStart" <= (now() AT TIME ZONE 'UTC') - make_interval(secs => ${windowSeconds})
        THEN 1 ELSE "RateLimit"."count" + 1 END,
      "windowStart" = CASE
        WHEN "RateLimit"."windowStart" <= (now() AT TIME ZONE 'UTC') - make_interval(secs => ${windowSeconds})
        THEN now() AT TIME ZONE 'UTC' ELSE "RateLimit"."windowStart" END
    RETURNING
      "count",
      CEIL(EXTRACT(EPOCH FROM ("windowStart" + make_interval(secs => ${windowSeconds}) - (now() AT TIME ZONE 'UTC'))))::int
        AS "retryAfterSeconds"`;

  pruneExpired();

  if (row.count <= limit) return { ok: true };
  return { ok: false, retryAfterSeconds: Math.max(1, row.retryAfterSeconds) };
}

/** Gives back one unit, e.g. when an attempt counted up-front turned out to succeed. */
export async function refundRateLimit(key: string): Promise<void> {
  await prisma.rateLimit.updateMany({ where: { key, count: { gt: 0 } }, data: { count: { decrement: 1 } } });
}

export async function resetRateLimit(key: string): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key } });
}

/** Occasionally drop rows whose window ended long ago, so the table stays small. */
function pruneExpired() {
  if (Math.random() > 0.01) return;
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  prisma.rateLimit.deleteMany({ where: { windowStart: { lt: cutoff } } }).catch(() => {});
}

/**
 * Best-effort client IP. `x-real-ip` is set by Vercel and typical nginx
 * setups; otherwise the right-most `x-forwarded-for` entry is the one our own
 * proxy appended (left-most entries are client-controlled). Without a reverse
 * proxy these headers can be spoofed, which is why per-IP limits are only a
 * second layer on top of the per-account ones.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const realIp = h.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = h.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return forwarded?.at(-1) ?? "unknown";
}
