import "server-only";

import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";

export type FamilyStudent = {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
  classId: string;
  sectionId: string;
  className: string;
  sectionName: string;
  classTeacherId: string | null;
};

/**
 * The students a family login speaks for: a parent's linked children, or a
 * student's own record. Empty for staff.
 */
export async function familyStudents(session: Pick<SessionPayload, "role" | "userId" | "schoolId">): Promise<FamilyStudent[]> {
  if (!session.schoolId || (session.role !== "PARENT" && session.role !== "STUDENT")) return [];
  const where =
    session.role === "PARENT"
      ? { schoolId: session.schoolId, status: "ACTIVE" as const, guardians: { some: { guardian: { userId: session.userId } } } }
      : { schoolId: session.schoolId, userId: session.userId };
  const students = await prisma.student.findMany({
    where,
    include: { class: { select: { name: true } }, section: { select: { name: true, classTeacherId: true } } },
    orderBy: { firstName: "asc" },
  });
  return students.map((s) => ({
    id: s.id,
    firstName: s.firstName,
    lastName: s.lastName,
    admissionNumber: s.admissionNumber,
    classId: s.classId,
    sectionId: s.sectionId,
    className: s.class.name,
    sectionName: s.section.name,
    classTeacherId: s.section.classTeacherId,
  }));
}
