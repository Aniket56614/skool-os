import "server-only";

import { prisma } from "@/lib/db";
import { schoolLimits } from "@/lib/plans";

export type LimitKind = "students" | "staff";

const LIMIT_NOUNS: Record<LimitKind, string> = { students: "active students", staff: "active staff" };

export async function countActive(schoolId: string, kind: LimitKind): Promise<number> {
  return kind === "students"
    ? prisma.student.count({ where: { schoolId, status: "ACTIVE" } })
    : prisma.staff.count({ where: { schoolId, employmentStatus: "ACTIVE" } });
}

/** How many more active students/staff the school's plan allows; null = unlimited. */
export async function remainingCapacity(schoolId: string, kind: LimitKind): Promise<number | null> {
  const school = await prisma.school.findUnique({
    where: { id: schoolId },
    select: { plan: true, planExpiresAt: true, extraModules: true, disabledModules: true, maxStudents: true, maxStaff: true },
  });
  if (!school) return null;
  const limit = schoolLimits(school)[kind];
  if (limit === null) return null;
  return Math.max(0, limit - (await countActive(schoolId, kind)));
}

export function limitReachedMessage(kind: LimitKind): string {
  return `Your school has reached the number of ${LIMIT_NOUNS[kind]} its plan allows. Ask the platform administrator to raise the limit or upgrade the plan.`;
}

/** Whether `incomingBytes` more uploads fit in the school's storage allowance; an error message if not. */
export async function checkStorage(schoolId: string, incomingBytes: number): Promise<string | null> {
  const [school, used] = await Promise.all([
    prisma.school.findUnique({
      where: { id: schoolId },
      select: { plan: true, planExpiresAt: true, extraModules: true, disabledModules: true, maxStorageMb: true },
    }),
    prisma.attachment.aggregate({ where: { schoolId }, _sum: { fileSize: true } }),
  ]);
  if (!school) return null;
  const limitMb = schoolLimits(school).storageMb;
  if (limitMb === null) return null;
  if ((used._sum.fileSize ?? 0) + incomingBytes > limitMb * 1024 * 1024) {
    return "Your school has used all the file storage its plan allows. Ask the platform administrator to raise the limit or upgrade the plan.";
  }
  return null;
}

/** An error message when one more student/staff member would exceed the plan, else null. */
export async function checkCapacity(schoolId: string, kind: LimitKind): Promise<string | null> {
  const remaining = await remainingCapacity(schoolId, kind);
  return remaining !== null && remaining <= 0 ? limitReachedMessage(kind) : null;
}
