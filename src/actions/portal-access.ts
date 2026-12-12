"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { grantParentLogin, grantStudentLogin, reissuePortalLogin, type IssuedLogin, type PortalOutcome } from "@/lib/portal-access";
import type { ActionResult } from "./auth";

export type PortalAccessResult = ActionResult & { login?: IssuedLogin };

function toResult(outcome: PortalOutcome): PortalAccessResult {
  if (outcome.kind === "error") return { error: outcome.error };
  if (outcome.kind === "linked") {
    return { success: `${outcome.email} already had a parent login. It now covers ${outcome.children.join(", ")}.` };
  }
  const { login } = outcome;
  return { success: login.emailSent ? `Login details emailed to ${login.email}.` : "Login created.", login };
}

function revalidateStudents(studentId?: string) {
  revalidatePath("/students");
  if (studentId) revalidatePath(`/students/${studentId}`);
  revalidatePath("/users");
}

/** "Give portal access" for one guardian on a student's profile. */
export async function giveGuardianAccess(studentId: string, guardianId: string): Promise<PortalAccessResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };
  const link = await prisma.studentGuardian.findFirst({
    where: { studentId, guardianId, student: { schoolId: session.schoolId } },
    include: { guardian: { select: { email: true, userId: true } } },
  });
  if (!link) return { error: "Guardian not found." };
  if (link.guardian.userId) return { error: "This guardian already has a login." };
  const result = toResult(await grantParentLogin(session, session.schoolId, link.guardian.email ?? ""));
  revalidateStudents(studentId);
  return result;
}

/** "Give portal access" for the student themself. */
export async function giveStudentAccess(studentId: string): Promise<PortalAccessResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };
  const result = toResult(await grantStudentLogin(session, session.schoolId, studentId));
  revalidateStudents(studentId);
  return result;
}

/** New temporary password, emailed, for a parent or student who lost theirs. */
export async function resendPortalLogin(studentId: string, userId: string): Promise<PortalAccessResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) return { error: "No school context." };
  const result = toResult(await reissuePortalLogin(session, session.schoolId, userId));
  revalidateStudents(studentId);
  return result;
}

// ---------------------------------------------------------------------------
// Bulk: enable parent logins for a class, a section or the whole school
// ---------------------------------------------------------------------------

export type ParentLoginScope = { classId?: string; sectionId?: string };

export type ParentLoginPreview = {
  /** Distinct guardian emails still without a login; each becomes one login. */
  emails: string[];
  /** Guardians in scope with no email, who can't be given a login. */
  withoutEmail: number;
  /** Guardians in scope that already have a login. */
  alreadyEnabled: number;
};

export async function previewParentLogins(scope: ParentLoginScope): Promise<ParentLoginPreview> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const guardians = await prisma.guardian.findMany({
    where: {
      schoolId: session.schoolId,
      students: {
        some: {
          student: {
            status: "ACTIVE",
            ...(scope.classId ? { classId: scope.classId } : {}),
            ...(scope.sectionId ? { sectionId: scope.sectionId } : {}),
          },
        },
      },
    },
    select: { email: true, userId: true },
  });
  const emails = new Set<string>();
  let withoutEmail = 0;
  let alreadyEnabled = 0;
  for (const g of guardians) {
    if (g.userId) alreadyEnabled += 1;
    else if (!g.email?.trim()) withoutEmail += 1;
    else emails.add(g.email.trim().toLowerCase());
  }
  return { emails: [...emails].sort(), withoutEmail, alreadyEnabled };
}

export type ParentLoginBatchResult = {
  created: IssuedLogin[];
  /** Emails that already had a login and now also cover more children. */
  linked: number;
  skipped: { email: string; reason: string }[];
};

/** Most emails per call: each new login hashes a password and sends an email. */
const MAX_BATCH = 10;

/**
 * Creates one parent login per email (the client sends the preview's emails in
 * small batches). Every guardian record with that email shares the login, so
 * siblings listed separately end up on one account.
 */
export async function enableParentLogins(emails: string[]): Promise<ParentLoginBatchResult> {
  const session = await assertPermission("students.manage");
  if (!session.schoolId) throw new Error("No school context.");
  if (emails.length > MAX_BATCH) throw new Error(`Send at most ${MAX_BATCH} emails at a time.`);

  const result: ParentLoginBatchResult = { created: [], linked: 0, skipped: [] };
  for (const email of emails) {
    const outcome = await grantParentLogin(session, session.schoolId, email);
    if (outcome.kind === "created") result.created.push(outcome.login);
    else if (outcome.kind === "linked") result.linked += 1;
    else result.skipped.push({ email, reason: outcome.error });
  }
  revalidateStudents();
  return result;
}
