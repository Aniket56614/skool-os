import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { unguardedPrisma } from "@/lib/db";
import { createSession, credentialFingerprint, SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * A support session ran out (or was ended from elsewhere): close it and put
 * the Super Admin back in their own session, on that school's platform page.
 * Anything that doesn't check out falls back to a normal sign-out.
 */
export async function GET(request: NextRequest) {
  const signOut = () => NextResponse.redirect(new URL("/auth/signout?reason=expired", request.url));

  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;
  if (!session?.supportSessionId || !session.impersonatorId) return signOut();

  const [support, original] = await Promise.all([
    unguardedPrisma.supportSession.findUnique({ where: { id: session.supportSessionId }, select: { schoolId: true, superAdminId: true } }),
    unguardedPrisma.user.findUnique({ where: { id: session.impersonatorId }, include: { staff: true } }),
  ]);
  if (
    !support ||
    !original ||
    support.superAdminId !== original.id ||
    !original.isActive ||
    original.role !== "SUPER_ADMIN" ||
    session.impersonatorFingerprint !== credentialFingerprint(original)
  ) {
    return signOut();
  }

  await unguardedPrisma.supportSession.updateMany({
    where: { id: session.supportSessionId, endedAt: null },
    data: { endedAt: new Date() },
  });
  await createSession({
    userId: original.id,
    email: original.email,
    name: original.staff ? `${original.staff.firstName} ${original.staff.lastName}` : (original.name ?? original.email),
    role: original.role,
    schoolId: original.schoolId,
    staffId: original.staff?.id ?? null,
    fingerprint: credentialFingerprint(original),
  });
  return NextResponse.redirect(new URL(`/platform/schools/${support.schoolId}?support=ended`, request.url));
}
