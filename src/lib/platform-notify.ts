import "server-only";

import { unguardedPrisma } from "@/lib/db";
import { roleCan, type Permission } from "@/lib/rbac";

export type PlatformNotificationKind =
  | "ticket-new"
  | "ticket-reply"
  | "ticket-assigned"
  | "trial-request"
  | "job-failed"
  | "school-limit"
  | "note-reminder"
  | "contract-renewal"
  | "approval-requested"
  | "approval-decided"
  | "upgrade-request"
  | "invoice-paid";

/**
 * In-app notifications for Super Admins: the bell in the topbar and the
 * Notifications page. Each one goes to the active Super Admins whose platform
 * role can act on it (`permission`), or just to `userIds`, minus whoever
 * caused it. A `dedupeKey` makes repeats a no-op (one "school at its limit"
 * a week, not one per page load).
 *
 * Never throws: a notification failing must not fail the change behind it.
 * Uses the unguarded client: a read-only support session or maintenance
 * mustn't stop the platform team hearing about it.
 */
export async function notifySuperAdmins(input: {
  kind: PlatformNotificationKind;
  title: string;
  body?: string | null;
  href?: string | null;
  permission?: Permission;
  userIds?: string[];
  exceptUserId?: string | null;
  dedupeKey?: string | null;
}): Promise<number> {
  try {
    const admins = await unguardedPrisma.user.findMany({
      where: { role: "SUPER_ADMIN", isActive: true, ...(input.userIds ? { id: { in: input.userIds } } : {}) },
      select: { id: true, platformRole: true },
    });
    const to = admins
      .filter((a) => a.id !== input.exceptUserId)
      .filter((a) => !input.permission || roleCan({ role: "SUPER_ADMIN", platformRole: a.platformRole }, input.permission))
      .map((a) => a.id);
    if (to.length === 0) return 0;
    const { count } = await unguardedPrisma.platformNotification.createMany({
      data: to.map((userId) => ({
        userId,
        kind: input.kind,
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 400) ?? null,
        href: input.href ?? null,
        dedupeKey: input.dedupeKey ?? null,
      })),
      skipDuplicates: true,
    });
    return count;
  } catch (err) {
    console.error("[platform notify] could not notify Super Admins", err);
    return 0;
  }
}

/** Notifications older than this are deleted by the daily purge job. */
export const PLATFORM_NOTIFICATION_RETENTION_DAYS = 60;

export async function prunePlatformNotifications(): Promise<number> {
  const cutoff = new Date(Date.now() - PLATFORM_NOTIFICATION_RETENTION_DAYS * 86_400_000);
  const { count } = await unguardedPrisma.platformNotification.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}
