import { requirePermission } from "@/lib/auth/guard";
import { homeworkFormOptions } from "@/lib/homework-form-options";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { EmptyState } from "@/components/shared/empty-state";
import { HomeworkForm } from "@/components/homework/homework-form";
import { BookOpen, CalendarX2 } from "lucide-react";

export default async function NewHomeworkPage() {
  const session = await requirePermission("homework.manage");
  if (!session.schoolId) return null;

  const { teaching, sections, subjects } = await homeworkFormOptions({ ...session, schoolId: session.schoolId });

  return (
    <div>
      <ProfileBackLink href="/homework" label="All homework" />
      <PageHeader icon={BookOpen} title="New homework" description="Guardians of every student in the section are notified when it's assigned." />
      {sections.length === 0 ? (
        <EmptyState
          icon={CalendarX2}
          title="No classes to set homework for"
          description={
            teaching
              ? "You're not a class teacher and have no periods on this year's timetable yet. Ask your school admin to add you."
              : "Add classes and sections in School setup first."
          }
        />
      ) : (
        <HomeworkForm sections={sections} subjects={subjects} teaching={teaching} />
      )}
    </div>
  );
}
