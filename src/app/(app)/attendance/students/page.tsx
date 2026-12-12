import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { SectionDatePicker } from "@/components/attendance/section-date-picker";
import { MarkStudentAttendanceForm } from "@/components/attendance/mark-student-attendance-form";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { CalendarCheck, BarChart3, Upload } from "lucide-react";

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default async function StudentAttendancePage({ searchParams }: PageProps<"/attendance/students">) {
  const session = await requirePermission("attendance.student.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;

  const sectionsWhere =
    session.role === "TEACHER" && session.staffId
      ? { schoolId, classTeacherId: session.staffId }
      : { schoolId };

  const sections = await prisma.section.findMany({
    where: sectionsWhere,
    include: { class: true },
    orderBy: [{ class: { order: "asc" } }, { name: "asc" }],
  });

  const sectionId = typeof sp.sectionId === "string" ? sp.sectionId : sections[0]?.id ?? "";
  const date = typeof sp.date === "string" ? sp.date : todayIso();

  const canMark = roleCan(session, "attendance.student.mark");

  if (sections.length === 0) {
    return (
      <div>
        <PageHeader icon={CalendarCheck} tone="emerald" title="Student Attendance" />
        <EmptyState
          icon={CalendarCheck}
          title={session.role === "TEACHER" ? "You are not assigned as a class teacher" : "No sections found"}
          description={
            session.role === "TEACHER"
              ? "Ask your school admin to assign you as a class teacher to mark attendance."
              : "Set up classes and sections first."
          }
        />
      </div>
    );
  }

  const section = sections.find((s) => s.id === sectionId) ?? sections[0];

  const [students, existingAttendance, school] = await Promise.all([
    prisma.student.findMany({
      where: { schoolId, sectionId: section.id, status: "ACTIVE" },
      orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }],
    }),
    prisma.studentAttendance.findMany({
      where: { schoolId, sectionId: section.id, date: new Date(date) },
    }),
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { teachersCanEditAttendance: true } }),
  ]);

  const existingMap: Record<string, "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE"> = {};
  for (const a of existingAttendance) existingMap[a.studentId] = a.status;

  // A class has one register per day; once saved it opens read-only behind an
  // Edit button. Mirrors markStudentAttendance: teachers lose that button when
  // the school admin has turned teacher edits off.
  // Approved leave pre-fills LEAVE rows, which don't count as taking the register.
  const saved = existingAttendance.some((a) => a.status !== "LEAVE");
  const canEdit = session.role !== "TEACHER" || school.teachersCanEditAttendance;

  return (
    <div>
      <PageHeader icon={CalendarCheck} tone="emerald"
        title="Student Attendance"
        description={`${section.class.name}-${section.name} · ${new Date(date).toLocaleDateString("en-IN", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}`}
        actions={
          <>
            {canMark && session.role !== "TEACHER" ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/attendance/students/import">
                  <Upload className="h-4 w-4" /> Import past
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href="/attendance/students/report">
                <BarChart3 className="h-4 w-4" /> Report
              </Link>
            </Button>
          </>
        }
      />

      <SectionDatePicker
        sections={sections.map((s) => ({ id: s.id, label: `${s.class.name} - ${s.name}` }))}
        selectedSectionId={section.id}
        selectedDate={date}
      />

      {canMark ? (
        <MarkStudentAttendanceForm
          key={`${section.id}:${date}`}
          sectionId={section.id}
          date={date}
          students={students.map((s) => ({
            id: s.id,
            name: `${s.firstName} ${s.lastName}`,
            rollNumber: s.rollNumber,
          }))}
          existing={existingMap}
          saved={saved}
          canEdit={canEdit}
        />
      ) : (
        <p className="text-sm text-muted-foreground">You do not have permission to mark attendance.</p>
      )}
    </div>
  );
}
