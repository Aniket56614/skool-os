"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { notifyGuardiansOfStudents, notifyUsers } from "@/lib/notifications";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { roleCan } from "@/lib/rbac";
import { pendingMarkers } from "@/lib/exam-access";
import {
  addExamSubjectsSchema,
  examRemarksSchema,
  finalResultSchemeSchema,
  gradingPolicySchema,
  schedulePapersSchema,
  examPapersSchema,
  examSchema,
  examSubjectSchema,
  updateExamStatusSchema,
  enterExamMarksSchema,
  examStatusValues,
  type AddExamSubjectsInput,
  type ExamRemarksInput,
  type FinalResultSchemeInput,
  type GradingPolicyInput,
  type SchedulePapersInput,
  type ExamInput,
  type ExamPapersInput,
  type ExamSubjectInput,
  type UpdateExamStatusInput,
  type EnterExamMarksInput,
} from "@/lib/validations/exam";
import { auditRows, recordAudit, type AuditChange } from "@/lib/audit";
import type { ActionResult } from "./auth";

function toDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}

/**
 * Creates the exam and, optionally, its first papers in one go — each class
 * with the subjects picked for it, sharing one max/passing mark.
 */
export async function createExam(input: ExamInput, papers?: ExamPapersInput): Promise<ActionResult & { examId?: string }> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = examSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const academicYear = await prisma.academicYear.findFirst({
    where: { id: data.academicYearId, schoolId },
  });
  if (!academicYear) return { error: "Academic year not found." };

  let paperRows: { classId: string; subjectId: string; label: string }[] = [];
  let marking = { maxMarks: 0, passingMarks: 0 };
  if (papers && papers.pairs.length > 0) {
    const p = examPapersSchema.safeParse(papers);
    if (!p.success) return { error: p.error.issues[0]?.message ?? "Invalid papers." };
    const classIds = [...new Set(p.data.pairs.map((x) => x.classId))];
    const subjectIds = [...new Set(p.data.pairs.map((x) => x.subjectId))];
    const [classes, subjects] = await Promise.all([
      prisma.schoolClass.findMany({ where: { id: { in: classIds }, schoolId } }),
      prisma.subject.findMany({ where: { id: { in: subjectIds }, schoolId } }),
    ]);
    if (classes.length !== classIds.length) return { error: "Class not found." };
    if (subjects.length !== subjectIds.length) return { error: "Subject not found." };
    const className = new Map(classes.map((c) => [c.id, c.name]));
    const subjectName = new Map(subjects.map((x) => [x.id, x.name]));
    const seen = new Set<string>();
    paperRows = p.data.pairs
      .filter((x) => !seen.has(`${x.classId}:${x.subjectId}`) && seen.add(`${x.classId}:${x.subjectId}`))
      .map((x) => ({ ...x, label: `${data.name} — ${subjectName.get(x.subjectId)}, ${className.get(x.classId)}` }));
    marking = { maxMarks: p.data.maxMarks, passingMarks: p.data.passingMarks };
  }

  const exam = await prisma.$transaction(async (tx) => {
    const created = await tx.exam.create({
      data: {
        schoolId,
        academicYearId: data.academicYearId,
        name: data.name,
        examType: data.examType || null,
        startDate: toDateOnly(data.startDate),
        endDate: toDateOnly(data.endDate),
        status: "DRAFT",
        createdById: session.userId,
      },
    });
    if (paperRows.length > 0) {
      await tx.examSubject.createMany({
        data: paperRows.map((r) => ({ schoolId, examId: created.id, classId: r.classId, subjectId: r.subjectId, ...marking })),
      });
    }
    await tx.auditLog.createMany({
      data: auditRows(session, [
        { action: "CREATE", entityType: "Exam", entityId: created.id, entityLabel: `${created.name} (${academicYear.name})`, after: created },
        ...paperRows.map((r) => ({ action: "CREATE" as const, entityType: "ExamSubject", entityLabel: r.label, after: { classId: r.classId, subjectId: r.subjectId, ...marking } })),
      ]),
    });
    return created;
  });

  revalidatePath("/exams");
  return {
    success: paperRows.length ? `Exam created with ${paperRows.length} paper${paperRows.length === 1 ? "" : "s"}.` : "Exam created.",
    examId: exam.id,
  };
}

