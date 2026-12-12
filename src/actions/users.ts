"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { LAST_ADMIN_ERROR, isLastSchoolAdmin } from "@/lib/staff-roles";
import type { ActionResult } from "./auth";

export async function toggleUserActive(userId: string): Promise<ActionResult> {
  const session = await assertPermission("users.manage");
  if (!session.schoolId) return { error: "No school context." };

  if (userId === session.userId) return { error: "You cannot deactivate your own account." };

  const user = await prisma.user.findFirst({ where: { id: userId, schoolId: session.schoolId } });
  if (!user) return { error: "User not found." };
  if (user.isActive && user.role === "SCHOOL_ADMIN" && (await isLastSchoolAdmin(session.schoolId, user.id))) return { error: LAST_ADMIN_ERROR };

  const updated = await prisma.user.update({ where: { id: userId }, data: { isActive: !user.isActive } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "User",
    entityId: userId,
    entityLabel: user.email,
    before: user,
    after: updated,
    description: updated.isActive ? "Account reactivated" : "Account deactivated",
  });

  revalidatePath("/users");
  return { success: updated.isActive ? "Account reactivated." : "Account deactivated." };
}
