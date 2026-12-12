import type { UserRole } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth/session";
import { roleCan, type Permission } from "@/lib/rbac";

/**
 * Builds the `assertPermission` stand-in used by action tests. It applies the
 * real role → permission table, so tests still catch a role gaining or losing
 * access to fees, marks or attendance.
 */
export function sessionFor(role: UserRole, overrides: Partial<SessionPayload> = {}): SessionPayload {
  return {
    userId: "user-1",
    email: "user@school.test",
    name: "Test User",
    fingerprint: "fp",
    role,
    schoolId: "school-1",
    staffId: role === "TEACHER" ? "staff-1" : null,
    ...overrides,
  } as SessionPayload;
}

export function fakeAssertPermission(getSession: () => SessionPayload) {
  return async (permission: Permission) => {
    const session = getSession();
    if (!roleCan(session.role, permission)) throw new Error("You do not have permission to do that.");
    return session;
  };
}
