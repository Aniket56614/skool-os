"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { liftLockout } from "@/lib/auth/login-throttle";
import { forgetCachedMaintenance, getPlatformSettings } from "@/lib/platform-settings";
import { personName } from "@/lib/user-display";

type Result = { error?: string; success?: string };

// ---------------------------------------------------------------------------
// Sign out everywhere
// ---------------------------------------------------------------------------

/** Ends every session a school user has, on every device (they can sign straight back in). */
export async function signOutUserEverywhere(userId: string): Promise<Result> {
  const session = await assertPermission("platform.support");
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { staff: true, guardian: true, student: true },
  });
  if (!user || !user.schoolId) return { error: "User not found." };

  const updated = await prisma.user.update({ where: { id: userId }, data: { sessionEpoch: { increment: 1 } } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: userId,
    entityLabel: personName(user),
    before: { sessionEpoch: user.sessionEpoch },
    after: { sessionEpoch: updated.sessionEpoch },
    description: "Signed out of every device by Super Admin",
    schoolId: user.schoolId,
  });
  revalidatePath(`/platform/schools/${user.schoolId}`);
  revalidatePath("/platform/people");
  return { success: "Signed out everywhere." };
}

/** Ends every session of every user in a school, e.g. after a suspected compromise. */
export async function signOutSchoolEverywhere(schoolId: string): Promise<Result> {
  const session = await assertPermission("platform.support");
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  if (!school) return { error: "School not found." };

  const { count } = await prisma.user.updateMany({ where: { schoolId }, data: { sessionEpoch: { increment: 1 } } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: schoolId,
    entityLabel: school.name,
    description: `All ${count} logins signed out of every device by Super Admin`,
    schoolId,
  });
  revalidatePath(`/platform/schools/${schoolId}`);
  return { success: `Signed out ${count} login${count === 1 ? "" : "s"}.` };
}

// ---------------------------------------------------------------------------
// Lockouts
// ---------------------------------------------------------------------------

const lockoutSchema = z.object({ kind: z.enum(["email", "ip"]), value: z.string().trim().min(1).max(254) });

/** Lets a locked-out account (or IP) try again straight away. Not audited: no record changes, only a throttle counter. */
export async function unlockSignIn(input: z.infer<typeof lockoutSchema>): Promise<Result> {
  await assertPermission("platform.support");
  const parsed = lockoutSchema.safeParse(input);
  if (!parsed.success) return { error: "Unknown lockout." };
  await liftLockout(parsed.data.kind, parsed.data.value);
  revalidatePath("/platform/security");
  revalidatePath("/platform/people");
  return { success: parsed.data.kind === "email" ? "Account unlocked. They can sign in now." : "IP address unlocked." };
}

// ---------------------------------------------------------------------------
// Maintenance (read-only) windows
// ---------------------------------------------------------------------------

const maintenanceSchema = z.object({
  /** ISO date-time the read-only window ends; empty ends it now. */
  until: z.string().trim(),
  message: z.string().trim().max(300).optional(),
});

function parseUntil(until: string): { date: Date | null } | { error: string } {
  if (!until) return { date: null };
  const date = new Date(until);
  if (Number.isNaN(date.getTime())) return { error: "Enter a valid end time." };
  if (date.getTime() <= Date.now()) return { error: "The end time must be in the future." };
  if (date.getTime() > Date.now() + 7 * 86_400_000) return { error: "Maintenance can run for a week at most." };
  return { date };
}

/** Makes one school read-only until a time (or ends it). Its users can still sign in and look. */
export async function setSchoolReadOnly(schoolId: string, input: z.infer<typeof maintenanceSchema>): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  const parsed = maintenanceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const until = parseUntil(parsed.data.until);
  if ("error" in until) return until;
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };

  const updated = await prisma.school.update({
    where: { id: schoolId },
    data: { readOnlyUntil: until.date, readOnlyMessage: until.date ? parsed.data.message || null : null },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: schoolId,
    entityLabel: school.name,
    before: school,
    after: updated,
    description: until.date ? "School made read-only for maintenance" : "Maintenance ended",
    schoolId,
  });
  revalidatePath(`/platform/schools/${schoolId}`);
  return { success: until.date ? "The school is read-only until then." : "Maintenance ended. The school can make changes again." };
}

/** Makes every school read-only until a time (or ends it). Super Admins keep working. */
export async function setPlatformMaintenance(input: z.infer<typeof maintenanceSchema>): Promise<Result> {
  const session = await assertPermission("platform.editSchools");
  const parsed = maintenanceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const until = parseUntil(parsed.data.until);
  if ("error" in until) return until;

  const before = await getPlatformSettings();
  const data = { maintenanceUntil: until.date, maintenanceMessage: until.date ? parsed.data.message || null : null };
  const after = await prisma.platformSettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  forgetCachedMaintenance();
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "PlatformSettings",
    entityLabel: "Platform maintenance",
    before: { maintenanceUntil: before.maintenanceUntil, maintenanceMessage: before.maintenanceMessage },
    after: { maintenanceUntil: after.maintenanceUntil, maintenanceMessage: after.maintenanceMessage },
    description: until.date ? "Platform put in maintenance (read-only)" : "Platform maintenance ended",
    schoolId: null,
  });
  revalidatePath("/platform/status");
  return {
    success: until.date
      ? "Every school is read-only until then. Other app servers pick this up within 30 seconds."
      : "Maintenance ended. Other app servers pick this up within 30 seconds.",
  };
}
