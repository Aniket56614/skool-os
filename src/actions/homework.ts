"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { guardianUserIdsForStudents, notifyGuardiansOfStudents, notifyUsers } from "@/lib/notifications";
import { revalidatePath } from "next/cache";
import {
  homeworkLoadSchema,
  homeworkSchema,
  reviewSubmissionSchema,
  setStudentSubmissionSchema,
  submitHomeworkSchema,
  type HomeworkInput,
  type HomeworkLoadInput,
  type ReviewSubmissionInput,
  type SetStudentSubmissionInput,
  type SubmitHomeworkInput,
} from "@/lib/validations/homework";
import type { PendingAttachment } from "@/lib/validations/attachment";
import { personLabel, recordAudit, type AuditActor } from "@/lib/audit";
import { shortDueDate } from "@/lib/homework";
import { canTeach } from "@/lib/teaching-assignments";
import { teachingAssignments } from "@/lib/teaching-assignments.server";
import type { ActionResult } from "./auth";


/**
 * Loads homework the signed-in staff member may manage: teachers only their
 * own, leadership roles with `homework.manage` any in the school.
 */
async function findManageableHomework(session: AuditActor, id: string) {
  const homework = await prisma.homework.findFirst({ where: { id, schoolId: session.schoolId! } });
  if (!homework) return { error: "Homework not found." } as const;
  if (session.role === "TEACHER" && homework.createdById !== session.userId) {
    return { error: "You can only change homework you assigned." } as const;
  }
  return { homework } as const;
}

export async function createHomework(input: HomeworkInput): Promise<ActionResult & { homeworkId?: string }> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = homeworkSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { subjectId, title, instructions, dueDate } = parsed.data;
  const sectionIds = [...new Set(parsed.data.sectionIds)];

  const sections = await prisma.section.findMany({ where: { id: { in: sectionIds }, schoolId }, include: { class: true } });
  if (sections.length !== sectionIds.length) return { error: "Section not found." };

  const subject = await prisma.subject.findFirst({ where: { id: subjectId, schoolId } });
  if (!subject) return { error: "Subject not found." };

  if (session.role === "TEACHER") {
    if (!session.staffId) return { error: "No staff profile linked to your account." };
    const teaching = await teachingAssignments(schoolId, session.staffId);
    const notTaught = sections.find((section) => !canTeach(teaching, section.id, subjectId));
    if (notTaught) return { error: `You don't teach ${subject.name} in ${notTaught.class.name}-${notTaught.name}.` };
  }

  const created: string[] = [];
  for (const section of sections) {
    const homework = await prisma.homework.create({
      data: { schoolId, sectionId: section.id, subjectId, title, instructions, dueDate, createdById: session.userId },
    });
    created.push(homework.id);
    await recordAudit(session, {
      action: "CREATE",
      entityType: "Homework",
      entityId: homework.id,
      entityLabel: `${title} (${subject.name}, ${section.class.name}-${section.name})`,
      after: homework,
    });

    const sectionStudents = await prisma.student.findMany({ where: { sectionId: section.id, status: "ACTIVE" }, select: { id: true } });
    await notifyGuardiansOfStudents({
      schoolId,
      category: "HOMEWORK",
      title: "New homework assigned",
      body: `${subject.name} homework "${title}" has been assigned, due ${shortDueDate(dueDate)}.`,
      studentIds: sectionStudents.map((s) => s.id),
      relatedEntityType: "Homework",
      relatedEntityId: homework.id,
      createdById: session.userId,
    });
  }

  revalidatePath("/homework");
  return created.length === 1
    ? { success: "Homework assigned.", homeworkId: created[0] }
    : { success: `Homework assigned to ${created.length} sections.` };
}

export async function updateHomework(id: string, input: HomeworkInput): Promise<ActionResult> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = homeworkSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { sectionIds, subjectId, title, instructions, dueDate } = parsed.data;
  if (sectionIds.length !== 1) return { error: "Homework belongs to a single section." };
  const sectionId = sectionIds[0];

  const found = await findManageableHomework(session, id);
  if ("error" in found) return { error: found.error };
  const { homework } = found;

  const section = await prisma.section.findFirst({ where: { id: sectionId, schoolId: session.schoolId } });
  if (!section) return { error: "Section not found." };

  if (sectionId !== homework.sectionId && (await prisma.homeworkSubmission.count({ where: { homeworkId: id } })) > 0) {
    return { error: "Students have already handed this in, so the section can't change. Assign new homework instead." };
  }

  if (session.role === "TEACHER") {
    if (!session.staffId) return { error: "No staff profile linked to your account." };
    const teaching = await teachingAssignments(session.schoolId, session.staffId);
    if (!canTeach(teaching, sectionId, subjectId)) return { error: "You can only set homework for a subject you teach in that section." };
  }

  const dueDateChanged = homework.dueDate.getTime() !== dueDate.getTime();
  const updated = await prisma.homework.update({
    where: { id },
    // A moved due date earns a fresh reminder.
    data: { sectionId, subjectId, title, instructions, dueDate, ...(dueDateChanged ? { reminderSentAt: null } : {}) },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Homework",
    entityId: id,
    entityLabel: updated.title,
    before: homework,
    after: updated,
  });

  revalidatePath("/homework");
  revalidatePath(`/homework/${id}`);
  return { success: "Homework updated." };
}

