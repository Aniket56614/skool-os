import "server-only";

import { prisma } from "@/lib/db";
import { generateTempPassword, hashPassword } from "@/lib/auth/password";
import { personLabel, recordAudit, type AuditActor } from "@/lib/audit";
import { accountWelcomeEmail, adminPasswordResetEmail, loginEmailChangedEmail, sendEmail } from "@/lib/email";
import { emailLink } from "@/lib/app-url";
import { ROLE_LABELS } from "@/lib/rbac";
import type { UserRole } from "@prisma/client";

/** A login that was just given a temporary password. */
export type IssuedLogin = { name: string; email: string; role: string; tempPassword: string; emailSent: boolean };

export type PortalOutcome =
  | { kind: "created"; login: IssuedLogin; children: string[] }
  /** The email already had a parent login; these guardian records now share it. */
  | { kind: "linked"; email: string; name: string; children: string[] }
  | { kind: "error"; error: string };

const isUniqueViolation = (err: unknown) => (err as { code?: string } | null)?.code === "P2002";

/**
 * Emails a login its temporary password. The password is already set, so a
 * failed send never fails the caller: it reports `false` and the admin shares
 * the password by hand.
 */
export async function emailLoginDetails(
  schoolId: string,
  user: { id: string; email: string; role: UserRole; lastLoginAt?: Date | null },
  details: { name: string; password: string; children?: string[] }
): Promise<boolean> {
  const loginUrl = emailLink("/login");
  try {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
    const email = user.lastLoginAt
      ? adminPasswordResetEmail(user.email, { name: details.name, password: details.password, loginUrl })
      : accountWelcomeEmail(user.email, {
          name: details.name,
          schoolName: school?.name ?? "Your school",
          roleLabel: ROLE_LABELS[user.role],
          password: details.password,
          loginUrl,
          children: details.children,
        });
    await sendEmail(email, { kind: user.lastLoginAt ? "portal-password-reset" : "portal-welcome", userId: user.id, schoolId, from: "school" });
    return true;
  } catch (error) {
    console.error(`[portal access] could not email login details for user ${user.id}:`, error);
    return false;
  }
}

/**
 * Gives every guardian in the school with this email one shared parent login,
 * so siblings recorded separately all appear under the same account. Duplicate
 * guardian rows for the same person are merged into one (their student links
 * move over), since a login speaks for exactly one guardian record. A guardian
 * sharing a child with that record (e.g. both parents listed with one family
 * email) is left as a separate, login-less record.
 */
