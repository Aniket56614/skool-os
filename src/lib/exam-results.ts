import { DEFAULT_POLICY, summariseReportCard, type GradingPolicy } from "@/lib/grading";

/**
 * Class-wise result sheet for one exam: every student's marks across the
 * class's exam subjects, totals, grade, pass/fail and rank, plus per-subject
 * stats. Pure so the exam page, exports and tests share one calculation.
 */

export type ResultSubject = { id: string; subjectName: string; maxMarks: number; passingMarks: number };
export type ResultStudent = { id: string; name: string; rollNumber: string | null; sectionName: string };
export type ResultMark = {
  examSubjectId: string;
  studentId: string;
  isAbsent: boolean;
  marksObtained: number | null;
  isExempt?: boolean;
  practicalMarks?: number | null;
};

export type ResultCell = { marksObtained: number | null; isAbsent: boolean; isExempt: boolean; entered: boolean; passed: boolean };

export type StudentResult = ResultStudent & {
  cells: Record<string, ResultCell>;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  passed: boolean;
  /** Every subject has a mark or an absence recorded. */
  complete: boolean;
  /** 1-based, ties share a rank (1, 2, 2, 4). Null until the student's marks are complete. */
  rank: number | null;
};

export type SubjectStats = {
  entered: number;
  average: number | null;
  highest: number | null;
  passed: number;
};

export function buildClassResults(subjects: ResultSubject[], students: ResultStudent[], marks: ResultMark[], policy: GradingPolicy = DEFAULT_POLICY) {
  const markByKey = new Map(marks.map((m) => [`${m.examSubjectId}:${m.studentId}`, m]));

  const results: StudentResult[] = students.map((student) => {
    const summary = summariseReportCard(
      subjects.map((s) => {
        const m = markByKey.get(`${s.id}:${student.id}`);
        return {
          subjectName: s.id,
          maxMarks: s.maxMarks,
          passingMarks: s.passingMarks,
          mark: m ? { isAbsent: m.isAbsent, marksObtained: m.marksObtained, isExempt: m.isExempt, practicalMarks: m.practicalMarks } : null,
        };
      }),
      policy
    );
    const cells: Record<string, ResultCell> = {};
    for (const r of summary.rows) {
      cells[r.subjectName] = { marksObtained: r.marksObtained, isAbsent: r.isAbsent, isExempt: r.isExempt, entered: r.entered, passed: r.passed };
    }
    return {
      ...student,
      cells,
      totalObtained: summary.totalObtained,
      totalMax: summary.totalMax,
      percentage: summary.overallPercentage,
      grade: summary.overallGrade,
      passed: summary.overallPassed,
      complete: subjects.length > 0 && summary.rows.every((r) => r.entered),
      rank: null,
    };
  });

  // Competition ranking ("1, 2, 2, 4") by percentage — exempt papers shrink a
  // student's total, so raw totals aren't comparable. Only complete results rank.
  const pct = (r: StudentResult) => Math.round(r.percentage * 100);
  const ranked = results.filter((r) => r.complete).sort((a, b) => pct(b) - pct(a));
  ranked.forEach((r, i) => {
    r.rank = i > 0 && pct(ranked[i - 1]) === pct(r) ? ranked[i - 1].rank : i + 1;
  });

  const subjectStats: Record<string, SubjectStats> = {};
  for (const s of subjects) {
    const cells = results.map((r) => r.cells[s.id]).filter((c) => c?.entered && !c.isExempt);
    const scores = cells.filter((c) => c.marksObtained !== null).map((c) => c.marksObtained!);
    subjectStats[s.id] = {
      entered: cells.length,
      average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      highest: scores.length ? Math.max(...scores) : null,
      passed: cells.filter((c) => c.passed).length,
    };
  }

  const complete = results.filter((r) => r.complete);
  const summary = {
    students: results.length,
    complete: complete.length,
    passed: complete.filter((r) => r.passed).length,
    averagePercentage: complete.length ? complete.reduce((a, r) => a + r.percentage, 0) / complete.length : null,
    topper: ranked[0] ?? null,
  };

  return { results, subjectStats, summary };
}

/** "92.5" / "40" — trims trailing zeros from Decimal-backed marks. */
export function formatMarks(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