export async function updateExam(examId: string, input: ExamInput): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = examSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId: session.schoolId } });
  if (!exam) return { error: "Exam not found." };

  const academicYear = await prisma.academicYear.findFirst({ where: { id: data.academicYearId, schoolId: session.schoolId } });
  if (!academicYear) return { error: "Academic year not found." };

  const updated = await prisma.exam.update({
    where: { id: exam.id },
    data: {
      academicYearId: data.academicYearId,
      name: data.name,
      examType: data.examType || null,
      startDate: toDateOnly(data.startDate),
      endDate: toDateOnly(data.endDate),
    },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "Exam", entityId: exam.id, entityLabel: updated.name, before: exam, after: updated });

  revalidatePath("/exams");
  revalidatePath(`/exams/${exam.id}`);
  return { success: "Exam updated." };
}

/** Only an exam with no marks entered can be deleted — results are never silently thrown away. */
export async function deleteExam(examId: string): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId: session.schoolId } });
  if (!exam) return { error: "Exam not found." };

  const marks = await prisma.examMark.count({ where: { examSubject: { examId: exam.id } } });
  if (marks > 0) return { error: "Marks have already been entered for this exam, so it can't be deleted." };

  await prisma.exam.delete({ where: { id: exam.id } });
  await recordAudit(session, { action: "DELETE", entityType: "Exam", entityId: exam.id, entityLabel: exam.name, before: exam });

  revalidatePath("/exams");
  return { success: "Exam deleted." };
}

/**
 * Exams move strictly forward through DRAFT -> SCHEDULED -> ONGOING -> COMPLETED,
 * one stage at a time. The first (and only, given the linear flow) time an exam
 * becomes SCHEDULED, guardians of every active student in each exam subject's
 * class are notified of that subject's schedule.
 */
export async function updateExamStatus(examId: string, input: UpdateExamStatusInput): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = updateExamStatusSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid status." };
  const nextStatus = parsed.data.status;

  const exam = await prisma.exam.findFirst({
    where: { id: examId, schoolId: session.schoolId },
    include: { subjects: { include: { class: true, subject: true } } },
  });
  if (!exam) return { error: "Exam not found." };

  const currentIndex = examStatusValues.indexOf(exam.status);
  const nextIndex = examStatusValues.indexOf(nextStatus);
  if (nextIndex !== currentIndex + 1) {
    return { error: "Exams can only move forward one stage at a time (Draft → Scheduled → Ongoing → Completed)." };
  }

  const updated = await prisma.exam.update({ where: { id: exam.id }, data: { status: nextStatus } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Exam",
    entityId: exam.id,
    entityLabel: exam.name,
    before: exam,
    after: updated,
  });

  if (nextStatus === "SCHEDULED") {
    for (const subject of exam.subjects) {
      const students = await prisma.student.findMany({
        where: { schoolId: session.schoolId, classId: subject.classId, status: "ACTIVE" },
        select: { id: true },
      });
      if (students.length === 0) continue;

      const dateLabel = subject.examDate ? subject.examDate.toLocaleDateString("en-IN") : "a date to be announced";
      const timeLabel = subject.startTime ? ` at ${subject.startTime}` : "";

      await notifyGuardiansOfStudents({
        schoolId: session.schoolId,
        category: "EXAM",
        title: `${exam.name} scheduled`,
        body: `${exam.name}: ${subject.subject.name} is scheduled on ${dateLabel}${timeLabel}.`,
        studentIds: students.map((s) => s.id),
        relatedEntityType: "Exam",
        relatedEntityId: exam.id,
        createdById: session.userId,
      });
    }
  }

  revalidatePath("/exams");
  revalidatePath(`/exams/${exam.id}`);
  return { success: `Exam marked as ${nextStatus}.` };
}

