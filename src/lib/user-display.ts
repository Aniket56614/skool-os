import "server-only";

import { prisma } from "@/lib/db";

/**
 * A display name is derived from whichever profile (Staff/Guardian/Student)
 * the user is linked to, falling back to `User.name` for profile-less accounts, same as the
 * session name computed at login (see actions/auth.ts). Use this whenever a
 * server component needs another user's name outside the session (e.g. the
 * other side of a message thread).
 */
export async function userDisplayName(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { staff: true, guardian: true, student: true },
  });
  if (!user) return "Unknown";
  if (user.staff) return `${user.staff.firstName} ${user.staff.lastName}`;
  if (user.guardian) return `${user.guardian.firstName} ${user.guardian.lastName}`;
  if (user.student) return `${user.student.firstName} ${user.student.lastName}`;
  return user.name ?? user.email;
}

/** `include` for a User relation so `personName` can name it without another query. */
export const withProfileNames = {
  include: {
    staff: { select: { firstName: true, lastName: true } },
    guardian: { select: { firstName: true, lastName: true } },
    student: { select: { firstName: true, lastName: true } },
  },
} as const;

type NamedUser = {
  email: string;
  name?: string | null;
  staff?: { firstName: string; lastName: string } | null;
  guardian?: { firstName: string; lastName: string } | null;
  student?: { firstName: string; lastName: string } | null;
};

/** Same precedence as `userDisplayName`, for a user loaded with `withProfileNames`. */
export function personName(user: NamedUser): string {
  const p = user.staff ?? user.guardian ?? user.student;
  return p ? `${p.firstName} ${p.lastName}` : (user.name ?? user.email);
}
