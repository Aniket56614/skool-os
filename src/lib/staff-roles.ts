import "server-only";

import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, roleCan } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";

/**
 * Who may act on whom among staff. `staff.manage` is held by roles below the
 * school's admins (HR), so it can't by itself be enough to create, promote,
 * reset or switch off someone who manages users and the school — otherwise
 * HR could make themselves School Admin or take over the admin's login.
 */

/** Roles that can manage logins and the school (School Admin, Principal, Vice Principal). */
export function isAdminRole(role: UserRole): boolean {
  return roleCan(role, "users.manage");
}

/** An error when `session` may not grant `role` or act on someone who holds it, otherwise null. */
export function adminRoleError(session: SessionPayload, role: UserRole): string | null {
  if (!isAdminRole(role) || roleCan(session, "users.manage")) return null;
  return `Only a School Admin, Principal or Vice Principal can do this for a ${ROLE_LABELS[role]}.`;
}

/** True when `userId` is the school's only active School Admin, so removing them would leave nobody in charge. */
export async function isLastSchoolAdmin(schoolId: string, userId: string): Promise<boolean> {
  const others = await prisma.user.count({ where: { schoolId, role: "SCHOOL_ADMIN", isActive: true, id: { not: userId } } });
  return others === 0;
}

export const LAST_ADMIN_ERROR = "This is the school's only active School Admin. Make someone else School Admin first.";