export async function upsertExamSubject(examId: string, input: ExamSubjectInput): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = examSubjectSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { id, classId, subjectId, maxMarks, passingMarks, examDate, startTime, endTime, practicalMaxMarks, roomId, invigilatorId } = parsed.data;

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId: session.schoolId } });
  if (!exam) return { error: "Exam not found." };
  if (exam.status === "COMPLETED") return { error: "Cannot modify the schedule of a completed exam." };

  const [cls, subject] = await Promise.all([
    prisma.schoolClass.findFirst({ where: { id: classId, schoolId: session.schoolId } }),
    prisma.subject.findFirst({ where: { id: subjectId, schoolId: session.schoolId } }),
  ]);
  if (!cls) return { error: "Class not found." };
  if (!subject) return { error: "Subject not found." };
  if (roomId && !(await prisma.room.findFirst({ where: { id: roomId, schoolId: session.schoolId } }))) return { error: "Room not found." };
  if (invigilatorId && !(await prisma.staff.findFirst({ where: { id: invigilatorId, schoolId: session.schoolId } }))) return { error: "Invigilator not found." };
  const extra = { practicalMaxMarks: practicalMaxMarks ?? null, roomId: roomId || null, invigilatorId: invigilatorId || null };

  const examDateOnly = examDate ? toDateOnly(examDate) : null;

  try {
    if (id) {
      const existing = await prisma.examSubject.findFirst({ where: { id, examId: exam.id, schoolId: session.schoolId } });
      if (!existing) return { error: "Exam subject not found." };

      const updated = await prisma.examSubject.update({
        where: { id },
        data: {
          classId,
          subjectId,
          maxMarks,
          passingMarks,
          examDate: examDateOnly,
          startTime: startTime || null,
          endTime: endTime || null,
          ...extra,
        },
      });
      await recordAudit(session, {
        action: "UPDATE",
        entityType: "ExamSubject",
        entityId: id,
        entityLabel: `${exam.name} — ${subject.name}, ${cls.name}`,
        before: existing,
        after: updated,
      });
    } else {
      const created = await prisma.examSubject.create({
        data: {
          schoolId: session.schoolId,
          examId: exam.id,
          classId,
          subjectId,
          maxMarks,
          passingMarks,
          examDate: examDateOnly,
          startTime: startTime || null,
          endTime: endTime || null,
          ...extra,
        },
      });
      await recordAudit(session, {
        action: "CREATE",
        entityType: "ExamSubject",
        entityId: created.id,
        entityLabel: `${exam.name} — ${subject.name}, ${cls.name}`,
        after: created,
      });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "This subject is already scheduled for this class in this exam." };
    }
    throw error;
  }

  revalidatePath(`/exams/${exam.id}`);
  return { success: "Exam schedule saved." };
}

/**
 * Adds every chosen subject to every chosen class in one go, with shared
 * max/passing marks. Pairs already on the schedule are left untouched.
 */
export async function addExamSubjects(examId: string, input: AddExamSubjectsInput): Promise<ActionResult & { added?: number }> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = addExamSubjectsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { classIds, subjectIds, maxMarks, passingMarks } = parsed.data;

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId: session.schoolId } });
  if (!exam) return { error: "Exam not found." };
  if (exam.status === "COMPLETED") return { error: "Cannot modify the schedule of a completed exam." };

  const [classes, subjects, existing] = await Promise.all([
    prisma.schoolClass.findMany({ where: { id: { in: classIds }, schoolId: session.schoolId } }),
    prisma.subject.findMany({ where: { id: { in: subjectIds }, schoolId: session.schoolId } }),
    prisma.examSubject.findMany({ where: { examId: exam.id }, select: { classId: true, subjectId: true } }),
  ]);
  if (classes.length !== new Set(classIds).size) return { error: "Class not found." };
  if (subjects.length !== new Set(subjectIds).size) return { error: "Subject not found." };

  const taken = new Set(existing.map((e) => `${e.classId}:${e.subjectId}`));
  const rows = classes.flatMap((c) =>
    subjects
      .filter((sub) => !taken.has(`${c.id}:${sub.id}`))
      .map((sub) => ({ schoolId: session.schoolId!, examId: exam.id, classId: c.id, subjectId: sub.id, maxMarks, passingMarks, label: `${exam.name} — ${sub.name}, ${c.name}` }))
  );
  if (rows.length === 0) return { success: "Those subjects are already on the schedule.", added: 0 };

  await prisma.$transaction([
    prisma.examSubject.createMany({
      data: rows.map((r) => ({ schoolId: r.schoolId, examId: r.examId, classId: r.classId, subjectId: r.subjectId, maxMarks: r.maxMarks, passingMarks: r.passingMarks })),
      skipDuplicates: true,
    }),
    prisma.auditLog.createMany({
      data: auditRows(
        session,
        rows.map((r) => ({ action: "CREATE" as const, entityType: "ExamSubject", entityLabel: r.label, after: { classId: r.classId, subjectId: r.subjectId, maxMarks, passingMarks } }))
      ),
    }),
  ]);

  revalidatePath(`/exams/${exam.id}`);
  revalidatePath("/exams");
  const skipped = classes.length * subjects.length - rows.length;
  return {
    success: `Added ${rows.length} paper${rows.length === 1 ? "" : "s"}${skipped ? ` (${skipped} already scheduled)` : ""}.`,
    added: rows.length,
  };
}