export async function grantParentLogin(actor: AuditActor, schoolId: string, rawEmail: string): Promise<PortalOutcome> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return { kind: "error", error: "Add an email for this guardian first. Logins sign in with an email address." };

  const [guardians, user] = await Promise.all([
    prisma.guardian.findMany({
      where: { schoolId, email: { equals: email, mode: "insensitive" } },
      include: { students: { include: { student: { select: { firstName: true, lastName: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findUnique({ where: { email }, include: { guardian: { include: { students: { select: { studentId: true } } } } } }),
  ]);
  if (user && (user.role !== "PARENT" || user.schoolId !== schoolId)) {
    return { kind: "error", error: `${email} is already used by another login, so it can't also be a parent login.` };
  }
  // A guardian already speaking for some other login (its email was edited since) stays with it.
  const pending = guardians.filter((g) => !g.userId || g.userId === user?.id);
  const canonical = user?.guardian ?? pending[0];
  if (!canonical) return { kind: "error", error: guardians.length ? "This guardian already has a login." : "No guardian has this email." };
  const others = pending.filter((g) => g.id !== canonical.id);
  const linked = new Set((user?.guardian ?? canonical).students.map((l) => l.studentId));
  const toMerge: typeof others = [];
  for (const g of others) {
    if (g.students.some((l) => linked.has(l.studentId))) continue;
    toMerge.push(g);
    for (const l of g.students) linked.add(l.studentId);
  }
  if (user?.guardian && toMerge.length === 0) {
    return {
      kind: "error",
      error: `${email} already has a parent login${others.length ? " (another guardian of the same child signs in with it)" : ""}.`,
    };
  }

  const tempPassword = user ? null : generateTempPassword();
  const passwordHash = tempPassword ? await hashPassword(tempPassword) : null;
  const name = personLabel(canonical) ?? email;

  let account: { id: string; email: string; role: UserRole; lastLoginAt: Date | null };
  try {
    account = await prisma.$transaction(async (tx) => {
      const account =
        user ??
        (await tx.user.create({
          data: { schoolId, email, phone: canonical.phone, passwordHash: passwordHash!, role: "PARENT", mustChangePassword: true },
        }));
      if (canonical.userId !== account.id) await tx.guardian.update({ where: { id: canonical.id }, data: { userId: account.id } });

      for (const g of toMerge) {
        for (const link of g.students) {
          await tx.studentGuardian.update({ where: { id: link.id }, data: { guardianId: canonical.id } });
        }
        await tx.notificationDelivery.updateMany({ where: { guardianId: g.id }, data: { guardianId: canonical.id } });
        await tx.guardian.delete({ where: { id: g.id } });
      }

      await recordAudit(
        actor,
        user
          ? {
              action: "UPDATE",
              entityType: "Guardian",
              entityId: canonical.id,
              entityLabel: name,
              description: `${toMerge.length} more guardian record(s) linked to the existing parent login ${email}`,
            }
          : {
              action: "CREATE",
              entityType: "User",
              entityId: account.id,
              entityLabel: name,
              description: `Parent portal login created for ${email}${toMerge.length ? `; ${toMerge.length} duplicate guardian record(s) merged` : ""}`,
            },
        tx
      );
      return account;
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { kind: "error", error: `${email} was just given a login elsewhere. Refresh and try again.` };
    throw err;
  }

  const links = await prisma.studentGuardian.findMany({
    where: { guardianId: canonical.id },
    select: { student: { select: { firstName: true, lastName: true } } },
  });
  const children = links.map((l) => personLabel(l.student)!);

  if (!tempPassword) return { kind: "linked", email, name, children };
  const emailSent = await emailLoginDetails(schoolId, account, { name, password: tempPassword, children });
  return { kind: "created", children, login: { name, email, role: ROLE_LABELS.PARENT, tempPassword, emailSent } };
}

/** Creates the student's own login from the email on their record. */
export async function grantStudentLogin(actor: AuditActor, schoolId: string, studentId: string): Promise<PortalOutcome> {
  const student = await prisma.student.findFirst({ where: { id: studentId, schoolId } });
  if (!student) return { kind: "error", error: "Student not found." };
  if (student.userId) return { kind: "error", error: "This student already has a login." };
  const email = student.email?.trim().toLowerCase();
  if (!email) return { kind: "error", error: "Add the student's email first. Logins sign in with an email address." };
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    return { kind: "error", error: `${email} is already used by another login. Give the student their own email.` };
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  const name = personLabel(student)!;
  let account: { id: string; email: string; role: UserRole; lastLoginAt: Date | null };
  try {
    account = await prisma.$transaction(async (tx) => {
      const account = await tx.user.create({
        data: { schoolId, email, phone: student.phone, passwordHash, role: "STUDENT", mustChangePassword: true },
      });
      await tx.student.update({ where: { id: student.id }, data: { userId: account.id } });
      await recordAudit(
        actor,
        {
          action: "CREATE",
          entityType: "User",
          entityId: account.id,
          entityLabel: `${name} (${student.admissionNumber})`,
          description: `Student portal login created for ${email}`,
        },
        tx
      );
      return account;
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { kind: "error", error: `${email} was just given a login elsewhere. Refresh and try again.` };
    throw err;
  }

  const emailSent = await emailLoginDetails(schoolId, account, { name, password: tempPassword });
  return { kind: "created", children: [], login: { name, email, role: ROLE_LABELS.STUDENT, tempPassword, emailSent } };
}

/** Sets a fresh temporary password on an existing parent/student login and emails it. */
export async function reissuePortalLogin(actor: AuditActor, schoolId: string, userId: string): Promise<PortalOutcome> {
  const user = await prisma.user.findFirst({
    where: { id: userId, schoolId, role: { in: ["PARENT", "STUDENT"] } },
    include: {
      student: { select: { firstName: true, lastName: true } },
      guardian: { select: { firstName: true, lastName: true, students: { select: { student: { select: { firstName: true, lastName: true } } } } } },
    },
  });
  if (!user) return { kind: "error", error: "Login not found." };
  if (!user.isActive) return { kind: "error", error: "This login is deactivated. Reactivate it under Users first." };

  const tempPassword = generateTempPassword();
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true } });
  const name = personLabel(user.guardian ?? user.student) ?? user.email;
  await recordAudit(actor, { action: "UPDATE", entityType: "User", entityId: user.id, entityLabel: name, description: "Portal password reset and re-sent" });

  const children = user.guardian?.students.map((s) => personLabel(s.student)!) ?? [];
  const emailSent = await emailLoginDetails(schoolId, user, { name, password: tempPassword, children });
  return { kind: "created", children, login: { name, email: user.email, role: ROLE_LABELS[user.role], tempPassword, emailSent } };
}

// ---------------------------------------------------------------------------
// Email changes: a parent/student login follows its record to a new email
// ---------------------------------------------------------------------------

/** A login whose email is about to change; apply `data` inside the caller's transaction, then `sendMovedLogin`. */
export type LoginMove = {
  userId: string;
  name: string;
  from: string;
  to: string;
  tempPassword: string;
  data: { email: string; passwordHash: string; mustChangePassword: true };
};

/**
 * Checks a record's new email can carry its login, and prepares the change: the
 * login takes the new email and a fresh temporary password, so the old
 * password stops working (and, with it, every signed-in session).
 * Returns null when the email didn't actually change.
 */
export async function prepareLoginMove(
  login: { id: string; email: string },
  name: string,
  rawEmail: string | null | undefined
): Promise<LoginMove | { error: string } | null> {
  const to = rawEmail?.trim().toLowerCase() ?? "";
  if (to === login.email.toLowerCase()) return null;
  if (!to) return { error: `${name} signs in with ${login.email}, so their email can't be left blank.` };
  const taken = await prisma.user.findUnique({ where: { email: to }, select: { id: true } });
  if (taken && taken.id !== login.id) return { error: `${to} is already used by another login.` };
  const tempPassword = generateTempPassword();
  return {
    userId: login.id,
    name,
    from: login.email,
    to,
    tempPassword,
    data: { email: to, passwordHash: await hashPassword(tempPassword), mustChangePassword: true },
  };
}

/** Emails the new address its temporary password; false when the send failed. */
export async function sendMovedLogin(schoolId: string, move: LoginMove): Promise<boolean> {
  try {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
    await sendEmail(
      loginEmailChangedEmail(move.to, { name: move.name, schoolName: school?.name ?? "Your school", password: move.tempPassword, loginUrl: emailLink("/login") }),
      { kind: "portal-email-changed", userId: move.userId, schoolId, from: "school" }
    );
    return true;
  } catch (error) {
    console.error(`[portal access] could not email moved login ${move.userId}:`, error);
    return false;
  }
}

/** A sentence for the admin about logins that moved to a new email. */
export function describeMovedLogins(moves: LoginMove[], sent: boolean[]): string {
  return moves
    .map((m, i) =>
      sent[i]
        ? ` ${m.name} now signs in with ${m.to}; a new password was emailed there.`
        : ` ${m.name} now signs in with ${m.to}, but the email failed. Use "Resend login" on the profile.`
    )
    .join("");
}
