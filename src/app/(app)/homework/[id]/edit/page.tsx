import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { dateKey } from "@/lib/homework";
import { homeworkFormOptions } from "@/lib/homework-form-options";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { HomeworkForm } from "@/components/homework/homework-form";
import { BookOpen } from "lucide-react";

export default async function EditHomeworkPage({ params }: PageProps<"/homework/[id]/edit">) {
  const session = await requirePermission("homework.manage");
  if (!session.schoolId) return null;
  const { id } = await params;
  const schoolId = session.schoolId;

  const homework = await prisma.homework.findFirst({ where: { id, schoolId } });
  if (!homework || (session.role === "TEACHER" && homework.createdById !== session.userId)) notFound();

  const [{ teaching, sections, subjects }, handedIn] = await Promise.all([
    homeworkFormOptions({ ...session, schoolId }, { sectionId: homework.sectionId, subjectId: homework.subjectId }),
    prisma.homeworkSubmission.count({ where: { homeworkId: homework.id } }),
  ]);

  return (
    <div>
      <ProfileBackLink href={`/homework/${homework.id}`} label={homework.title} />
      <PageHeader icon={BookOpen} title="Edit homework" description={homework.title} />
      <HomeworkForm
        sections={sections}
        subjects={subjects}
        teaching={teaching}
        sectionLocked={handedIn > 0}
        homework={{
          id: homework.id,
          sectionId: homework.sectionId,
          subjectId: homework.subjectId,
          title: homework.title,
          instructions: homework.instructions ?? "",
          dueDate: dateKey(homework.dueDate),
        }}
      />
    </div>
  );
}