export async function deleteHomework(id: string): Promise<ActionResult> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return { error: "No school context." };

  const found = await findManageableHomework(session, id);
  if ("error" in found) return { error: found.error };
  const { homework } = found;

  await prisma.homework.delete({ where: { id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "Homework",
    entityId: id,
    entityLabel: homework.title,
    before: homework,
  });

  revalidatePath("/homework");
  return { success: "Homework deleted." };
}

async function saveSubmission(
  session: AuditActor,
  homework: { id: string; title: string },
  student: { id: string; firstName: string; lastName: string },
  notes?: string,
  attachments: PendingAttachment[] = []
) {
  const where = { homeworkId_studentId: { homeworkId: homework.id, studentId: student.id } };
  const before = await prisma.homeworkSubmission.findUnique({ where });
  const files = attachments.map((file) => ({ ...file, schoolId: session.schoolId!, uploadedById: session.userId }));
  const submission = await prisma.homeworkSubmission.upsert({
    where,
    create: { homeworkId: homework.id, studentId: student.id, submittedAt: new Date(), notes, attachments: { create: files } },
    update: { submittedAt: new Date(), ...(notes !== undefined ? { notes } : {}), attachments: { create: files } },
  });
  await recordAudit(session, {
    action: before ? "UPDATE" : "CREATE",
    entityType: "HomeworkSubmission",
    entityId: submission.id,
    entityLabel: `${personLabel(student)} — ${homework.title}`,
    before,
    after: submission,
    description: files.length > 0 ? `With ${files.length} attachment(s)` : undefined,
  });
}

export async function submitHomework(input: SubmitHomeworkInput): Promise<ActionResult> {
  const session = await assertPermission("homework.submit");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = submitHomeworkSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { homeworkId, notes, attachments } = parsed.data;

  const homework = await prisma.homework.findFirst({ where: { id: homeworkId, schoolId: session.schoolId } });
  if (!homework) return { error: "Homework not found." };

  const student = await prisma.student.findFirst({ where: { userId: session.userId, schoolId: session.schoolId } });
  if (!student) return { error: "No student profile linked to your account." };
  if (student.sectionId !== homework.sectionId) return { error: "This homework is not assigned to your section." };

  await saveSubmission(session, homework, student, notes || undefined, attachments);

  revalidatePath(`/homework/${homeworkId}`);
  revalidatePath("/homework");
  return { success: "Handed in." };
}

/**
 * Staff mark (or unmark) a student's homework as handed in — e.g. work turned
 * in on paper. Teachers may only do this for homework they assigned; school
 * leadership roles with `homework.manage` can do it for any homework.
 */
export async function setStudentSubmission(input: SetStudentSubmissionInput): Promise<ActionResult> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = setStudentSubmissionSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };
  const { homeworkId, studentId, submitted } = parsed.data;

  const homework = await prisma.homework.findFirst({ where: { id: homeworkId, schoolId: session.schoolId } });
  if (!homework) return { error: "Homework not found." };
  if (session.role === "TEACHER" && homework.createdById !== session.userId) {
    return { error: "You can only mark submissions for homework you assigned." };
  }

  const student = await prisma.student.findFirst({ where: { id: studentId, schoolId: session.schoolId } });
  if (!student) return { error: "Student not found." };
  if (student.sectionId !== homework.sectionId) return { error: "This homework is not assigned to that student's section." };

  if (submitted) {
    await saveSubmission(session, homework, student);
  } else {
    const where = { homeworkId_studentId: { homeworkId, studentId } };
    const before = await prisma.homeworkSubmission.findUnique({ where, include: { _count: { select: { attachments: true } } } });
    if (!before) return { success: "Already pending." };
    const label = `${personLabel(student)} — ${homework.title}`;
    if (before.notes || before._count?.attachments) {
      // Keep the student's own note and files; only the hand-in (and any review of it) is undone.
      const { _count, ...beforeRow } = before;
      void _count;
      const after = await prisma.homeworkSubmission.update({
        where,
        data: { submittedAt: null, grade: null, feedback: null, reviewedAt: null, reviewedById: null },
      });
      await recordAudit(session, { action: "UPDATE", entityType: "HomeworkSubmission", entityId: before.id, entityLabel: label, before: beforeRow, after });
    } else {
      await prisma.homeworkSubmission.delete({ where });
      await recordAudit(session, { action: "DELETE", entityType: "HomeworkSubmission", entityId: before.id, entityLabel: label, before });
    }
  }

  revalidatePath(`/homework/${homeworkId}`);
  revalidatePath("/homework");
  return { success: submitted ? `Marked ${personLabel(student)} as handed in.` : `Marked ${personLabel(student)} as pending.` };
}

