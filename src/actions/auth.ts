"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { hashPassword, isPasswordStrongEnough, verifyPassword } from "@/lib/auth/password";
import { createSession, credentialFingerprint, destroySession } from "@/lib/auth/session";
import { allowResetRequest, beginLoginAttempt, clearLoginLockout, loginSucceeded } from "@/lib/auth/login-throttle";
import { generateResetToken, hashResetToken, RESET_TOKEN_TTL_MINUTES } from "@/lib/auth/tokens";
import { assertAuthenticated } from "@/lib/auth/guard";
import { passwordResetEmail, sendEmail } from "@/lib/email";
import { deviceReachableAppUrl } from "@/lib/app-url";
import { personName, withProfileNames } from "@/lib/user-display";
import { recordLoginEvent } from "@/lib/login-events";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  PASSWORD_HINT,
  resetPasswordSchema,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type LoginInput,
  type ResetPasswordInput,
} from "@/lib/validations/auth";

export type ActionResult = { error?: string; success?: string };

function findSignInUser(where: { email: string }) {
  return prisma.user.findUnique({
    where,
    include: { staff: true, guardian: true, student: true, school: { select: { isActive: true } } },
  });
}

/** Issues the session cookie for a user who has passed every check, and records the sign-in. */
async function startUserSession(user: NonNullable<Awaited<ReturnType<typeof findSignInUser>>>) {
  const name = user.staff
    ? `${user.staff.firstName} ${user.staff.lastName}`
    : user.guardian
      ? `${user.guardian.firstName} ${user.guardian.lastName}`
      : user.student
        ? `${user.student.firstName} ${user.student.lastName}`
        : (user.name ?? user.email);

  await createSession({
    userId: user.id,
    email: user.email,
    name,
    role: user.role,
    schoolId: user.schoolId,
    staffId: user.staff?.id ?? null,
    fingerprint: credentialFingerprint(user),
  });

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await recordLoginEvent({ email: user.email, success: true, userId: user.id, schoolId: user.schoolId });
}

/** Hash compared against when the email is unknown, so response time doesn't reveal which emails exist. */
let dummyPasswordHash: Promise<string> | null = null;

/** Only same-origin, absolute paths — never `//evil.com` or `/\evil.com`. */
function safeNextPath(next: string | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
  if (next === "/login" || next.startsWith("/auth/")) return "/dashboard";
  return next;
}

async function authenticate({ email, password }: LoginInput): Promise<ActionResult> {
  const attempt = await beginLoginAttempt(email);
  if (!attempt.ok) {
    await recordLoginEvent({ email, success: false, reason: "locked" });
    return { error: `Too many failed sign-in attempts. Try again in ${attempt.retryAfterMinutes} minute(s).` };
  }

  const user = await findSignInUser({ email });

  const genericError = "Invalid email or password.";

  if (!user) {
    dummyPasswordHash ??= hashPassword("not-a-real-password");
    await verifyPassword(password, await dummyPasswordHash);
    await recordLoginEvent({ email, success: false, reason: "unknown" });
    return { error: genericError };
  }

  const who = { email, userId: user.id, schoolId: user.schoolId };
  const passwordOk = await verifyPassword(password, user.passwordHash);
  if (!passwordOk) {
    await recordLoginEvent({ ...who, success: false, reason: "password" });
    return { error: genericError };
  }
  await loginSucceeded(email, attempt.ip);

  // Checked only after the password, so these messages can't be used to probe accounts.
  if (!user.isActive) {
    await recordLoginEvent({ ...who, success: false, reason: "inactive" });
    return { error: "This account has been deactivated. Contact your school admin." };
  }
  if (user.school && !user.school.isActive) {
    await recordLoginEvent({ ...who, success: false, reason: "schoolInactive" });
    return { error: "Your school's account is currently inactive. Contact your school admin." };
  }

  await startUserSession(user);
  return {};
}