export async function deleteExamSubject(examSubjectId: string): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const examSubject = await prisma.examSubject.findFirst({
    where: { id: examSubjectId, schoolId: session.schoolId },
    include: { exam: true, class: true, subject: true },
  });
  if (!examSubject) return { error: "Exam subject not found." };
  if (examSubject.exam.status === "COMPLETED") return { error: "Cannot modify the schedule of a completed exam." };

  await prisma.examSubject.delete({ where: { id: examSubjectId } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "ExamSubject",
    entityId: examSubjectId,
    entityLabel: `${examSubject.exam.name} — ${examSubject.subject.name}, ${examSubject.class.name}`,
    before: examSubject,
  });

  revalidatePath(`/exams/${examSubject.examId}`);
  return { success: "Removed from exam schedule." };
}

/** A teacher may enter marks for an exam subject if they teach that subject to some
 * section of the subject's class, or if they are the class teacher of any section
 * in that class. */
async function canEnterMarksForExamSubject(
  schoolId: string,
  staffId: string,
  examSubject: { classId: string; subjectId: string }
): Promise<boolean> {
  const [taughtSubject, isClassTeacher] = await Promise.all([
    prisma.timetableSlot.findFirst({
      where: { schoolId, staffId, subjectId: examSubject.subjectId, section: { classId: examSubject.classId } },
    }),
    prisma.section.findFirst({ where: { schoolId, classId: examSubject.classId, classTeacherId: staffId } }),
  ]);
  return !!taughtSubject || !!isClassTeacher;
}

