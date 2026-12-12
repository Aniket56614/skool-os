"use server";

import { prisma } from "@/lib/db";
import { assertAuthenticated } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "./auth";

/** Super Admin notifications carry a "p:" prefix in the shared notification list. */
const PLATFORM_PREFIX = "p:";

export async function markNotificationRead(recipientId: string): Promise<ActionResult> {
  const session = await assertAuthenticated();

  if (recipientId.startsWith(PLATFORM_PREFIX)) {
    await prisma.platformNotification.updateMany({
      where: { id: recipientId.slice(PLATFORM_PREFIX.length), userId: session.userId, readAt: null },
      data: { readAt: new Date() },
    });
    revalidatePath("/notifications");
    return { success: "Marked as read." };
  }

  await prisma.notificationRecipient.updateMany({
    where: { id: recipientId, userId: session.userId, readAt: null },
    data: { readAt: new Date() },
  });

  revalidatePath("/notifications");
  return { success: "Marked as read." };
}

export async function markAllNotificationsRead(): Promise<ActionResult> {
  const session = await assertAuthenticated();

  await prisma.notificationRecipient.updateMany({
    where: { userId: session.userId, readAt: null },
    data: { readAt: new Date() },
  });
  if (session.role === "SUPER_ADMIN") {
    await prisma.platformNotification.updateMany({ where: { userId: session.userId, readAt: null }, data: { readAt: new Date() } });
  }

  revalidatePath("/notifications");
  return { success: "All notifications marked as read." };
}

/** Removes already-read notifications from the signed-in user's own inbox. Unread items are kept. */
export async function clearReadNotifications(): Promise<ActionResult> {
  const session = await assertAuthenticated();

  const { count: schoolCount } = await prisma.notificationRecipient.deleteMany({
    where: { userId: session.userId, readAt: { not: null } },
  });
  const { count: platformCount } =
    session.role === "SUPER_ADMIN"
      ? await prisma.platformNotification.deleteMany({ where: { userId: session.userId, readAt: { not: null } } })
      : { count: 0 };
  const count = schoolCount + platformCount;

  revalidatePath("/notifications");
  return { success: count > 0 ? `Cleared ${count} notification${count === 1 ? "" : "s"}.` : "Nothing to clear." };
}