/** Marks every still-pending active student in the section as handed in (a pile of notebooks on the desk). */
export async function markAllSubmitted(homeworkId: string): Promise<ActionResult> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return { error: "No school context." };

  const found = await findManageableHomework(session, homeworkId);
  if ("error" in found) return { error: found.error };
  const { homework } = found;

  const students = await prisma.student.findMany({
    where: { sectionId: homework.sectionId, status: "ACTIVE", homeworkSubmissions: { none: { homeworkId, submittedAt: { not: null } } } },
    select: { id: true },
  });
  if (students.length === 0) return { success: "Everyone has already handed in." };

  const now = new Date();
  const studentIds = students.map((s) => s.id);
  await prisma.$transaction([
    prisma.homeworkSubmission.updateMany({ where: { homeworkId, studentId: { in: studentIds } }, data: { submittedAt: now } }),
    prisma.homeworkSubmission.createMany({
      data: studentIds.map((studentId) => ({ homeworkId, studentId, submittedAt: now })),
      skipDuplicates: true,
    }),
  ]);
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Homework",
    entityId: homework.id,
    entityLabel: homework.title,
    description: `Marked ${students.length} pending student(s) as handed in`,
    after: { studentIds },
  });

  revalidatePath(`/homework/${homeworkId}`);
  revalidatePath("/homework");
  return { success: `Marked ${students.length} student${students.length === 1 ? "" : "s"} as handed in.` };
}

/** Saves a mark and/or comment on a handed-in submission and lets the student and their guardians know. */
export async function reviewSubmission(input: ReviewSubmissionInput): Promise<ActionResult> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = reviewSubmissionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { homeworkId, studentId } = parsed.data;
  const grade = parsed.data.grade || null;
  const feedback = parsed.data.feedback || null;
  if (!grade && !feedback) return { error: "Add a mark or a comment." };

  const found = await findManageableHomework(session, homeworkId);
  if ("error" in found) return { error: found.error };
  const { homework } = found;

  const where = { homeworkId_studentId: { homeworkId, studentId } };
  const before = await prisma.homeworkSubmission.findUnique({ where, include: { student: true } });
  if (!before?.submittedAt) return { error: "This student hasn't handed in yet." };

  const { student, ...beforeRow } = before;
  const after = await prisma.homeworkSubmission.update({
    where,
    data: { grade, feedback, reviewedAt: new Date(), reviewedById: session.userId },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "HomeworkSubmission",
    entityId: before.id,
    entityLabel: `${personLabel(student)} — ${homework.title}`,
    before: beforeRow,
    after,
    description: "Reviewed",
  });

  // Only the first review notifies; later edits to the mark stay quiet.
  if (!before.reviewedAt) {
    const guardianIds = await guardianUserIdsForStudents([studentId]);
    await notifyUsers({
      schoolId: session.schoolId,
      category: "HOMEWORK",
      title: "Homework reviewed",
      body: `${student.firstName}'s "${homework.title}" has feedback${grade ? ` (${grade})` : ""}.`,
      userIds: [...(student.userId ? [student.userId] : []), ...guardianIds],
      relatedEntityType: "Homework",
      relatedEntityId: homework.id,
      createdById: session.userId,
    });
  }

  revalidatePath(`/homework/${homeworkId}`);
  revalidatePath("/homework");
  return { success: `Feedback saved for ${personLabel(student)}.` };
}

/** Homework already due on a date in the chosen sections — the form warns before piling more on. */
export async function homeworkLoad(input: HomeworkLoadInput): Promise<{ sectionLabel: string; titles: string[] }[]> {
  const session = await assertPermission("homework.manage");
  if (!session.schoolId) return [];
  const parsed = homeworkLoadSchema.safeParse(input);
  if (!parsed.success) return [];
  const { sectionIds, dueDate, excludeHomeworkId } = parsed.data;

  const rows = await prisma.homework.findMany({
    where: { schoolId: session.schoolId, sectionId: { in: sectionIds }, dueDate, ...(excludeHomeworkId ? { id: { not: excludeHomeworkId } } : {}) },
    select: { title: true, subject: { select: { name: true } }, section: { select: { name: true, class: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const bySection = new Map<string, string[]>();
  for (const r of rows) {
    const label = `${r.section.class.name}-${r.section.name}`;
    bySection.set(label, [...(bySection.get(label) ?? []), `${r.subject.name}: ${r.title}`]);
  }
  return [...bySection].map(([sectionLabel, titles]) => ({ sectionLabel, titles }));
}
