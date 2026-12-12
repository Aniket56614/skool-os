import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionPicker } from "@/components/timetable/section-picker";
import { TimetableGrid, type DisplayCell } from "@/components/timetable/timetable-grid";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import { Users, CalendarClock } from "lucide-react";

export default async function TeacherTimetablePage({ searchParams }: PageProps<"/timetable/teacher">) {
  const session = await requirePermission("timetable.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true, currentAcademicYearId: true } });
  const days = (school?.workingDays ?? [1, 2, 3, 4, 5, 6]).map((v) => ({ value: v, label: WEEKDAY_LABELS[v] }));

  let staffList = await prisma.staff.findMany({
    where: { schoolId, employmentStatus: "ACTIVE" },
    orderBy: { firstName: "asc" },
  });

  let lockedStaffId: string | null = null;
  if (session.role === "TEACHER" && session.staffId) {
    lockedStaffId = session.staffId;
    staffList = staffList.filter((s) => s.id === lockedStaffId);
  }

  if (staffList.length === 0) {
    return (
      <div>
        <PageHeader icon={CalendarClock} tone="cyan" title="Teacher Timetable" />
        <EmptyState icon={Users} title="No teachers found" />
      </div>
    );
  }

  const staffId = lockedStaffId ?? (typeof sp.staffId === "string" ? sp.staffId : staffList[0].id);
  const staffMember = staffList.find((s) => s.id === staffId) ?? staffList[0];

  const periods = await prisma.timetablePeriod.findMany({ where: { schoolId }, orderBy: { order: "asc" } });

  const slots = school?.currentAcademicYearId
    ? await prisma.timetableSlot.findMany({
        where: { schoolId, staffId: staffMember.id, academicYearId: school.currentAcademicYearId },
        include: { subject: true, section: { include: { class: true } }, room: true },
      })
    : [];

  const cells: Record<string, DisplayCell> = {};
  for (const s of slots) {
    cells[`${s.dayOfWeek}-${s.periodId}`] = {
      primary: s.subject.name,
      secondary: `${s.section.class.name}-${s.section.name}`,
      tertiary: s.room?.name,
    };
  }

  return (
    <div>
      <PageHeader icon={CalendarClock} tone="cyan" title="Teacher Timetable" description={`${staffMember.firstName} ${staffMember.lastName}`} />

      {!lockedStaffId ? (
        <div className="mb-4">
          <SectionPicker
            options={staffList.map((s) => ({ id: s.id, label: `${s.firstName} ${s.lastName}` }))}
            selectedId={staffMember.id}
            paramKey="staffId"
            placeholder="Select teacher"
          />
        </div>
      ) : null}

      {!school?.currentAcademicYearId ? (
        <p className="text-sm text-muted-foreground">No current academic year set.</p>
      ) : periods.length === 0 ? (
        <EmptyState icon={Users} title="No periods configured" />
      ) : (
        <TimetableGrid sectionId={null} days={days} periods={periods} cells={cells} canManage={false} />
      )}
    </div>
  );
}
