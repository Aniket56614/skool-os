"use server";

import { redirect } from "next/navigation";
import { prisma, unguardedPrisma } from "@/lib/db";
import { supportSessionSchema, type SupportSessionInput } from "@/lib/validations/platform";
import { createSession, credentialFingerprint } from "@/lib/auth/session";
import { getCurrentUser, TEMPORARY_PASSWORD_ERROR } from "@/lib/auth/guard";
import { DEMO_ROLES, ensureDemoAccounts, type DemoRole } from "@/lib/demo-accounts";
import { isFeatureEnabled } from "@/lib/features";
import { roleCan } from "@/lib/rbac";
import type { ActionResult } from "./auth";

export async function startDemoImpersonation(targetRole: DemoRole): Promise<ActionResult> {
  if (!isFeatureEnabled("viewAs")) return { error: "View As is not available in this environment." };
  if (!DEMO_ROLES.includes(targetRole)) return { error: "Unknown role." };

  const session = await getCurrentUser();
  if (!session) return { error: "Not authenticated." };
  if (session.supportSessionId) return { error: "End the support session first." };
  if (session.mustChangePassword) return { error: TEMPORARY_PASSWORD_ERROR };

  // Allowed for a genuine Super Admin, or for anyone already inside a demo
  // "View As" session (so you can hop Teacher -> Student -> School Admin
  // directly). The guard has already verified that the impersonator behind
  // such a session is still an active Super Admin. A real Teacher/Student/etc.
  // signed in with their own credentials has no impersonatorId and is refused.
  const rootImpersonatorId = session.impersonatorId ?? (session.role === "SUPER_ADMIN" ? session.userId : null);
  if (!rootImpersonatorId) {
    return { error: "Only Super Admin can use View As." };
  }

  const demo = await ensureDemoAccounts();
  const target = demo.byRole[targetRole];

  // Carried from the existing View As session, or taken from the Super Admin's
  // current credentials (the guard just verified them) when starting fresh.
  const impersonatorFingerprint = session.impersonatorId
    ? session.impersonatorFingerprint
    : session.fingerprint;

  const targetUser = await prisma.user.findUniqueOrThrow({
    where: { id: target.userId },
    select: { passwordHash: true, role: true, schoolId: true, sessionEpoch: true },
  });

  await createSession({
    userId: target.userId,
    email: target.email,
    name: target.name,
    role: targetUser.role,
    schoolId: targetUser.schoolId,
    staffId: target.staffId,
    fingerprint: credentialFingerprint(targetUser),
    impersonatorId: rootImpersonatorId,
    impersonatorFingerprint,
  });

  redirect("/dashboard");
}

const SUPPORT_SESSION_MINUTES = 60;

/**
 * Super Admin support login: signs in to a real school as its longest-serving
 * active School Admin, for an hour at most. Read-only sessions can't write to
 * the database at all; full-access changes are audited as made "via" the
 * Super Admin. Every session is kept in SupportSession (not the audit log,
 * which only records data changes) and shown on the school's platform page.
 */
export async function startSupportSession(schoolId: string, input: SupportSessionInput): Promise<ActionResult> {
  if (!isFeatureEnabled("supportLogin")) return { error: "Support login is not available in this environment." };
  const session = await getCurrentUser();
  if (!session || session.impersonatorId || !roleCan(session, "platform.support")) {
    return { error: "You do not have permission to start a support session." };
  }
  if (session.mustChangePassword) return { error: TEMPORARY_PASSWORD_ERROR };
  const parsed = supportSessionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { isActive: true, supportAccess: true } });
  if (!school) return { error: "School not found." };
  if (!school.isActive) return { error: "Reactivate the school before signing in to it." };
  if (school.supportAccess === "DISABLED") return { error: "This school has turned off support access." };

  // Schools that require approval: use this Super Admin's approval from the
  // last 24 hours (once). Its mode and reason are the ones the school agreed to.
  let mode = parsed.data.mode;
  let reason = parsed.data.reason;
  let approvalId: string | null = null;
  if (school.supportAccess === "APPROVAL_REQUIRED") {
    const approval = await prisma.supportAccessRequest.findFirst({
      where: { schoolId, superAdminId: session.userId, status: "APPROVED", decidedAt: { gte: new Date(Date.now() - 86_400_000) } },
      orderBy: { decidedAt: "desc" },
    });
    if (!approval) return { error: "This school requires approval. Request access and wait for an admin to approve it." };
    ({ mode, reason } = approval);
    approvalId = approval.id;
  }

  const target = await prisma.user.findFirst({
    where: { schoolId, role: "SCHOOL_ADMIN", isActive: true },
    orderBy: { createdAt: "asc" },
    include: { staff: true },
  });
  if (!target) return { error: "This school has no active School Admin to sign in as." };
  const targetName = target.staff ? `${target.staff.firstName} ${target.staff.lastName}` : target.email;

  const support = await prisma.supportSession.create({
    data: {
      schoolId,
      superAdminId: session.userId,
      superAdminName: session.name || session.email,
      targetUserId: target.id,
      targetUserLabel: `${targetName} (${target.email})`,
      mode,
      reason,
      expiresAt: new Date(Date.now() + SUPPORT_SESSION_MINUTES * 60_000),
    },
  });

  if (approvalId) await prisma.supportAccessRequest.update({ where: { id: approvalId }, data: { status: "USED" } });

  await createSession({
    userId: target.id,
    email: target.email,
    name: targetName,
    role: target.role,
    schoolId: target.schoolId,
    staffId: target.staff?.id ?? null,
    fingerprint: credentialFingerprint(target),
    impersonatorId: session.userId,
    impersonatorFingerprint: session.fingerprint,
    supportSessionId: support.id,
  });

  redirect("/dashboard");
}

export async function stopImpersonation(): Promise<void> {
  // If the flag was switched off mid-session the guard has already rejected
  // the demo session, so this simply falls through to a fresh sign-in.
  const session = await getCurrentUser();
  if (!session?.impersonatorId) redirect("/dashboard");

  // Close the support session. The unguarded client, because a read-only
  // session may not write through the normal one.
  if (session.supportSessionId) {
    await unguardedPrisma.supportSession.updateMany({
      where: { id: session.supportSessionId, endedAt: null },
      data: { endedAt: new Date() },
    });
  }

  const original = await prisma.user.findUnique({
    where: { id: session.impersonatorId },
    include: { staff: true },
  });
  if (!original || !original.isActive || original.role !== "SUPER_ADMIN") redirect("/login");

  await createSession({
    userId: original.id,
    email: original.email,
    name: original.staff ? `${original.staff.firstName} ${original.staff.lastName}` : (original.name ?? original.email),
    role: original.role,
    schoolId: original.schoolId,
    staffId: original.staff?.id ?? null,
    fingerprint: credentialFingerprint(original),
  });

  redirect(session.supportSessionId && session.schoolId ? `/platform/schools/${session.schoolId}` : "/platform/schools");
}
