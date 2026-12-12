import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { credentialFingerprint, getSession, type SessionPayload } from "./session";
import { blockedByPlan, roleCan, type Permission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { isFeatureEnabled } from "@/lib/features";
import { effectiveModules, effectivePlan } from "@/lib/plans";
import { registerWriteGuard } from "@/lib/db";
import { maintenanceFor } from "@/lib/platform-settings";
import { cookies } from "next/headers";
import type { PlatformRole } from "@prisma/client";

/** An Owner previewing the platform as a Support or Billing admin (see actions/platform-preview.ts). */
export const PLATFORM_PREVIEW_COOKIE = "platform-preview";

/** Only ever narrows an Owner's access: anything else in the cookie is ignored. */
async function previewRole(actual: PlatformRole | null): Promise<PlatformRole | null> {
  if ((actual ?? "OWNER") !== "OWNER") return null;
  const value = (await cookies()).get(PLATFORM_PREVIEW_COOKIE)?.value;
  return value === "SUPPORT" || value === "BILLING" ? value : null;
}

/** Why a signed-in cookie was rejected; shown on the login page. */
export type SignOutReason = "inactive" | "expired" | "supportEnded";

type SessionCheck = { session: SessionPayload } | { session: null; reason: SignOutReason | null };

/**
 * The authoritative session check, memoized per request.
 *
 * The proxy only verifies the JWT signature (so it stays cheap). This goes to
 * the database and rejects the token if the user or their school has been
 * deactivated, or if the credential fingerprint no longer matches — i.e. the
 * password was changed/reset or the role/school was changed since sign-in.
 * Role and school are then read from the database, never trusted from the
 * token alone.
 */
const checkSession = cache(async (): Promise<SessionCheck> => {
  const token = await getSession();
  if (!token) return { session: null, reason: null };

  const user = await prisma.user.findUnique({
    where: { id: token.userId },
    select: {
      email: true,
      role: true,
      schoolId: true,
      isActive: true,
      passwordHash: true,
      sessionEpoch: true,
      school: {
        select: { isActive: true, plan: true, planExpiresAt: true, extraModules: true, disabledModules: true, readOnlyUntil: true, readOnlyMessage: true, earlyAccess: true },
      },
      staff: { select: { id: true } },
      platformRole: true,
      mustChangePassword: true,
    },
  });

  if (!user || !user.isActive || (user.school && !user.school.isActive)) {
    return { session: null, reason: "inactive" };
  }
  if (token.fingerprint !== credentialFingerprint(user)) {
    return { session: null, reason: "expired" };
  }

  // A support login is only valid while the feature is on and its
  // SupportSession is still open, unexpired and owned by that Super Admin.
  let readOnly = false;
  if (token.supportSessionId) {
    const support = isFeatureEnabled("supportLogin")
      ? await prisma.supportSession.findUnique({
          where: { id: token.supportSessionId },
          select: { superAdminId: true, schoolId: true, targetUserId: true, mode: true, expiresAt: true, endedAt: true },
        })
      : null;
    if (!support || support.superAdminId !== token.impersonatorId || support.targetUserId !== token.userId || support.schoolId !== user.schoolId) {
      return { session: null, reason: "expired" };
    }
    // Ran out or was ended elsewhere: hand the Super Admin back their own session.
    if (support.endedAt || support.expiresAt.getTime() <= Date.now()) {
      return { session: null, reason: "supportEnded" };
    }
    readOnly = support.mode === "READ_ONLY";
  }

  // A "View As" or support session is only valid while its feature is
  // switched on in this environment and the Super Admin behind it is still
  // active, with the same credentials they had when they started it.
  if (token.impersonatorId) {
    const impersonator = isFeatureEnabled(token.supportSessionId ? "supportLogin" : "viewAs")
      ? await prisma.user.findUnique({
          where: { id: token.impersonatorId },
          select: { role: true, isActive: true, passwordHash: true, schoolId: true, sessionEpoch: true },
        })
      : null;
    if (
      !impersonator ||
      !impersonator.isActive ||
      impersonator.role !== "SUPER_ADMIN" ||
      token.impersonatorFingerprint !== credentialFingerprint(impersonator)
    ) {
      return { session: null, reason: "expired" };
    }
  }

  // Maintenance makes a school read-only for its users (and for support logins
  // into it). Super Admins on the platform pages are never blocked.
  const maintenance = user.schoolId ? await maintenanceFor(user.school) : null;

  const preview = user.role === "SUPER_ADMIN" && !token.impersonatorId ? await previewRole(user.platformRole) : null;

  return {
    session: {
      ...token,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
      staffId: user.staff?.id ?? null,
      plan: user.school ? effectivePlan(user.school) : null,
      modules: user.school ? effectiveModules(user.school) : null,
      earlyAccess: user.school?.earlyAccess ?? null,
      readOnly,
      maintenance: maintenance ? { until: maintenance.until.toISOString(), message: maintenance.message, scope: maintenance.scope } : null,
      platformRole: user.role === "SUPER_ADMIN" ? (preview ?? user.platformRole) : null,
      platformPreview: preview,
      // A Super Admin viewing as someone else must never be asked to change that person's password.
      mustChangePassword: user.mustChangePassword && !token.impersonatorId,
    },
  };
});

// Read-only support sessions and maintenance: refuse every database write
// made while one applies to the current request's session. Outside a request
// (cron, scripts) or before sign-in there is no session, so nothing is blocked.
registerWriteGuard(async () => {
  try {
    if (!(await getSession())) return null;
    // Memoized per request: the page or action already ran this check.
    const session = (await checkSession()).session;
    if (session?.readOnly) return "This is a read-only support session. Changes are not allowed.";
    if (session?.maintenance) return maintenanceMessage(session.maintenance);
    return null;
  } catch {
    return null;
  }
});

function maintenanceMessage(m: NonNullable<SessionPayload["maintenance"]>): string {
  return m.message?.trim()
    ? `Changes are paused for maintenance: ${m.message.trim()}`
    : "Changes are paused while the platform is under maintenance. Please try again later.";
}

/** The signed-in user, or null. Safe to call from anywhere on the server. */
export async function getCurrentUser(): Promise<SessionPayload | null> {
  return (await checkSession()).session;
}

/**
 * Server Components can't clear cookies, so a rejected token is bounced
 * through the /auth/signout route handler, which clears it and lands on
 * /login with an explanation.
 */
function redirectToSignIn(reason: SignOutReason | null): never {
  if (reason === "supportEnded") redirect("/auth/support-return");
  redirect(reason ? `/auth/signout?reason=${reason}` : "/login");
}

/** Where a page sends someone who lacks `permission`: the plan page or the dashboard. */
function deniedPath(session: SessionPayload, permission: Permission): string {
  if (blockedByPlan(session, permission)) return `/plan?locked=${encodeURIComponent(permission)}`;
  return "/dashboard?error=forbidden";
}

/** Use in Server Components / layouts to require a signed-in user. */
export async function requireUser(): Promise<SessionPayload> {
  const check = await checkSession();
  if (!check.session) redirectToSignIn(check.reason);
  return check.session;
}

/** Use in Server Components to require a specific permission. */
export async function requirePermission(permission: Permission): Promise<SessionPayload> {
  const session = await requireUser();
  if (!roleCan(session, permission)) redirect(deniedPath(session, permission));
  return session;
}

export const TEMPORARY_PASSWORD_ERROR = "Choose your own password before you continue.";

/**
 * For Server Actions, where redirecting isn't appropriate — throw instead so
 * the caller can surface a friendly error message.
 *
 * Someone signed in with a temporary password can do nothing until they
 * choose their own (the app layout only redirects pages; actions are callable
 * directly). Only the password change itself passes `allowTemporaryPassword`.
 */
export async function assertAuthenticated(options: { allowTemporaryPassword?: boolean } = {}): Promise<SessionPayload> {
  const check = await checkSession();
  if (!check.session) {
    throw new Error(
      check.reason === "inactive"
        ? "Your account is no longer active."
        : check.reason === "supportEnded"
          ? "The support session has ended. Reload the page to return to Super Admin."
          : "Your session has expired. Please sign in again."
    );
  }
  if (check.session.mustChangePassword && !options.allowTemporaryPassword) throw new Error(TEMPORARY_PASSWORD_ERROR);
  return check.session;
}

export async function assertPermission(permission: Permission): Promise<SessionPayload> {
  const session = await assertAuthenticated();
  if (!roleCan(session, permission)) {
    throw new Error(
      blockedByPlan(session, permission)
        ? "This feature isn't included in your school's plan. Ask the platform administrator to upgrade."
        : "You do not have permission to do that."
    );
  }
  return session;
}

/**
 * For Route Handlers: returns the session, or a JSON 401/403 response to
 * return as-is.
 *
 *   const auth = await authorizeRoute("students.view", { requireSchool: true });
 *   if (!auth.ok) return auth.response;
 */
type RouteAuth<S> = { ok: true; session: S } | { ok: false; response: NextResponse };

export async function authorizeRoute(
  permission: Permission | undefined,
  options: { requireSchool: true }
): Promise<RouteAuth<SessionPayload & { schoolId: string }>>;
export async function authorizeRoute(permission?: Permission): Promise<RouteAuth<SessionPayload>>;
export async function authorizeRoute(
  permission?: Permission,
  options: { requireSchool?: boolean } = {}
): Promise<RouteAuth<SessionPayload>> {
  const session = await getCurrentUser();
  if (!session) {
    return { ok: false, response: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  }
  if (session.mustChangePassword) {
    return { ok: false, response: NextResponse.json({ error: TEMPORARY_PASSWORD_ERROR }, { status: 403 }) };
  }
  if ((permission && !roleCan(session, permission)) || (options.requireSchool && !session.schoolId)) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, session };
}
