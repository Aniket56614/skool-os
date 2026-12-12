import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { canMarkPaper, markingScope } from "@/lib/exam-access";
import { loadReportCards } from "@/lib/report-cards";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { EmptyState } from "@/components/shared/empty-state";
import { PrintButton } from "@/components/exams/print-button";
import { ReportCard, ReportCardPrintStyles } from "@/components/exams/report-card";
import { ClipboardList, Printer } from "lucide-react";

/** Every report card for one class, one per printed page. Staff only. */
export default async function ClassReportCardsPage({ params, searchParams }: PageProps<"/exams/[id]/report-cards">) {
  const session = await requirePermission("exams.enterMarks");
  if (!session.schoolId) return null;
  const { id } = await params;
  const sp = await searchParams;
  const schoolId = session.schoolId;
  const classId = typeof sp.class === "string" ? sp.class : null;
  if (!classId) notFound();

  const exam = await prisma.exam.findFirst({ where: { id, schoolId }, include: { subjects: { where: { classId }, select: { subjectId: true } } } });
  const cls = await prisma.schoolClass.findFirst({ where: { id: classId, schoolId } });
  if (!exam || !cls) notFound();

  // Same people who can see the class's results: exam managers, or staff who mark one of its papers.
  const scope = await markingScope(session, schoolId);
  if (!exam.subjects.some((s) => canMarkPaper(scope, classId, s.subjectId)) && !scope?.all) notFound();

  const cards = (await loadReportCards(schoolId, exam.id, classId)) ?? [];

  return (
    <div>
      <ProfileBackLink href={`/exams/${exam.id}?class=${classId}&view=results`} label={`${exam.name} · ${cls.name}`} />
      <PageHeader
        icon={Printer}
        title={`Report cards — ${cls.name}`}
        description={`${exam.name} · ${cards.length} student${cards.length === 1 ? "" : "s"} · each prints on its own page`}
        actions={cards.length ? <PrintButton /> : undefined}
      />
      {cards.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No students" description="There are no active students in this class." />
      ) : (
        <div id="report-cards-print" className="space-y-6">
          {cards.map((c) => (
            <ReportCard key={c.student.id} data={c} />
          ))}
        </div>
      )}
      <ReportCardPrintStyles />
    </div>
  );
}
