import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { gradingPolicy } from "@/lib/exam-access";
import { buildClassResults } from "@/lib/exam-results";
import { buildFinalResults, parseWeights } from "@/lib/final-results";

/**
 * Which students sat in a class during an academic year. Before any
 * year-end promotion this is simply the class's active students. Once the
 * year has been rolled over, students have moved on, so the class is rebuilt
 * from the promotion history: everyone promoted (or detained, graduated…)
 * out of it, plus anyone still in it who wasn't part of that year's rollover
 * and had joined by the year's end.
 */
export async function classRosterWhere(schoolId: string, classId: string, yearId: string): Promise<Prisma.StudentWhereInput> {
  const rolled = await prisma.studentPromotion.count({ where: { schoolId, fromYearId: yearId } });
  if (rolled === 0) return { schoolId, classId, status: "ACTIVE" };
  const [moved, year] = await Promise.all([
    prisma.studentPromotion.findMany({ where: { schoolId, fromYearId: yearId, fromClassId: classId }, select: { studentId: true } }),
    prisma.academicYear.findUnique({ where: { id: yearId }, select: { endDate: true } }),
  ]);
  return {
    schoolId,
    OR: [
      { id: { in: moved.map((m) => m.studentId) } },
      { classId, status: "ACTIVE", promotions: { none: { fromYearId: yearId } }, ...(year ? { admissionDate: { lte: year.endDate } } : {}) },
    ],
  };
}

export type FinalOutcome = { promoted: boolean; complete: boolean; weighted: number };

/**
 * Each student's year-end result in a class (the same weighting as the Final
 * results page), used to suggest who moves up. Empty when the year has no
 * final-result scheme.
 */
export async function finalOutcomes(schoolId: string, yearId: string, classId: string, students: { id: string; rollNumber: string | null; sectionName: string }[]): Promise<Map<string, FinalOutcome>> {
  const [scheme, exams, policy] = await Promise.all([
    prisma.finalResultScheme.findUnique({ where: { academicYearId: yearId } }),
    prisma.exam.findMany({ where: { schoolId, academicYearId: yearId, status: { not: "DRAFT" } }, include: { subjects: { where: { classId }, include: { subject: true } } } }),
    gradingPolicy(schoolId),
  ]);
  const weights = parseWeights(scheme?.weights).filter((w) => exams.some((e) => e.id === w.examId));
  if (weights.length === 0 || students.length === 0) return new Map();

  const papers = exams.flatMap((e) => e.subjects);
  const marks = await prisma.examMark.findMany({ where: { examSubjectId: { in: papers.map((p) => p.id) } } });
  const percents = exams.flatMap((e) => {
    if (e.subjects.length === 0) return [];
    const r = buildClassResults(
      e.subjects.map((s) => ({ id: s.id, subjectName: s.subject.name, maxMarks: Number(s.maxMarks), passingMarks: Number(s.passingMarks) })),
      students.map((s) => ({ id: s.id, name: "", rollNumber: s.rollNumber, sectionName: s.sectionName })),
      marks
        .filter((m) => e.subjects.some((p) => p.id === m.examSubjectId))
        .map((m) => ({ examSubjectId: m.examSubjectId, studentId: m.studentId, isAbsent: m.isAbsent, isExempt: m.isExempt, marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null })),
      policy
    );
    return r.results.map((x) => ({ examId: e.id, studentId: x.id, percentage: x.percentage, complete: x.complete }));
  });
  const finals = buildFinalResults(
    students.map((s) => s.id),
    weights,
    percents,
    policy
  );
  return new Map(finals.map((f) => [f.studentId, { promoted: f.promoted, complete: f.complete, weighted: f.weighted }]));
}

/** The class each class moves up into (by display order); the last class has none, so its students graduate. */
export function nextClassOf<T extends { id: string; order: number }>(classes: T[]): Map<string, T | null> {
  const sorted = [...classes].sort((a, b) => a.order - b.order);
  return new Map(sorted.map((c, i) => [c.id, sorted[i + 1] ?? null]));
}
