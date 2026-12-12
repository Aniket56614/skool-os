import { summariseReportCard, type GradingPolicy } from "@/lib/grading";
import type { TrendPoint, TrendSubjectRow } from "@/components/exams/exam-trend";

type ExamWithMarks = {
  id: string;
  name: string;
  startDate: Date;
  subjects: {
    maxMarks: unknown;
    passingMarks: unknown;
    subject: { name: string };
    marks: { isAbsent: boolean; isExempt: boolean; marksObtained: unknown; practicalMarks?: unknown }[];
  }[];
}[];

/**
 * One student's results across exams, oldest first: the overall percentage per
 * exam for the trend line, and each subject's percentage per exam for the
 * table. Exams with no marks for the student are left out.
 */
export function studentTrend(exams: ExamWithMarks, policy: GradingPolicy): { points: TrendPoint[]; subjects: TrendSubjectRow[] } {
  const withMarks = [...exams].filter((e) => e.subjects.some((s) => s.marks.length > 0)).sort((a, b) => a.startDate.getTime() - b.startDate.getTime());

  const points = withMarks.map((e) => {
    const r = summariseReportCard(
      e.subjects.map((s) => {
        const m = s.marks[0];
        return {
          subjectName: s.subject.name,
          maxMarks: Number(s.maxMarks),
          passingMarks: Number(s.passingMarks),
          mark: m ? { isAbsent: m.isAbsent, isExempt: m.isExempt, marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null } : null,
        };
      }),
      policy
    );
    return { examId: e.id, label: e.name, percentage: r.overallPercentage, grade: r.overallGrade, passed: r.overallPassed };
  });

  const names = [...new Set(withMarks.flatMap((e) => e.subjects.map((s) => s.subject.name)))].sort();
  const subjects = names.map((subject) => ({
    subject,
    values: withMarks.map((e) => {
      const s = e.subjects.find((x) => x.subject.name === subject);
      const m = s?.marks[0];
      if (!s || !m || m.isExempt || m.isAbsent || m.marksObtained === null) return m?.isAbsent ? 0 : null;
      return (Number(m.marksObtained) / Number(s.maxMarks)) * 100;
    }),
  }));

  return { points, subjects };
}