export async function enterExamMarks(input: EnterExamMarksInput): Promise<ActionResult> {
  const session = await assertPermission("exams.enterMarks");
  if (!session.schoolId) return { error: "No school context." };
  const isManager = roleCan(session, "exams.manage");
  if (!isManager && !session.staffId) return { error: "No staff profile linked to your account." };

  const parsed = enterExamMarksSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { examSubjectId, entries } = parsed.data;

  const examSubject = await prisma.examSubject.findFirst({
    where: { id: examSubjectId, schoolId: session.schoolId },
    include: { exam: true, class: true, subject: true },
  });
  if (!examSubject) return { error: "Exam subject not found." };

  if (!isManager) {
    const allowed = await canEnterMarksForExamSubject(session.schoolId, session.staffId!, examSubject);
    if (!allowed) return { error: "You can only enter marks for a subject you teach to this class." };
    // Results are published to families on completion; after that only exam managers correct marks.
    if (examSubject.exam.status === "COMPLETED") return { error: "Results are published. Ask an exam admin to correct marks." };
  }

  const studentIds = entries.map((e) => e.studentId);
  const students = await prisma.student.findMany({
    where: { id: { in: studentIds }, classId: examSubject.classId, schoolId: session.schoolId, status: "ACTIVE" },
    select: { id: true, firstName: true, lastName: true },
  });
  const validIds = new Set(students.map((s) => s.id));
  const studentNameById = new Map(students.map((s) => [s.id, `${s.firstName} ${s.lastName}`]));
  const maxMarks = Number(examSubject.maxMarks);

  const validEntries = entries.filter((e) => validIds.has(e.studentId));
  if (validEntries.length === 0) return { error: "No valid students to save marks for." };

  const practicalMax = examSubject.practicalMaxMarks !== null ? Number(examSubject.practicalMaxMarks) : null;
  for (const entry of validEntries) {
    if (entry.isExempt || entry.isAbsent) continue;
    const who = studentNameById.get(entry.studentId);
    if (entry.marksObtained !== undefined && entry.marksObtained > maxMarks) {
      return { error: `Marks for ${who} exceed the maximum of ${maxMarks}.` };
    }
    if (practicalMax !== null && entry.practicalMarks !== undefined) {
      if (entry.practicalMarks > practicalMax) return { error: `Practical marks for ${who} exceed the maximum of ${practicalMax}.` };
      if (entry.marksObtained !== undefined && entry.practicalMarks > entry.marksObtained) return { error: `Practical marks for ${who} are more than their total.` };
      if (entry.marksObtained !== undefined && entry.marksObtained - entry.practicalMarks > maxMarks - practicalMax) {
        return { error: `Theory marks for ${who} exceed the maximum of ${maxMarks - practicalMax}.` };
      }
    }
  }
  // One stored shape per entry: exempt and absent carry no marks; practical only on split papers.
  const stored = (entry: (typeof validEntries)[number]) => ({
    marksObtained: entry.isAbsent || entry.isExempt ? null : (entry.marksObtained ?? null),
    practicalMarks: entry.isAbsent || entry.isExempt || practicalMax === null ? null : (entry.practicalMarks ?? null),
    isAbsent: entry.isExempt ? false : entry.isAbsent,
    isExempt: entry.isExempt,
    remarks: entry.remarks ?? null,
  });

  // Audit only marks that were added or actually changed, not every row re-saved from the sheet.
  const previousMarks = await prisma.examMark.findMany({
    where: { examSubjectId, studentId: { in: validEntries.map((e) => e.studentId) } },
  });
  const previousByStudent = new Map(previousMarks.map((m) => [m.studentId, m]));
  const markChanges: AuditChange[] = validEntries.map((entry) => {
    const prev = previousByStudent.get(entry.studentId);
    const after = stored(entry);
    return {
      action: prev ? "UPDATE" : "CREATE",
      entityType: "ExamMark",
      entityId: prev?.id,
      entityLabel: `${studentNameById.get(entry.studentId)} — ${examSubject.exam.name}, ${examSubject.subject.name}`,
      before: prev ? { marksObtained: prev.marksObtained, practicalMarks: prev.practicalMarks, isAbsent: prev.isAbsent, isExempt: prev.isExempt, remarks: prev.remarks } : null,
      after,
    };
  });

  await prisma.$transaction([
    ...validEntries.map((entry) =>
      prisma.examMark.upsert({
        where: { examSubjectId_studentId: { examSubjectId, studentId: entry.studentId } },
        create: { schoolId: session.schoolId!, examSubjectId, studentId: entry.studentId, ...stored(entry), enteredById: session.userId, enteredAt: new Date() },
        update: { ...stored(entry), enteredById: session.userId, enteredAt: new Date() },
      })
    ),
    prisma.auditLog.createMany({ data: auditRows(session, markChanges) }),
  ]);

  revalidatePath(`/exams/${examSubject.examId}/marks/${examSubjectId}`);
  revalidatePath(`/exams/${examSubject.examId}`);
  revalidatePath("/exams");
  return { success: "Marks saved." };
}

/**
 * Saves the date-sheet planner: every paper's date and time in one go. Only
 * papers that actually changed are written and audited.
 */
export async function scheduleExamPapers(examId: string, input: SchedulePapersInput): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = schedulePapersSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid schedule." };

  const exam = await prisma.exam.findFirst({
    where: { id: examId, schoolId: session.schoolId },
    include: { subjects: { include: { class: true, subject: true } } },
  });
  if (!exam) return { error: "Exam not found." };
  if (exam.status === "COMPLETED") return { error: "Cannot modify the schedule of a completed exam." };

  const byId = new Map(exam.subjects.map((s) => [s.id, s]));
  const changes = [];
  for (const p of parsed.data.papers) {
    const current = byId.get(p.id);
    if (!current) return { error: "A paper on the planner no longer belongs to this exam. Reload and try again." };
    const next = { examDate: p.examDate ? new Date(`${p.examDate}T00:00:00Z`) : null, startTime: p.startTime ?? null, endTime: p.endTime ?? null };
    const same =
      (current.examDate?.toISOString().slice(0, 10) ?? null) === p.examDate && current.startTime === next.startTime && current.endTime === next.endTime;
    if (!same) changes.push({ current, next });
  }
  if (changes.length === 0) return { success: "No changes to save." };

  await prisma.$transaction([
    ...changes.map(({ current, next }) => prisma.examSubject.update({ where: { id: current.id }, data: next })),
    prisma.auditLog.createMany({
      data: auditRows(
        session,
        changes.map(({ current, next }) => ({
          action: "UPDATE" as const,
          entityType: "ExamSubject",
          entityId: current.id,
          entityLabel: `${exam.name} — ${current.subject.name}, ${current.class.name}`,
          before: { examDate: current.examDate, startTime: current.startTime, endTime: current.endTime },
          after: next,
        }))
      ),
    }),
  ]);

  revalidatePath(`/exams/${exam.id}`);
  revalidatePath("/exams");
  return { success: `Saved ${changes.length} paper${changes.length === 1 ? "" : "s"}.` };
}

