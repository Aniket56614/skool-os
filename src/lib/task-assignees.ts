import "server-only";

import { prisma } from "@/lib/db";
import { roleCan, type Access } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";

/** Who may create tasks at all: school-wide task managers, or the transport desk (drivers only). */
export function canCreateTasks(session: Access) {
  return roleCan(session, "tasks.manage") || roleCan(session, "tasks.assignDrivers");
}

/** People `session` may assign a task to: every active staff member, or only driver logins. */
export async function taskAssigneeOptions(session: Access, schoolId: string) {
  const driversOnly = !roleCan(session, "tasks.manage");
  const staff = await prisma.staff.findMany({
    where: { schoolId, employmentStatus: "ACTIVE", ...(driversOnly ? { user: { role: "DRIVER" } } : {}) },
    select: { userId: true, firstName: true, lastName: true, designation: true, driverProfile: { select: { route: { select: { name: true } } } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  return staff.map((s) => ({
    id: s.userId,
    name: `${s.firstName} ${s.lastName}`,
    detail: driversOnly ? (s.driverProfile?.route?.name ?? "No route") : s.designation,
  }));
}

/**
 * Server-side check behind the picker: without tasks.manage, a task must go to
 * an active driver login in the same school. Returns an error message or null.
 */
export async function checkTaskAssignee(session: SessionPayload, assignedToId: string | null | undefined) {
  if (roleCan(session, "tasks.manage")) return null;
  if (!roleCan(session, "tasks.assignDrivers")) return "You do not have permission to do that.";
  if (!assignedToId) return "Choose the driver this task is for.";
  const driver = await prisma.user.findFirst({
    where: { id: assignedToId, schoolId: session.schoolId ?? "", role: "DRIVER", staff: { employmentStatus: "ACTIVE" } },
    select: { id: true },
  });
  return driver ? null : "You can only assign tasks to drivers.";
}
