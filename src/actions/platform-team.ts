"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { PlatformRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { generateTempPassword, hashPassword } from "@/lib/auth/password";
import { recordAudit } from "@/lib/audit";
import { platformInviteEmail, sendEmail } from "@/lib/email";
import { emailLink } from "@/lib/app-url";
import { PLATFORM_ROLE_LABELS } from "@/lib/rbac";
import { emailSchema } from "@/lib/validations/common";

type Result = { error?: string; success?: string };
export type InviteResult = Result & { email?: string; tempPassword?: string; emailSent?: boolean };

const roleSchema = z.enum(["OWNER", "SUPPORT", "BILLING"]);

async function findSuperAdmin(userId: string) {
  return prisma.user.findFirst({ where: { id: userId, role: "SUPER_ADMIN" } });
}

/** Owners other than `exceptId` who are active. Null platformRole counts as Owner. */
async function otherActiveOwners(exceptId: string) {
  return prisma.user.count({
    where: { role: "SUPER_ADMIN", isActive: true, id: { not: exceptId }, OR: [{ platformRole: "OWNER" }, { platformRole: null }] },
  });
}

export async function inviteSuperAdmin(input: { email: string; platformRole: PlatformRole }): Promise<InviteResult> {
  const session = await assertPermission("platform.team");
  const parsed = z.object({ email: emailSchema, platformRole: roleSchema }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { email, platformRole } = parsed.data;
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return { error: "A user with this email already exists." };

  const tempPassword = generateTempPassword();
  const user = await prisma.user.create({
    data: { email, role: "SUPER_ADMIN", platformRole, passwordHash: await hashPassword(tempPassword), mustChangePassword: true },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "User",
    entityId: user.id,
    entityLabel: email,
    after: { email, role: "SUPER_ADMIN", platformRole },
    description: `Super Admin (${PLATFORM_ROLE_LABELS[platformRole]}) invited`,
    schoolId: null,
  });
  revalidatePath("/platform/team");

  try {
    await sendEmail(platformInviteEmail(email, { roleLabel: PLATFORM_ROLE_LABELS[platformRole], password: tempPassword, loginUrl: emailLink("/login") }), {
      kind: "platform-invite",
      userId: user.id,
    });
  } catch (error) {
    console.error(`[platform team] failed to email invite to ${user.id}:`, error);
    return { success: "Invited.", email, tempPassword, emailSent: false };
  }
  return { success: "Invited.", email, tempPassword, emailSent: true };
}

export async function setSuperAdminRole(userId: string, platformRole: PlatformRole): Promise<Result> {
  const session = await assertPermission("platform.team");
  if (!roleSchema.safeParse(platformRole).success) return { error: "Unknown role." };
  if (userId === session.userId) return { error: "You can't change your own role." };
  const user = await findSuperAdmin(userId);
  if (!user) return { error: "Super Admin not found." };
  const wasOwner = (user.platformRole ?? "OWNER") === "OWNER";
  if (wasOwner && platformRole !== "OWNER" && user.isActive && (await otherActiveOwners(userId)) === 0) {
    return { error: "There must always be at least one active Owner." };
  }

  const updated = await prisma.user.update({ where: { id: userId }, data: { platformRole } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: userId,
    entityLabel: user.email,
    before: { platformRole: user.platformRole },
    after: { platformRole: updated.platformRole },
    description: "Super Admin role changed",
    schoolId: null,
  });
  revalidatePath("/platform/team");
  return { success: "Role changed." };
}

export async function setSuperAdminActive(userId: string, isActive: boolean): Promise<Result> {
  const session = await assertPermission("platform.team");
  if (userId === session.userId) return { error: "You can't deactivate yourself." };
  const user = await findSuperAdmin(userId);
  if (!user) return { error: "Super Admin not found." };
  if (!isActive && (user.platformRole ?? "OWNER") === "OWNER" && (await otherActiveOwners(userId)) === 0) {
    return { error: "There must always be at least one active Owner." };
  }

  await prisma.user.update({ where: { id: userId }, data: { isActive } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: userId,
    entityLabel: user.email,
    before: { isActive: user.isActive },
    after: { isActive },
    description: isActive ? "Super Admin reactivated" : "Super Admin deactivated",
    schoolId: null,
  });
  revalidatePath("/platform/team");
  return { success: isActive ? "Reactivated." : "Deactivated." };
}

/** New temporary password and invite email for a Super Admin (e.g. the first one never arrived). */
export async function resendSuperAdminInvite(userId: string): Promise<InviteResult> {
  const session = await assertPermission("platform.team");
  const user = await findSuperAdmin(userId);
  if (!user) return { error: "Super Admin not found." };
  if (userId === session.userId) return { error: "Use your account page to change your own password." };

  const tempPassword = generateTempPassword();
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: userId,
    entityLabel: user.email,
    description: "Super Admin invite re-sent with a new password",
    schoolId: null,
  });
  revalidatePath("/platform/team");

  const roleLabel = PLATFORM_ROLE_LABELS[user.platformRole ?? "OWNER"];
  try {
    await sendEmail(platformInviteEmail(user.email, { roleLabel, password: tempPassword, loginUrl: emailLink("/login") }), { kind: "platform-invite", userId });
  } catch (error) {
    console.error(`[platform team] failed to re-send invite to ${userId}:`, error);
    return { success: "Password reset.", email: user.email, tempPassword, emailSent: false };
  }
  return { success: "Invite re-sent.", email: user.email, tempPassword, emailSent: true };
}

/** The signed-in Super Admin's own Monday digest email: on or off. Not audited: a personal preference. */
export async function setWeeklyDigest(on: boolean): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  await prisma.user.update({ where: { id: session.userId }, data: { weeklyDigest: !!on } });
  revalidatePath("/account");
  return { success: on ? "You'll get the digest every Monday." : "Weekly digest turned off." };
}
