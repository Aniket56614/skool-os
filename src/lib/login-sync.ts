import "server-only";

import { prisma } from "@/lib/db";

/**
 * Keeps portal logins in step with student status: a student's own login works
 * only while they're ACTIVE, and a parent's while at least one of their
 * children is. Call after any change to a student's status (status control,
 * transfer certificate, promotion and its undo).
 *
 * Only logins whose state is wrong are touched, so a login an admin switched
 * off by hand stays off until that student's status next changes.
 */
export async function syncStudentLogins(studentIds: string[]): Promise<void> {
  if (studentIds.length === 0) return;
  const students = await prisma.student.findMany({
    where: { id: { in: studentIds } },
    select: {
      status: true,
      user: { select: { id: true, isActive: true } },
      guardians: {
        select: {
          guardian: {
            select: {
              user: { select: { id: true, isActive: true } },
              students: { select: { student: { select: { status: true } } } },
            },
          },
        },
      },
    },
  });

  const enable = new Set<string>();
  const disable = new Set<string>();
  const want = (user: { id: string; isActive: boolean } | null, active: boolean) => {
    if (!user || user.isActive === active) return;
    (active ? enable : disable).add(user.id);
  };

  for (const student of students) {
    want(student.user, student.status === "ACTIVE");
    for (const { guardian } of student.guardians) {
      want(guardian.user, guardian.students.some((s) => s.student.status === "ACTIVE"));
    }
  }

  await prisma.$transaction([
    prisma.user.updateMany({ where: { id: { in: [...enable] } }, data: { isActive: true } }),
    prisma.user.updateMany({ where: { id: { in: [...disable] } }, data: { isActive: false } }),
  ]);
}
