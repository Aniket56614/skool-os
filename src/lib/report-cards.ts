import "server-only";
import { prisma } from "@/lib/db";
import { gradingPolicy } from "@/lib/exam-access";
import { buildClassResults } from "@/lib/exam-results";
import { summariseReportCard, type ReportCardRow } from "@/lib/grading";
import { classRosterWhere } from "@/lib/promotions";

export type ReportCardData = {
  school: { name: string; logoUrl: string | null; address: string };
  exam: { id: string; name: string; examType: string | null; yearName: string };
  student: { id: string; name: string; admissionNumber: string; rollNumber: string | null; classLabel: string; photoUrl: string | null };
  rows: (ReportCardRow & { practicalMax: number | null })[];
  totalObtained: number;
  totalMax: number;
  percentage: number;
  grade: string;
  passed: boolean;
  rank: number | null;
  classSize: number;
  attendance: { present: number; total: number } | null;
  remark: string | null;
  classTeacher: string | null;
  /** Co-scholastic areas graded A–E for this exam (empty when the school doesn't grade them). */
  coScholastic: { area: string; grade: string }[];
};

/**
 * Everything printed on report cards for one exam and class: marks, overall
 * result, rank in class, attendance from the start of the academic year to the
 * exam's last day, and the class teacher's remark. Pass `studentIds` to limit
 * which cards come back (rank is still worked out against the whole class).
 */
export async function loadReportCards(schoolId: string, examId: string, classId: string, studentIds?: string[]): Promise<ReportCardData[] | null> {
  const [school, exam, policy] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId } }),
    prisma.exam.findFirst({
      where: { id: examId, schoolId },
      include: {
        academicYear: true,
        subjects: { where: { classId }, include: { subject: true, marks: true }, orderBy: [{ examDate: { sort: "asc", nulls: "last" } }, { subject: { name: "asc" } }] },
      },
    }),
    gradingPolicy(schoolId),
  ]);
  if (!school || !exam) return null;

  // After a year-end rollover the class is rebuilt from promotion history, so old report cards keep their students.
  const students = await prisma.student.findMany({
    where: await classRosterWhere(schoolId, classId, exam.academicYearId),
    include: { class: true, section: { include: { classTeacher: true } } },
    orderBy: [{ section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }],
  });
  const wanted = studentIds ? students.filter((s) => studentIds.includes(s.id)) : students;
  if (wanted.length === 0) return [];

  const marks = exam.subjects.flatMap((s) =>
    s.marks.map((m) => ({
      examSubjectId: s.id,
      studentId: m.studentId,
      isAbsent: m.isAbsent,
      isExempt: m.isExempt,
      marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null,
      practicalMarks: m.practicalMarks !== null ? Number(m.practicalMarks) : null,
    }))
  );
  const papers = exam.subjects.map((s) => ({ id: s.id, subjectName: s.subject.name, maxMarks: Number(s.maxMarks), passingMarks: Number(s.passingMarks) }));
  const classResults = buildClassResults(
    papers,
    students.map((s) => ({ id: s.id, name: "", rollNumber: s.rollNumber, sectionName: s.section.name })),
    marks,
    policy
  );
  const rankOf = new Map(classResults.results.map((r) => [r.id, r.rank]));

  const [attendance, remarks, coGrades] = await Promise.all([
    prisma.studentAttendance.groupBy({
      by: ["studentId", "status"],
      where: { studentId: { in: wanted.map((s) => s.id) }, date: { gte: exam.academicYear.startDate, lte: exam.endDate } },
      _count: { _all: true },
    }),
    prisma.examStudentRemark.findMany({ where: { examId, studentId: { in: wanted.map((s) => s.id) } } }),
    prisma.coScholasticGrade.findMany({
      where: { examId, studentId: { in: wanted.map((s) => s.id) } },
      include: { area: { select: { name: true, order: true } } },
      orderBy: [{ area: { order: "asc" } }, { area: { name: "asc" } }],
    }),
  ]);
  const remarkOf = new Map(remarks.map((r) => [r.studentId, r.remark]));

  return wanted.map((st) => {
    const summary = summariseReportCard(
      exam.subjects.map((s) => {
        const m = s.marks.find((mk) => mk.studentId === st.id);
        return {
          subjectName: s.subject.name,
          maxMarks: Number(s.maxMarks),
          passingMarks: Number(s.passingMarks),
          mark: m
            ? {
                isAbsent: m.isAbsent,
                isExempt: m.isExempt,
                marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null,
                practicalMarks: m.practicalMarks !== null ? Number(m.practicalMarks) : null,
              }
            : null,
        };
      }),
      policy
    );
    const att = attendance.filter((a) => a.studentId === st.id);
    const total = att.reduce((n, a) => n + a._count._all, 0);
    // Half days count as present for the headline figure.
    const present = att.filter((a) => a.status === "PRESENT" || a.status === "LATE" || a.status === "HALF_DAY").reduce((n, a) => n + a._count._all, 0);
    const ct = st.section.classTeacher;
    return {
      school: { name: school.name, logoUrl: school.logoUrl, address: [school.address, school.city, school.state].filter(Boolean).join(", ") },
      exam: { id: exam.id, name: exam.name, examType: exam.examType, yearName: exam.academicYear.name },
      student: {
        id: st.id,
        name: `${st.firstName} ${st.lastName}`,
        admissionNumber: st.admissionNumber,
        rollNumber: st.rollNumber,
        classLabel: `${st.class.name}-${st.section.name}`,
        photoUrl: st.photoUrl,
      },
      rows: summary.rows.map((r, i) => ({ ...r, practicalMax: exam.subjects[i].practicalMaxMarks !== null ? Number(exam.subjects[i].practicalMaxMarks) : null })),
      totalObtained: summary.totalObtained,
      totalMax: summary.totalMax,
      percentage: summary.overallPercentage,
      grade: summary.overallGrade,
      passed: summary.overallPassed,
      rank: rankOf.get(st.id) ?? null,
      classSize: students.length,
      attendance: total > 0 ? { present, total } : null,
      remark: remarkOf.get(st.id) ?? null,
      classTeacher: ct ? `${ct.firstName} ${ct.lastName}` : null,
      coScholastic: coGrades.filter((g) => g.studentId === st.id).map((g) => ({ area: g.area.name, grade: g.grade })),
    };
  });
}
