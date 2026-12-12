import type { Prisma } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth/session";

/**
 * Which student leave requests a reviewer may see and decide on. A plain
 * Teacher only reviews requests for the section they are class teacher of;
 * admin-tier roles review every student in the school.
 */
export function studentLeaveReviewScope(session: SessionPayload): Prisma.StudentLeaveRequestWhereInput {
  const base = { schoolId: session.schoolId ?? "" };
  if (session.role !== "TEACHER") return base;
  return { ...base, student: { section: { classTeacherId: session.staffId ?? "" } } };
}
