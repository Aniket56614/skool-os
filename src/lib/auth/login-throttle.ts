import "server-only";

import { prisma } from "@/lib/db";
import { clientIp, consumeRateLimit, refundRateLimit, resetRateLimit, type RateLimitResult } from "@/lib/rate-limit";

const LOGIN_WINDOW_SECONDS = 15 * 60;
/** Failed sign-ins allowed per account per window before it is locked. */
const MAX_FAILURES_PER_EMAIL = 5;
/**
 * Failed sign-ins allowed per IP per window. Generous because a whole school
 * often shares one public IP; it exists to stop one source spraying many accounts.
 */
const MAX_FAILURES_PER_IP = 50;

const RESET_WINDOW_SECONDS = 60 * 60;
const MAX_RESET_EMAILS_PER_EMAIL = 3;
const MAX_RESET_REQUESTS_PER_IP = 20;

const emailKey = (email: string) => `login:email:${email}`;
const ipKey = (ip: string) => `login:ip:${ip}`;

export type LoginAttempt = { ok: true; ip: string } | { ok: false; retryAfterMinutes: number };

/**
 * Counts a sign-in attempt against both the account and the source IP
 * *before* the password is checked, so concurrent guesses can't slip past the
 * limit. Call `loginSucceeded` afterwards to un-count a successful attempt —
 * only failures should accumulate.
 */
export async function beginLoginAttempt(email: string): Promise<LoginAttempt> {
  const ip = await clientIp();
  const [byEmail, byIp] = await Promise.all([
    consumeRateLimit(emailKey(email), MAX_FAILURES_PER_EMAIL, LOGIN_WINDOW_SECONDS),
    consumeRateLimit(ipKey(ip), MAX_FAILURES_PER_IP, LOGIN_WINDOW_SECONDS),
  ]);
  const blocked = [byEmail, byIp].filter((r): r is Extract<RateLimitResult, { ok: false }> => !r.ok);
  if (blocked.length === 0) return { ok: true, ip };
  const retryAfterSeconds = Math.max(...blocked.map((r) => r.retryAfterSeconds));
  return { ok: false, retryAfterMinutes: Math.ceil(retryAfterSeconds / 60) };
}

export async function loginSucceeded(email: string, ip: string): Promise<void> {
  await Promise.all([resetRateLimit(emailKey(email)), refundRateLimit(ipKey(ip))]);
}

/** A completed password reset proves ownership of the inbox, so lift any lockout. */
export async function clearLoginLockout(email: string): Promise<void> {
  await resetRateLimit(emailKey(email));
}

/**
 * Throttles "forgot password" requests: per IP (reported to the caller) and
 * per target email (applied silently, so the response never reveals whether
 * an account exists — but a victim's inbox can't be flooded either).
 */
export async function allowResetRequest(email: string): Promise<{ ipAllowed: boolean; sendAllowed: boolean }> {
  const byIp = await consumeRateLimit(`reset:ip:${await clientIp()}`, MAX_RESET_REQUESTS_PER_IP, RESET_WINDOW_SECONDS);
  if (!byIp.ok) return { ipAllowed: false, sendAllowed: false };
  const byEmail = await consumeRateLimit(`reset:email:${email}`, MAX_RESET_EMAILS_PER_EMAIL, RESET_WINDOW_SECONDS);
  return { ipAllowed: true, sendAllowed: byEmail.ok };
}

/** `attempts` counts every attempt in the window, including those refused while locked. */
export type Lockout = { kind: "email" | "ip"; value: string; attempts: number; until: Date };

/** Accounts and IPs locked out of signing in right now, soonest to unlock first. */
export async function currentLockouts(): Promise<Lockout[]> {
  const since = new Date(Date.now() - LOGIN_WINDOW_SECONDS * 1000);
  const rows = await prisma.rateLimit.findMany({
    where: {
      windowStart: { gt: since },
      OR: [
        { key: { startsWith: "login:email:" }, count: { gt: MAX_FAILURES_PER_EMAIL } },
        { key: { startsWith: "login:ip:" }, count: { gt: MAX_FAILURES_PER_IP } },
      ],
    },
    orderBy: { windowStart: "asc" },
  });
  return rows.map((r) => {
    const isEmail = r.key.startsWith("login:email:");
    return {
      kind: isEmail ? "email" : "ip",
      value: r.key.slice(isEmail ? "login:email:".length : "login:ip:".length),
      attempts: r.count,
      until: new Date(r.windowStart.getTime() + LOGIN_WINDOW_SECONDS * 1000),
    };
  });
}

/** Lifts a lockout early (a Super Admin has confirmed it's the real person). */
export async function liftLockout(kind: "email" | "ip", value: string): Promise<void> {
  await resetRateLimit(kind === "email" ? emailKey(value) : ipKey(value));
}
