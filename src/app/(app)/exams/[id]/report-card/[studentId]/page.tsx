import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { loadReportCards } from "@/lib/report-cards";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { PrintButton } from "@/components/exams/print-button";
import { ReportCard, ReportCardPrintStyles } from "@/components/exams/report-card";
import { FileText } from "lucide-react";

export default async function ReportCardPage({ params }: PageProps<"/exams/[id]/report-card/[studentId]">) {
  const session = await requirePermission("exams.view");
  if (!session.schoolId) return null;
  const { id, studentId } = await params;
  const schoolId = session.schoolId;

  const student = await prisma.student.findFirst({ where: { id: studentId, schoolId } });
  if (!student) notFound();

  // Ownership: a parent sees only their own child's card, a student only their
  // own; staff who manage exams or enter marks can see any.
  const isFamily = session.role === "PARENT" || session.role === "STUDENT";
  if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({ where: { userId: session.userId, schoolId }, include: { students: true } });
    if (!guardian?.students.some((sg) => sg.studentId === student.id)) notFound();
  } else if (session.role === "STUDENT") {
    if (student.userId !== session.userId) notFound();
  } else if (!roleCan(session, "exams.manage") && !roleCan(session, "exams.enterMarks")) {
    notFound();
  }

  const exam = await prisma.exam.findFirst({ where: { id, schoolId } });
  if (!exam) notFound();
  // Families only see results once they're published.
  if (isFamily && exam.status !== "COMPLETED") notFound();

  const [card] = (await loadReportCards(schoolId, exam.id, student.classId, [student.id])) ?? [];
  if (!card) notFound();

  return (
    <div>
      <ProfileBackLink href={isFamily ? "/exams" : `/exams/${exam.id}?class=${student.classId}&view=results`} label={isFamily ? "Examinations" : `${exam.name} results`} />
      <PageHeader icon={FileText} title="Report card" description={`${exam.name} · ${card.student.name} · ${card.student.classLabel}`} actions={<PrintButton />} />
      <div id="report-cards-print">
        <ReportCard data={card} />
      </div>
      <ReportCardPrintStyles />
    </div>
  );
}
