import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { ExamForm } from "@/components/exams/exam-form";
import { FileText } from "lucide-react";

export default async function EditExamPage({ params }: PageProps<"/exams/[id]/edit">) {
  const session = await requirePermission("exams.manage");
  if (!session.schoolId) return null;
  const { id } = await params;

  const [exam, academicYears] = await Promise.all([
    prisma.exam.findFirst({ where: { id, schoolId: session.schoolId } }),
    prisma.academicYear.findMany({ where: { schoolId: session.schoolId }, orderBy: [{ isActive: "desc" }, { startDate: "desc" }] }),
  ]);
  if (!exam) notFound();

  return (
    <div>
      <ProfileBackLink href={`/exams/${exam.id}`} label={exam.name} />
      <PageHeader icon={FileText} title="Edit exam" description={exam.name} />
      <ExamForm
        academicYears={academicYears.map((y) => ({ id: y.id, name: y.name }))}
        exam={{
          id: exam.id,
          name: exam.name,
          examType: exam.examType ?? "",
          academicYearId: exam.academicYearId,
          startDate: exam.startDate.toISOString().slice(0, 10),
          endDate: exam.endDate.toISOString().slice(0, 10),
        }}
      />
    </div>
  );
}
