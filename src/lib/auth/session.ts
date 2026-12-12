import "server-only";

import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import type { PlatformRole, SchoolPlan, UserRole } from "@prisma/client";

const SESSION_COOKIE = "school_session";
const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET is missing or too short. Set a long random value in .env before starting the app."
    );
  }
  return secret;
}

function getSecretKey() {
  return new TextEncoder().encode(getSecret());
}

export type SessionPayload = {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  schoolId: string | null;
  staffId: string | null;
  /**
   * The school's plan in force today (a lapsed plan reads as Basic) and the
   * module keys it can use (plan + per-school overrides). Never put in the
   * token: the guard reads them from the database on every request, so a
   * change applies straight away. Null for platform users.
   */
  plan?: SchoolPlan | null;
  modules?: string[] | null;
  /** Early-access feature keys switched on for the user's school (src/lib/early-access.ts). Read from the database. */
  earlyAccess?: string[] | null;
  /** Set by the guard during a read-only support session: every database write is refused. */
  readOnly?: boolean;
  /** Set by the guard while the user's school (or the whole platform) is in maintenance: writes are refused. */
  maintenance?: { until: string; message: string | null; scope: "platform" | "school" } | null;
  /** Set while an Owner previews the platform as a Support or Billing admin; `platformRole` is then that role. */
  platformPreview?: PlatformRole | null;
  /** Super Admins: their platform role (null = Owner), read from the database. */
  platformRole?: PlatformRole | null;
  /** Signed in with a temporary password (new login, admin reset): must choose their own before using the app. */
  mustChangePassword?: boolean;
  /**
   * Fingerprint of the user's credentials, role and school at sign-in (see
   * `credentialFingerprint`). The guard compares it to the database on every
   * request, so a password change/reset, a role/school change or a "sign out
   * everywhere" (sessionEpoch bump) revokes every token issued before it.
   */
  fingerprint: string;
  /**
   * Set when a Super Admin is viewing the app as a demo account ("View As",
   * behind the `viewAs` feature flag). Holds the Super Admin's own userId so
   * the session can be restored without a fresh login.
   */
  impersonatorId?: string | null;
  /** The Super Admin's own `credentialFingerprint`, so changing their password also ends their View As sessions. */
  impersonatorFingerprint?: string | null;
  /**
   * Set when the impersonation is a Super Admin support login into a real
   * school (not a demo View As). Points at the SupportSession row, which the
   * guard checks on every request (still open, not expired).
   */
  supportSessionId?: string | null;
};

/**
 * Keyed hash over everything a session's authority is derived from. Keyed
 * with AUTH_SECRET so the value in the (readable) JWT reveals nothing about
 * the password hash.
 */
export function credentialFingerprint(user: { passwordHash: string; role: UserRole; schoolId: string | null; sessionEpoch: number }): string {
  // The epoch is left out while it is 0, so tokens issued before it existed stay valid.
  const epoch = user.sessionEpoch > 0 ? `|${user.sessionEpoch}` : "";
  return createHmac("sha256", getSecret())
    .update(`${user.passwordHash}|${user.role}|${user.schoolId ?? ""}${epoch}`)
    .digest("base64url")
    .slice(0, 22);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  const claims = { ...payload };
  delete claims.plan;
  delete claims.modules;
  delete claims.earlyAccess;
  delete claims.readOnly;
  delete claims.maintenance;
  delete claims.platformRole;
  delete claims.platformPreview;
  delete claims.mustChangePassword;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ["HS256"] });
    if (
      typeof payload.userId === "string" &&
      typeof payload.email === "string" &&
      typeof payload.role === "string" &&
      typeof payload.fingerprint === "string"
    ) {
      return {
        userId: payload.userId,
        email: payload.email,
        name: (payload.name as string) ?? "",
        role: payload.role as UserRole,
        schoolId: (payload.schoolId as string | null) ?? null,
        staffId: (payload.staffId as string | null) ?? null,
        fingerprint: payload.fingerprint,
        impersonatorId: (payload.impersonatorId as string | null) ?? null,
        impersonatorFingerprint: (payload.impersonatorFingerprint as string | null) ?? null,
        supportSessionId: (payload.supportSessionId as string | null) ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Sets the session cookie. Only callable from a Server Action or Route Handler. */
export async function createSession(payload: SessionPayload) {
  const token = await signSessionToken(payload);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
}

/** Clears the session cookie. Only callable from a Server Action or Route Handler. */
export async function destroySession() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

/**
 * Reads the session cookie and verifies its signature only. This does NOT
 * check the database — use `getCurrentUser()` / the guards in `./guard` for
 * any authorization decision.
 */
/** Verified token → its school, so the database layer doesn't re-verify the JWT on every query. */
const schoolByToken = new Map<string, string | null>();

/**
 * The school the signed-in user's token is for, or null (no session, or a
 * Super Admin). Read on every database query to scope it (see `src/lib/db.ts`).
 * The token is signed and its fingerprint covers the school, so the guard
 * rejects it if the user's school has changed since sign-in.
 */
export async function sessionSchoolId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const known = schoolByToken.get(token);
  if (known !== undefined) return known;
  const schoolId = (await verifySessionToken(token))?.schoolId ?? null;
  if (schoolByToken.size >= 1000) schoolByToken.delete(schoolByToken.keys().next().value!);
  schoolByToken.set(token, schoolId);
  return schoolId;
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export { SESSION_COOKIE };
