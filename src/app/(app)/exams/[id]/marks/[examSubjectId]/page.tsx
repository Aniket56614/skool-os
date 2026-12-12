import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { canMarkPaper, gradingPolicy, markingScope } from "@/lib/exam-access";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { MarksEntryForm } from "@/components/exams/marks-entry-form";
import { PenLine } from "lucide-react";

export default async function MarksEntryPage({ params }: PageProps<"/exams/[id]/marks/[examSubjectId]">) {
  const session = await requirePermission("exams.enterMarks");
  if (!session.schoolId) notFound();
  const { id, examSubjectId } = await params;
  const schoolId = session.schoolId;

  const examSubject = await prisma.examSubject.findFirst({
    where: { id: examSubjectId, examId: id, schoolId },
    include: { exam: true, class: true, subject: true },
  });
  if (!examSubject) notFound();

  // Same rule as the enterExamMarks action: exam managers mark anything; teachers
  // the subjects they teach to this class, or any subject in a class they lead.
  const scope = await markingScope(session, schoolId);
  if (!canMarkPaper(scope, examSubject.classId, examSubject.subjectId)) notFound();
  const readOnly = examSubject.exam.status === "COMPLETED" && !roleCan(session, "exams.manage");

  const [students, marks, policy] = await Promise.all([
    prisma.student.findMany({
      where: { schoolId, classId: examSubject.classId, status: "ACTIVE" },
      include: { section: true },
      orderBy: [{ section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }],
    }),
    prisma.examMark.findMany({ where: { examSubjectId: examSubject.id } }),
    gradingPolicy(schoolId),
  ]);

  const existing: Record<string, { marksObtained: number | null; practicalMarks: number | null; isAbsent: boolean; isExempt: boolean; remarks: string | null }> = {};
  for (const m of marks) {
    existing[m.studentId] = {
      marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null,
      practicalMarks: m.practicalMarks !== null ? Number(m.practicalMarks) : null,
      isAbsent: m.isAbsent,
      isExempt: m.isExempt,
      remarks: m.remarks,
    };
  }
  const date = examSubject.examDate?.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <div>
      <ProfileBackLink href={`/exams/${examSubject.examId}?class=${examSubject.classId}`} label={`${examSubject.exam.name} · ${examSubject.class.name}`} />
      <PageHeader
        icon={PenLine}
        eyebrow={examSubject.exam.name}
        title={`${examSubject.subject.name} — ${examSubject.class.name}`}
        description={`${date ? `${date} · ` : ""}Max ${Number(examSubject.maxMarks)} · Pass ${Number(examSubject.passingMarks)}`}
      />
      <MarksEntryForm
        examSubjectId={examSubject.id}
        maxMarks={Number(examSubject.maxMarks)}
        passingMarks={Number(examSubject.passingMarks)}
        readOnly={readOnly}
        practicalMax={examSubject.practicalMaxMarks !== null ? Number(examSubject.practicalMaxMarks) : null}
        bands={policy.bands}
        students={students.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, rollNumber: s.rollNumber, admissionNumber: s.admissionNumber, sectionName: s.section.name }))}
        existing={existing}
      />
    </div>
  );
}
