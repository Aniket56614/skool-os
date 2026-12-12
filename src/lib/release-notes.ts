import "server-only";

import { cookies } from "next/headers";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { STAFF_ROLES } from "@/lib/rbac";

const ADMIN_ROLES: UserRole[] = ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"];

/** Notes older than this are never shown, so a long-unused account doesn't open to a backlog. */
const SHOW_FOR_DAYS = 60;

export function audienceIncludes(audience: string, role: UserRole): boolean {
  if (audience === "ADMINS") return ADMIN_ROLES.includes(role);
  if (audience === "STAFF") return STAFF_ROLES.includes(role);
  return true;
}

/**
 * The "What's new" notes this school user hasn't seen. Costs one small query
 * on a normal page load; a second (the user's last-seen time) only when a
 * note is newer than the browser's "seen" cookie. `syncCookie` says the
 * database knew more than the cookie, so the page should refresh it.
 */
export async function unseenReleaseNotes(user: { userId: string; role: UserRole }) {
  const notes = await prisma.releaseNote.findMany({
    where: { publishedAt: { gte: new Date(Date.now() - SHOW_FOR_DAYS * 86_400_000) } },
    orderBy: { publishedAt: "desc" },
    take: 5,
  });
  const mine = notes.filter((n) => audienceIncludes(n.audience, user.role));
  if (mine.length === 0) return { notes: [], syncCookie: null as string | null };

  const cookie = (await cookies()).get("release-seen")?.value;
  const cookieAt = cookie ? Date.parse(cookie) : NaN;
  if (!Number.isNaN(cookieAt) && mine[0].publishedAt.getTime() <= cookieAt) return { notes: [], syncCookie: null };

  const row = await prisma.user.findUnique({ where: { id: user.userId }, select: { lastSeenReleaseAt: true, createdAt: true } });
  // A brand-new account starts from when it was created: no backlog of old notes.
  const since = row?.lastSeenReleaseAt ?? row?.createdAt ?? new Date();
  const unseen = mine.filter((n) => n.publishedAt > since);
  return { notes: unseen, syncCookie: unseen.length === 0 ? since.toISOString() : null };
}
