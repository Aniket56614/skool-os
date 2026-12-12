import "server-only";

import type { Prisma } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth/session";
import { roleCan } from "@/lib/rbac";
import { teachingAssignments } from "@/lib/teaching-assignments.server";

/**
 * Which conduct records a viewer may read.
 * - conduct.manage (leadership, coordinator): everything, confidential notes included.
 * - teachers: what they wrote, plus non-confidential records about students in sections they teach.
 * - parents: records the school chose to share about their own children.
 */
export async function conductScope(session: SessionPayload): Promise<{ where: Prisma.ConductRecordWhereInput; sectionIds: string[] | null } | null> {
  const schoolId = session.schoolId ?? "";
  if (roleCan(session, "conduct.manage")) return { where: { schoolId }, sectionIds: null };
  if (roleCan(session, "conduct.record") && session.staffId) {
    const a = await teachingAssignments(schoolId, session.staffId);
    const sectionIds = [...new Set([...a.classSectionIds, ...a.pairs.map(([s]) => s)])];
    return {
      where: { schoolId, OR: [{ reportedById: session.userId }, { confidential: false, student: { sectionId: { in: sectionIds } } }] },
      sectionIds,
    };
  }
  if (roleCan(session, "conduct.viewOwn")) {
    return { where: { schoolId, shareWithParent: true, confidential: false, student: { guardians: { some: { guardian: { userId: session.userId } } } } }, sectionIds: [] };
  }
  return null;
}
