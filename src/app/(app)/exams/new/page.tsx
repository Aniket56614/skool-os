import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { ExamForm } from "@/components/exams/exam-form";
import { FileText } from "lucide-react";

export default async function NewExamPage() {
  const session = await requirePermission("exams.manage");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const [academicYears, classes, subjects, slots, plans] = await Promise.all([
    prisma.academicYear.findMany({ where: { schoolId }, orderBy: [{ isActive: "desc" }, { startDate: "desc" }] }),
    prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" } }),
    prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.timetableSlot.findMany({ where: { schoolId }, select: { subjectId: true, section: { select: { classId: true } } }, distinct: ["sectionId", "subjectId"] }),
    prisma.sectionSubjectPlan.findMany({ where: { schoolId }, select: { subjectId: true, section: { select: { classId: true } } } }),
  ]);

  // What each class actually studies, from its timetable and subject plans — used to pre-tick papers.
  const taught: Record<string, string[]> = {};
  for (const row of [...slots, ...plans]) {
    const list = (taught[row.section.classId] ??= []);
    if (!list.includes(row.subjectId)) list.push(row.subjectId);
  }

  return (
    <div>
      <ProfileBackLink href="/exams" label="All exams" />
      <PageHeader icon={FileText} title="New exam" description="Set it up once — details, classes and subjects. Dates for each paper come next." />
      <ExamForm
        academicYears={academicYears.map((y) => ({ id: y.id, name: y.name }))}
        classes={classes.map((c) => ({ id: c.id, name: c.name }))}
        subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
        taught={taught}
      />
    </div>
  );
}
