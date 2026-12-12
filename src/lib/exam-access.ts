import "server-only";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { DEFAULT_POLICY, policyFromSchool, type GradingPolicy } from "@/lib/grading";
import type { SessionPayload } from "@/lib/auth/session";

/**
 * Which exam papers (class × subject) a user may enter marks for. Exam
 * managers may mark any paper. A teacher may mark a subject they teach to any
 * section of the class (timetable), or anything in a class they're class
 * teacher of — the same rule `enterExamMarks` enforces server-side.
 */
export type MarkingScope = { all: true } | { all: false; pairs: Set<string>; classTeacherOf: Set<string> };

export async function markingScope(session: Pick<SessionPayload, "role" | "staffId">, schoolId: string): Promise<MarkingScope | null> {
  if (roleCan(session, "exams.manage")) return { all: true };
  if (!roleCan(session, "exams.enterMarks") || !session.staffId) return null;
  const [slots, sections] = await Promise.all([
    prisma.timetableSlot.findMany({ where: { schoolId, staffId: session.staffId }, select: { subjectId: true, section: { select: { classId: true } } } }),
    prisma.section.findMany({ where: { schoolId, classTeacherId: session.staffId }, select: { classId: true } }),
  ]);
  return {
    all: false,
    pairs: new Set(slots.map((s) => `${s.section.classId}:${s.subjectId}`)),
    classTeacherOf: new Set(sections.map((s) => s.classId)),
  };
}

export function canMarkPaper(scope: MarkingScope | null, classId: string, subjectId: string): boolean {
  if (!scope) return false;
  return scope.all || scope.classTeacherOf.has(classId) || scope.pairs.has(`${classId}:${subjectId}`);
}

/** The school's grade bands and pass rule, or the defaults. */
export async function gradingPolicy(schoolId: string): Promise<GradingPolicy> {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { gradeBands: true, examPassRule: true, examPassPercent: true } });
  return school ? policyFromSchool(school) : DEFAULT_POLICY;
}

export type PendingMarker = {
  staffId: string;
  userId: string;
  name: string;
  papers: { examSubjectId: string; label: string; missing: number }[];
};

/**
 * Who still owes marks for an exam, teacher by teacher. A paper is owed by
 * whoever teaches that subject to the class (timetable); with no such teacher,
 * by the class teachers. Papers with every mark in are left out.
 */
export async function pendingMarkers(schoolId: string, examId: string): Promise<PendingMarker[]> {
  const papers = await prisma.examSubject.findMany({
    where: { examId, schoolId },
    include: { class: true, subject: true, _count: { select: { marks: true } } },
  });
  if (papers.length === 0) return [];
  const classIds = [...new Set(papers.map((p) => p.classId))];

  const [students, slots, sections] = await Promise.all([
    prisma.student.groupBy({ by: ["classId"], where: { schoolId, status: "ACTIVE", classId: { in: classIds } }, _count: { _all: true } }),
    prisma.timetableSlot.findMany({
      where: { schoolId, section: { classId: { in: classIds } } },
      select: { staffId: true, subjectId: true, section: { select: { classId: true } } },
      distinct: ["staffId", "subjectId", "sectionId"],
    }),
    prisma.section.findMany({ where: { schoolId, classId: { in: classIds }, classTeacherId: { not: null } }, select: { classId: true, classTeacherId: true } }),
  ]);
  const enrolled = new Map(students.map((s) => [s.classId, s._count._all]));

  const owed = new Map<string, PendingMarker["papers"]>();
  for (const p of papers) {
    const missing = (enrolled.get(p.classId) ?? 0) - p._count.marks;
    if (missing <= 0) continue;
    let who = new Set(slots.filter((s) => s.section.classId === p.classId && s.subjectId === p.subjectId).map((s) => s.staffId));
    if (who.size === 0) who = new Set(sections.filter((s) => s.classId === p.classId).map((s) => s.classTeacherId!));
    for (const staffId of who) {
      owed.set(staffId, [...(owed.get(staffId) ?? []), { examSubjectId: p.id, label: `${p.class.name} ${p.subject.name}`, missing }]);
    }
  }
  if (owed.size === 0) return [];

  const staff = await prisma.staff.findMany({ where: { id: { in: [...owed.keys()] }, schoolId }, select: { id: true, userId: true, firstName: true, lastName: true } });
  return staff
    .map((s) => ({ staffId: s.id, userId: s.userId, name: `${s.firstName} ${s.lastName}`, papers: owed.get(s.id)! }))
    .sort((a, b) => b.papers.reduce((x, p) => x + p.missing, 0) - a.papers.reduce((x, p) => x + p.missing, 0));
}
