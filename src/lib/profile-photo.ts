import "server-only";

import { prisma } from "@/lib/db";

/**
 * A person's photo lives on their profile (Staff/Student/Guardian) so it shows
 * up wherever that profile is listed. Only accounts with no profile (e.g. Super
 * Admin) fall back to the User row.
 */
export async function userPhotoUrl(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      photoUrl: true,
      staff: { select: { photoUrl: true } },
      student: { select: { photoUrl: true } },
      guardian: { select: { photoUrl: true } },
    },
  });
  if (!user) return null;
  if (user.staff) return user.staff.photoUrl;
  if (user.student) return user.student.photoUrl;
  if (user.guardian) return user.guardian.photoUrl;
  return user.photoUrl;
}
