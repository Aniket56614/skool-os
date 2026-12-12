import type { Prisma } from "@prisma/client";

/**
 * Staff who can take a class period: anyone with the Teacher role, plus anyone with subjects on
 * their profile (e.g. a principal who also teaches). Drivers, accountants etc. are left out.
 */
export const teachingStaffWhere = {
  OR: [{ user: { role: "TEACHER" } }, { subjects: { some: {} } }],
} satisfies Prisma.StaffWhereInput;
