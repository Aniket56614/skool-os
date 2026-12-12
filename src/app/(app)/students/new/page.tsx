import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { StudentForm } from "@/components/students/student-form";
import { EmptyState } from "@/components/shared/empty-state";
import { Building2, GraduationCap } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default async function NewStudentPage() {
  const session = await requirePermission("students.manage");
  if (!session.schoolId) return null;

  const [classes, sections, houses] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, orderBy: { order: "asc" } }),
    prisma.section.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
    prisma.house.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
  ]);

  if (classes.length === 0 || sections.length === 0) {
    return (
      <div>
        <PageHeader icon={GraduationCap} tone="blue" title="Add Student" />
        <EmptyState
          icon={Building2}
          title="Set up classes & sections first"
          description="Before admitting students, add at least one class and section in School Setup."
          action={
            <Button asChild size="sm">
              <Link href="/school-setup">Go to School Setup</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader icon={GraduationCap} tone="blue" title="Add Student" description="Enter the student's details to admit them." />
      <StudentForm
        classes={classes.map((c) => ({ id: c.id, name: c.name }))}
        sections={sections.map((s) => ({ id: s.id, name: s.name, classId: s.classId }))}
        houses={houses.map((h) => ({ id: h.id, name: h.name }))}
      />
    </div>
  );
}