/** Notifies teachers who still owe marks for this exam, each about their own papers. */
export async function remindMarkers(examId: string, staffIds?: string[]): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId: session.schoolId } });
  if (!exam) return { error: "Exam not found." };

  const owed = (await pendingMarkers(session.schoolId, exam.id)).filter((m) => !staffIds || staffIds.includes(m.staffId));
  if (owed.length === 0) return { success: "Nobody owes marks for this exam." };

  for (const m of owed) {
    const missing = m.papers.reduce((a, p) => a + p.missing, 0);
    await notifyUsers({
      schoolId: session.schoolId,
      category: "EXAM",
      title: `Marks pending: ${exam.name}`,
      body: `${missing} mark${missing === 1 ? " is" : "s are"} still to be entered — ${m.papers.map((p) => `${p.label} (${p.missing})`).join(", ")}.`,
      userIds: [m.userId],
      relatedEntityType: "Exam",
      relatedEntityId: exam.id,
      createdById: session.userId,
    });
  }

  return { success: owed.length === 1 ? `Reminder sent to ${owed[0].name}.` : `Reminders sent to ${owed.length} teachers.` };
}

/**
 * Report-card remarks. Exam managers can write any; teachers only for students
 * in a section they're class teacher of. An empty remark clears it.
 */
export async function saveExamRemarks(examId: string, input: ExamRemarksInput): Promise<ActionResult> {
  const session = await assertPermission("exams.enterMarks");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = examRemarksSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid remarks." };

  const exam = await prisma.exam.findFirst({ where: { id: examId, schoolId: session.schoolId } });
  if (!exam) return { error: "Exam not found." };

  const students = await prisma.student.findMany({
    where: { id: { in: parsed.data.entries.map((e) => e.studentId) }, schoolId: session.schoolId },
    include: { section: true },
  });
  const byId = new Map(students.map((s) => [s.id, s]));
  const isManager = roleCan(session, "exams.manage");
  for (const e of parsed.data.entries) {
    const st = byId.get(e.studentId);
    if (!st) return { error: "Student not found." };
    if (!isManager && (!session.staffId || st.section.classTeacherId !== session.staffId)) {
      return { error: "Only the class teacher can write report-card remarks." };
    }
  }

  const existing = await prisma.examStudentRemark.findMany({ where: { examId, studentId: { in: [...byId.keys()] } } });
  const before = new Map(existing.map((r) => [r.studentId, r.remark]));
  const changed = parsed.data.entries.filter((e) => (before.get(e.studentId) ?? "") !== e.remark);
  if (changed.length === 0) return { success: "No changes to save." };

  await prisma.$transaction([
    ...changed.map((e) =>
      e.remark
        ? prisma.examStudentRemark.upsert({
            where: { examId_studentId: { examId, studentId: e.studentId } },
            create: { schoolId: session.schoolId!, examId, studentId: e.studentId, remark: e.remark, updatedById: session.userId },
            update: { remark: e.remark, updatedById: session.userId },
          })
        : prisma.examStudentRemark.deleteMany({ where: { examId, studentId: e.studentId } })
    ),
    prisma.auditLog.createMany({
      data: auditRows(
        session,
        changed.map((e) => {
          const st = byId.get(e.studentId)!;
          const prev = before.get(e.studentId);
          return {
            action: (!prev ? "CREATE" : e.remark ? "UPDATE" : "DELETE") as "CREATE" | "UPDATE" | "DELETE",
            entityType: "ExamStudentRemark",
            entityLabel: `${st.firstName} ${st.lastName} — ${exam.name}`,
            before: prev ? { remark: prev } : null,
            after: e.remark ? { remark: e.remark } : null,
          };
        })
      ),
    }),
  ]);

  revalidatePath(`/exams/${examId}`);
  return { success: `Saved ${changed.length} remark${changed.length === 1 ? "" : "s"}.` };
}

/**
 * Copies an exam's whole date sheet into a new draft exam — papers, marks
 * scheme, times and rooms — shifting every paper date by the gap between the
 * old and new start dates. Marks are never copied.
 */
