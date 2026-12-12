import "server-only";

import type { SessionPayload } from "@/lib/auth/session";
import { consumeRateLimit, type RateLimitResult } from "@/lib/rate-limit";
import { isPlatformSession } from "./tools-platform";

const WINDOW_SECONDS = 10 * 60;
const MAX_REQUESTS = 20;

const DAY_SECONDS = 24 * 60 * 60;
/** Questions per account per day for every role except School Admin and Super Admin. */
export const DAILY_QUESTION_LIMIT = 25;

/** School Admins and Super Admins get no daily cap and may ask broader questions; everyone else is kept to school data. */
export function isUnrestrictedAssistantUser(session: SessionPayload): boolean {
  return session.role === "SCHOOL_ADMIN" || session.role === "SUPER_ADMIN" || isPlatformSession(session);
}

/**
 * Per-user throttle to cap Gemini API usage. Counted in Postgres (see
 * `consumeRateLimit`), so the limit holds across every serverless instance.
 * Restricted roles also get a daily allowance on top of the burst limit.
 */
export async function checkRateLimit(session: SessionPayload): Promise<RateLimitResult & { daily?: boolean }> {
  const burst = await consumeRateLimit(`ai:user:${session.userId}`, MAX_REQUESTS, WINDOW_SECONDS);
  if (!burst.ok || isUnrestrictedAssistantUser(session)) return burst;

  const daily = await consumeRateLimit(`ai:user-day:${session.userId}`, DAILY_QUESTION_LIMIT, DAY_SECONDS);
  return daily.ok ? daily : { ...daily, daily: true };
}
