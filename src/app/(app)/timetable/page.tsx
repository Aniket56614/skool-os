import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionPicker } from "@/components/timetable/section-picker";
import { TimetableGrid } from "@/components/timetable/timetable-grid";
import { TimetableEditor } from "@/components/timetable/timetable-editor";
import type { SlotCell } from "@/components/timetable/timetable-slot-dialog";
import { Button } from "@/components/ui/button";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import { CalendarClock, Users, DoorOpen, BarChart3, Upload, Download } from "lucide-react";

export default async function TimetablePage({ searchParams }: PageProps<"/timetable">) {
  const session = await requirePermission("timetable.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "timetable.manage");

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true, currentAcademicYearId: true } });
  const days = (school?.workingDays ?? [1, 2, 3, 4, 5, 6]).map((v) => ({ value: v, label: WEEKDAY_LABELS[v] }));

  let sections = await prisma.section.findMany({
    where: { schoolId },
    include: { class: true },
    orderBy: [{ class: { order: "asc" } }, { name: "asc" }],
  });

  let lockedSectionId: string | null = null;
  if (session.role === "STUDENT") {
    const student = await prisma.student.findFirst({ where: { userId: session.userId, schoolId }, select: { sectionId: true } });
    lockedSectionId = student?.sectionId ?? null;
    sections = sections.filter((s) => s.id === lockedSectionId);
  }

  if (sections.length === 0) {
    return (
      <div>
        <PageHeader icon={CalendarClock} tone="cyan" title="Timetable" />
        <EmptyState icon={CalendarClock} title="No sections found" description="Set up classes and sections first." />
      </div>
    );
  }

  const sectionId = lockedSectionId ?? (typeof sp.sectionId === "string" ? sp.sectionId : sections[0].id);
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];

  const periods = await prisma.timetablePeriod.findMany({ where: { schoolId }, orderBy: { order: "asc" } });

  const slots = school?.currentAcademicYearId
    ? await prisma.timetableSlot.findMany({
        where: { schoolId, sectionId: section.id, academicYearId: school.currentAcademicYearId },
        include: { subject: true, staff: true, room: true },
      })
    : [];

  const cells: Record<string, SlotCell> = {};
  for (const s of slots) {
    cells[`${s.dayOfWeek}-${s.periodId}`] = {
      subjectId: s.subjectId,
      subjectName: s.subject.name,
      staffId: s.staffId,
      staffName: `${s.staff.firstName} ${s.staff.lastName}`,
      roomId: s.roomId,
      roomName: s.room?.name ?? null,
    };
  }

  const yearId = school?.currentAcademicYearId;
  const [subjects, staff, rooms, plan, otherSlots] = canManage
    ? await Promise.all([
        prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
        prisma.staff.findMany({
          // Teaching staff, plus whoever already takes a period here so a saved slot still shows.
          where: { schoolId, employmentStatus: "ACTIVE", OR: [teachingStaffWhere, { id: { in: slots.map((s) => s.staffId) } }] },
          include: { subjects: { select: { subjectId: true } } },
          orderBy: { firstName: "asc" },
        }),
        prisma.room.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
        yearId
          ? prisma.sectionSubjectPlan.findMany({ where: { sectionId: section.id, academicYearId: yearId }, include: { subject: true }, orderBy: { subject: { name: "asc" } } })
          : [],
        // Other sections' periods, so the editor can show when a teacher is busy elsewhere.
        yearId
          ? prisma.timetableSlot.findMany({
              where: { schoolId, academicYearId: yearId, sectionId: { not: section.id } },
              select: { staffId: true, dayOfWeek: true, periodId: true, section: { select: { name: true, class: { select: { name: true } } } } },
            })
          : [],
      ])
    : [[], [], [], [], []];

  const busy: Record<string, string> = {};
  for (const s of otherSlots) busy[`${s.staffId}|${s.dayOfWeek}|${s.periodId}`] = `${s.section.class.name}-${s.section.name}`;

  return (
    <div>
      <PageHeader icon={CalendarClock} tone="cyan"
        title="Timetable"
        description={`${section.class.name}-${section.name}`}
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href="/timetable/import">
                  <Upload className="h-4 w-4" /> Import
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/api/timetable/export">
                  <Download className="h-4 w-4" /> Export
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/timetable/teacher">
                  <Users className="h-4 w-4" /> Teacher View
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/timetable/load">
                  <BarChart3 className="h-4 w-4" /> Teacher Load
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/timetable/rooms">
                  <DoorOpen className="h-4 w-4" /> Rooms &amp; Periods
                </Link>
              </Button>
            </div>
          ) : undefined
        }
      />

      {!lockedSectionId ? (
        <div className="mb-4">
          <SectionPicker options={sections.map((s) => ({ id: s.id, label: `${s.class.name} - ${s.name}` }))} selectedId={section.id} />
        </div>
      ) : null}

      {!school?.currentAcademicYearId ? (
        <p className="mb-4 text-sm text-muted-foreground">
          Set a current academic year in School Setup to {canManage ? "build" : "view"} the timetable.
        </p>
      ) : periods.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No periods configured" description="Set up the daily period structure first." />
      ) : canManage ? (
        <TimetableEditor
          sectionId={section.id}
          sectionLabel={`${section.class.name}-${section.name}`}
          sections={sections.filter((s) => s.id !== section.id).map((s) => ({ id: s.id, label: `${s.class.name} - ${s.name}` }))}
          days={days}
          periods={periods}
          cells={cells}
          subjects={subjects.map((s) => ({ id: s.id, label: s.name }))}
          staff={staff.map((s) => ({
            id: s.id,
            label: `${s.firstName} ${s.lastName}`,
            subjectIds: s.subjects.map((x) => x.subjectId),
          }))}
          rooms={rooms.map((r) => ({ id: r.id, label: r.name }))}
          plan={plan.map((p) => ({ subjectId: p.subjectId, staffId: p.staffId, periodsPerWeek: p.periodsPerWeek }))}
          busy={busy}
        />
      ) : (
        <TimetableGrid sectionId={null} days={days} periods={periods} cells={cells} canManage={false} />
      )}
    </div>
  );
}
