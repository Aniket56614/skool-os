"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertAuthenticated } from "@/lib/auth/guard";
import { createSession } from "@/lib/auth/session";
import { STAFF_ROLES } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { updateOwnProfileSchema, type UpdateOwnProfileInput } from "@/lib/validations/account";
import { DIGEST_ROLES, runDailyDigest } from "@/lib/daily-digest";
import type { ActionResult } from "./auth";

/**
 * Staff, admins and Super Admins can rename themselves and add a phone number
 * if they have none. Changing an existing phone number or the email stays
 * with the school administrator.
 */
export async function updateOwnProfile(input: UpdateOwnProfileInput): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!STAFF_ROLES.includes(session.role) && session.role !== "SUPER_ADMIN") {
    return { error: "Contact your school administrator to update your details." };
  }

  const parsed = updateOwnProfileSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { firstName, lastName } = parsed.data;
  // The schema has already normalised it to +91XXXXXXXXXX.
  const phone = parsed.data.phone || null;

  const user = await prisma.user.findUnique({ where: { id: session.userId }, include: { staff: true } });
  if (!user) return { error: "Account not found." };
  const staff = user.staff;
  // Super Admins have no administrator above them, so they may change (or clear) their own phone.
  const isSuperAdmin = session.role === "SUPER_ADMIN" && !staff;
  if (!isSuperAdmin && phone && (staff?.phone || user.phone)) {
    return { error: "Your phone number is already set. Contact your school administrator to change it." };
  }

  // Super Admins have no Staff profile: their name and phone live on the User row.
  if (!staff) {
    if (!isSuperAdmin) {
      return { error: "Your account has no staff profile. Contact your school administrator." };
    }
    const name = `${firstName} ${lastName}`;
    await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { name, phone },
      });
      await recordAudit(
        session,
        {
          action: "UPDATE",
          entityType: "User",
          entityId: user.id,
          entityLabel: name,
          before: { name: user.name, phone: user.phone },
          after: { name: updated.name, phone: updated.phone },
          description: "Updated their own details",
        },
        tx
      );
    });
    await createSession({ ...session, name });
    revalidatePath("/", "layout");
    return { success: "Details updated." };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const updated = await tx.staff.update({
      where: { id: staff.id },
      data: { firstName, lastName, ...(phone ? { phone } : {}) },
    });
    await recordAudit(
      session,
      {
        action: "UPDATE",
        entityType: "Staff",
        entityId: staff.id,
        entityLabel: `${firstName} ${lastName}`,
        before: staff,
        after: updated,
        description: "Updated their own details",
      },
      tx
    );
    return updated;
  });

  // The name is carried in the session token; re-issue it so the shell shows the new name.
  await createSession({ ...session, name: `${updated.firstName} ${updated.lastName}` });
  revalidatePath("/", "layout");

  return { success: "Details updated." };
}

/** School leaders switching their end-of-day summary email on or off. */
export async function setDailyDigest(enabled: boolean): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const before = await prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, dailyDigest: true } });
  if (!before) return { error: "Account not found." };
  const after = await prisma.user.update({ where: { id: session.userId }, data: { dailyDigest: enabled }, select: { id: true, dailyDigest: true } });
  await recordAudit(session, { action: "UPDATE", entityType: "User", entityId: session.userId, entityLabel: session.name || session.email, before, after, description: enabled ? "Turned on the daily summary email" : "Turned off the daily summary email" });
  revalidatePath("/account");
  return { success: enabled ? "You'll get the summary every school day at 5:30 pm." : "Daily summary turned off." };
}

/** Sends today's summary to the signed-in leader right now (also handy to preview it). */
export async function sendDigestNow(): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!session.schoolId || !(DIGEST_ROLES as readonly string[]).includes(session.role)) return { error: "The daily summary is for school leaders." };
  const result = await runDailyDigest(session.schoolId, { onlyUserId: session.userId, force: true });
  if (!result.sent) return { error: "Couldn't send the email. Check the school's email settings." };
  return { success: `Sent to ${session.email}. It's also in your notifications.` };
}
