import "server-only";

import { after } from "next/server";
import { headers } from "next/headers";
import { unguardedPrisma } from "@/lib/db";
import { clientIp } from "@/lib/rate-limit";

export type LoginFailure = "password" | "locked" | "inactive" | "schoolInactive" | "twoFactor" | "unknown";

export const LOGIN_FAILURE_LABELS: Record<LoginFailure, string> = {
  password: "Wrong password",
  locked: "Locked out",
  inactive: "Account deactivated",
  schoolInactive: "School inactive",
  // Two-factor login was removed; kept so older sign-in history still has a label.
  twoFactor: "Wrong 2FA code",
  unknown: "No such account",
};

/** How long sign-in history is kept. */
export const LOGIN_EVENT_RETENTION_DAYS = 90;

/**
 * Records a sign-in attempt for the security page. Written after the response
 * is sent, so it never slows sign-in down, and never fails it. This is not the
 * audit log (which only holds data changes).
 */
export async function recordLoginEvent(event: {
  email: string;
  success: boolean;
  reason?: LoginFailure;
  userId?: string | null;
  schoolId?: string | null;
}): Promise<void> {
  const [ip, userAgent] = await Promise.all([clientIp().catch(() => null), headers().then((h) => h.get("user-agent")).catch(() => null)]);
  after(async () => {
    await unguardedPrisma.loginEvent
      .create({
        data: {
          email: event.email.slice(0, 254),
          success: event.success,
          reason: event.reason ?? null,
          userId: event.userId ?? null,
          schoolId: event.schoolId ?? null,
          ip: ip && ip !== "unknown" ? ip : null,
          userAgent: userAgent?.slice(0, 300) ?? null,
        },
      })
      .catch((err) => console.error("[login events] could not record attempt", err));
  });
}

/** Deletes sign-in history older than the retention period. Run by a daily job. */
export async function pruneLoginEvents(): Promise<number> {
  const cutoff = new Date(Date.now() - LOGIN_EVENT_RETENTION_DAYS * 86_400_000);
  const { count } = await unguardedPrisma.loginEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}

/** A short "Chrome on Windows" style label from a user-agent string. */
export function describeUserAgent(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  if (!browser && !os) return null;
  return [browser ?? "Browser", os ? `on ${os}` : null].filter(Boolean).join(" ");
}