export async function duplicateExam(examId: string, input: ExamInput): Promise<ActionResult & { examId?: string }> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = examSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const [source, year] = await Promise.all([
    prisma.exam.findFirst({ where: { id: examId, schoolId }, include: { subjects: true } }),
    prisma.academicYear.findFirst({ where: { id: data.academicYearId, schoolId } }),
  ]);
  if (!source) return { error: "Exam not found." };
  if (!year) return { error: "Academic year not found." };

  const start = toDateOnly(data.startDate);
  const shiftMs = start.getTime() - source.startDate.getTime();

  const created = await prisma.$transaction(async (tx) => {
    const exam = await tx.exam.create({
      data: {
        schoolId,
        academicYearId: data.academicYearId,
        name: data.name,
        examType: data.examType || null,
        startDate: start,
        endDate: toDateOnly(data.endDate),
        status: "DRAFT",
        createdById: session.userId,
      },
    });
    if (source.subjects.length > 0) {
      await tx.examSubject.createMany({
        data: source.subjects.map((s) => ({
          schoolId,
          examId: exam.id,
          classId: s.classId,
          subjectId: s.subjectId,
          maxMarks: s.maxMarks,
          passingMarks: s.passingMarks,
          practicalMaxMarks: s.practicalMaxMarks,
          examDate: s.examDate ? new Date(s.examDate.getTime() + shiftMs) : null,
          startTime: s.startTime,
          endTime: s.endTime,
          roomId: s.roomId,
        })),
      });
    }
    await tx.auditLog.createMany({
      data: auditRows(session, {
        action: "CREATE",
        entityType: "Exam",
        entityId: exam.id,
        entityLabel: `${exam.name} (${year.name}) — copied from ${source.name}`,
        after: { ...exam, papers: source.subjects.length },
      }),
    });
    return exam;
  });

  revalidatePath("/exams");
  return { success: `Copied ${source.subjects.length} paper${source.subjects.length === 1 ? "" : "s"} into ${created.name}.`, examId: created.id };
}

/** The school's grade bands and pass rule. */
export async function saveGradingPolicy(input: GradingPolicyInput): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = gradingPolicySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid grading scale." };
  const { bands, passRule, passPercent } = parsed.data;
  const sorted = [...bands].sort((a, b) => b.min - a.min).map((b) => ({ min: b.min, grade: b.grade, ...(b.fail ? { fail: true } : {}) }));

  const before = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { gradeBands: true, examPassRule: true, examPassPercent: true } });
  const after = await prisma.school.update({
    where: { id: session.schoolId },
    data: { gradeBands: sorted, examPassRule: passRule, examPassPercent: passPercent },
    select: { gradeBands: true, examPassRule: true, examPassPercent: true },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "School", entityId: session.schoolId, entityLabel: "Exam grading scale", before, after });

  revalidatePath("/exams", "layout");
  return { success: "Grading scale saved. Every result now uses it." };
}

/** How the year's exams combine into the final result (weights add up to 100). */
export async function saveFinalResultScheme(input: FinalResultSchemeInput): Promise<ActionResult> {
  const session = await assertPermission("exams.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = finalResultSchemeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid weights." };
  const { academicYearId, weights } = parsed.data;

  const [year, exams] = await Promise.all([
    prisma.academicYear.findFirst({ where: { id: academicYearId, schoolId: session.schoolId } }),
    prisma.exam.findMany({ where: { id: { in: weights.map((w) => w.examId) }, schoolId: session.schoolId, academicYearId } }),
  ]);
  if (!year) return { error: "Academic year not found." };
  if (exams.length !== weights.length) return { error: "Every exam must belong to this academic year." };

  const existing = await prisma.finalResultScheme.findUnique({ where: { academicYearId } });
  const saved = await prisma.finalResultScheme.upsert({
    where: { academicYearId },
    create: { schoolId: session.schoolId, academicYearId, weights },
    update: { weights },
  });
  await recordAudit(session, {
    action: existing ? "UPDATE" : "CREATE",
    entityType: "FinalResultScheme",
    entityId: saved.id,
    entityLabel: `Final result weights — ${year.name}`,
    before: existing ? { weights: existing.weights } : null,
    after: { weights },
  });

  revalidatePath("/exams/final");
  return { success: "Weights saved." };
}
