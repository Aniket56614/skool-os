import "server-only";

import type { PlatformAnnouncement, UserRole } from "@prisma/client";
import { asSystem, prisma } from "@/lib/db";
import { notifyUsers } from "@/lib/notifications";
import { STAFF_ROLES } from "@/lib/rbac";

export const ANNOUNCEMENT_ADMIN_ROLES: UserRole[] = ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"];

/** Who an announcement reaches: active users of the audience's roles, in active schools matching its plan / school list. */
export async function announcementRecipients(a: Pick<PlatformAnnouncement, "audience" | "plan" | "schoolIds">) {
  return prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: a.audience === "ADMINS" ? ANNOUNCEMENT_ADMIN_ROLES : STAFF_ROLES },
      school: { isActive: true, ...(a.plan ? { plan: a.plan } : {}), ...(a.schoolIds.length ? { id: { in: a.schoolIds } } : {}) },
    },
    select: { id: true, schoolId: true },
  });
}

/**
 * Sends an announcement's notifications, once. The row is claimed first
 * (sentAt set only if still empty), so a page load and the daily job racing
 * each other can't both send it. Returns how many users it reached, or null
 * when it had already been sent.
 */
export async function deliverAnnouncement(id: string): Promise<number | null> {
  const claimed = await prisma.platformAnnouncement.updateMany({ where: { id, sentAt: null }, data: { sentAt: new Date() } });
  if (claimed.count === 0) return null;
  const announcement = await prisma.platformAnnouncement.findUniqueOrThrow({ where: { id } });

  const recipients = await announcementRecipients(announcement);
  const bySchool = new Map<string, string[]>();
  for (const r of recipients) bySchool.set(r.schoolId!, [...(bySchool.get(r.schoolId!) ?? []), r.id]);

  // One school at a time: each is a single insert, and the pooler is small.
  for (const [schoolId, userIds] of bySchool) {
    await notifyUsers({
      schoolId,
      category: "GENERAL",
      title: announcement.title,
      body: announcement.body,
      userIds,
      relatedEntityType: "PlatformAnnouncement",
      relatedEntityId: announcement.id,
      createdById: announcement.createdById,
    });
  }
  await prisma.platformAnnouncement.update({ where: { id }, data: { schoolCount: bySchool.size, recipientCount: recipients.length } });
  return recipients.length;
}

/** Sends every scheduled announcement whose time has come. */
export async function deliverDueAnnouncements(): Promise<{ sent: string[] }> {
  const due = await prisma.platformAnnouncement.findMany({
    where: { sentAt: null, scheduledFor: { lte: new Date() } },
    orderBy: { scheduledFor: "asc" },
    select: { id: true, title: true },
  });
  const sent: string[] = [];
  for (const a of due) {
    if ((await deliverAnnouncement(a.id)) !== null) sent.push(a.title);
  }
  return { sent };
}

// Page loads check for due announcements so they go out close to their time
// (the daily job only runs once a day), but at most once a minute per server.
let lastCheck = 0;

/** Cheap enough to call on every page load: usually returns without touching the database. */
export async function deliverDueAnnouncementsSoon(): Promise<void> {
  if (Date.now() - lastCheck < 60_000) return;
  lastCheck = Date.now();
  try {
    await asSystem(deliverDueAnnouncements);
  } catch (err) {
    console.error("[announcements] could not deliver scheduled announcements", err);
  }
}

/** How many recipients have read each announcement (by its notification read receipts). */
export async function announcementReads(ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.notification.findMany({
    where: { relatedEntityType: "PlatformAnnouncement", relatedEntityId: { in: ids } },
    select: { relatedEntityId: true, _count: { select: { recipients: { where: { readAt: { not: null } } } } } },
  });
  const reads = new Map<string, number>();
  for (const r of rows) reads.set(r.relatedEntityId!, (reads.get(r.relatedEntityId!) ?? 0) + r._count.recipients);
  return reads;
}