export async function login(input: LoginInput, next?: string): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter a valid email and password." };

  if (!process.env.DATABASE_URL || !process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 16) {
    console.error("[sign-in] DATABASE_URL or a valid AUTH_SECRET is not configured.");
    return { error: "Sign-in is not configured on this server. Contact your administrator." };
  }

  try {
    const result = await authenticate(parsed.data);
    if (result.error) return result;
  } catch (error) {
    // Keep credentials, database URLs and internal error details out of the response.
    console.error("[sign-in] authentication failed:", error instanceof Error ? error.name : "UnknownError");
    return { error: "Sign-in is temporarily unavailable. Please try again later." };
  }

  // Next.js redirects throw a control-flow exception; never catch it as a login failure.
  redirect(safeNextPath(next));
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}

export async function requestPasswordReset(input: ForgotPasswordInput): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter a valid email address." };

  const { email } = parsed.data;
  // Resolved before any lookup so a misconfiguration fails the same way for every email.
  const baseUrl = deviceReachableAppUrl();

  const throttle = await allowResetRequest(email);
  if (!throttle.ipAllowed) return { error: "Too many reset requests. Please try again later." };

  // One answer whether or not the account exists or is active, as on sign-in,
  // so this form can't be used to find out who has an account.
  const successMessage = "If an account exists for that email, a password reset link is on its way.";
  const user = await prisma.user.findUnique({ where: { email }, ...withProfileNames });
  if (!user || !user.isActive || !throttle.sendAllowed) return { success: successMessage };

  const { raw, hash } = generateResetToken();
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000),
    },
  });

  const resetUrl = `${baseUrl}/reset-password/${raw}`;
  const name = personName(user);
  after(async () => {
    try {
      await sendEmail(passwordResetEmail(user.email, { name, resetUrl, ttlMinutes: RESET_TOKEN_TTL_MINUTES }), { kind: "password-reset", userId: user.id, schoolId: user.schoolId, from: "school" });
    } catch (error) {
      console.error(`[password reset] failed to email user ${user.id}:`, error);
    }
  });

  return { success: successMessage };
}

export async function resetPassword(input: ResetPasswordInput): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  if (!isPasswordStrongEnough(parsed.data.password)) {
    return { error: PASSWORD_HINT };
  }

  const tokenHash = hashResetToken(parsed.data.token);
  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
    return { error: "This reset link is invalid or has expired. Request a new one." };
  }

  const passwordHash = await hashPassword(parsed.data.password);

  const claimed = await prisma.$transaction(async (tx) => {
    // Conditional claim, so two parallel submits of the same link can't both succeed.
    const { count } = await tx.passwordResetToken.updateMany({
      where: { id: resetToken.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (count === 0) return false;
    // Any other outstanding links for the account die with this one.
    await tx.passwordResetToken.updateMany({
      where: { userId: resetToken.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.user.update({
      where: { id: resetToken.userId },
      data: { passwordHash, mustChangePassword: false },
    });
    return true;
  });
  if (!claimed) return { error: "This reset link is invalid or has expired. Request a new one." };
  // The new password hash already revokes every existing session (see credentialFingerprint).
  await clearLoginLockout(resetToken.user.email);

  return { success: "Your password has been reset. You can now log in." };
}

export async function changeOwnPassword(input: ChangePasswordInput): Promise<ActionResult> {
  const session = await assertAuthenticated({ allowTemporaryPassword: true });
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.userId } });
  // Shares the sign-in throttle: a stolen session must not become a password-guessing oracle.
  const attempt = await beginLoginAttempt(user.email);
  if (!attempt.ok) {
    return { error: `Too many incorrect attempts. Try again in ${attempt.retryAfterMinutes} minute(s).` };
  }
  const currentOk = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!currentOk) return { error: "Current password is incorrect." };
  await loginSucceeded(user.email, attempt.ip);
  if (parsed.data.newPassword === parsed.data.currentPassword) {
    return { error: "Choose a new password that's different from the current one." };
  }

  const passwordHash = await hashPassword(parsed.data.newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false },
    }),
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
  ]);

  // The new hash revokes every existing session (see credentialFingerprint);
  // re-issue this device's session so the user isn't signed out here too.
  await createSession({ ...session, fingerprint: credentialFingerprint({ ...user, passwordHash }) });

  return { success: "Password updated." };
}
