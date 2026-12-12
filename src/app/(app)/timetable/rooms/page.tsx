import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionPicker } from "@/components/timetable/section-picker";
import { TimetableGrid, type DisplayCell } from "@/components/timetable/timetable-grid";
import { RoomManager } from "@/components/timetable/room-manager";
import { PeriodManager } from "@/components/timetable/period-manager";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import { DoorOpen, CalendarClock } from "lucide-react";

export default async function RoomsTimetablePage({ searchParams }: PageProps<"/timetable/rooms">) {
  const session = await requirePermission("timetable.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "timetable.manage");

  const [school, rooms, periods] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true, currentAcademicYearId: true } }),
    prisma.room.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.timetablePeriod.findMany({ where: { schoolId }, orderBy: { order: "asc" } }),
  ]);
  const days = (school?.workingDays ?? [1, 2, 3, 4, 5, 6]).map((v) => ({ value: v, label: WEEKDAY_LABELS[v] }));

  const roomId = typeof sp.roomId === "string" ? sp.roomId : rooms[0]?.id;
  const room = rooms.find((r) => r.id === roomId);

  const slots =
    room && school?.currentAcademicYearId
      ? await prisma.timetableSlot.findMany({
          where: { schoolId, roomId: room.id, academicYearId: school.currentAcademicYearId },
          include: { subject: true, section: { include: { class: true } }, staff: true },
        })
      : [];

  const cells: Record<string, DisplayCell> = {};
  for (const s of slots) {
    cells[`${s.dayOfWeek}-${s.periodId}`] = {
      primary: s.subject.name,
      secondary: `${s.section.class.name}-${s.section.name}`,
      tertiary: `${s.staff.firstName} ${s.staff.lastName}`,
    };
  }

  return (
    <div>
      <PageHeader icon={CalendarClock} tone="cyan" title="Rooms & Periods" />

      <Tabs defaultValue="timetable">
        <TabsList>
          <TabsTrigger value="timetable">Room Timetable</TabsTrigger>
          {canManage ? <TabsTrigger value="rooms">Rooms</TabsTrigger> : null}
          {canManage ? <TabsTrigger value="periods">Periods</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="timetable" className="mt-4">
          {rooms.length === 0 ? (
            <EmptyState icon={DoorOpen} title="No rooms configured" description={canManage ? "Add a room to get started." : "Ask an admin to add rooms."} />
          ) : (
            <>
              <div className="mb-4">
                <SectionPicker
                  options={rooms.map((r) => ({ id: r.id, label: r.name }))}
                  selectedId={room?.id ?? ""}
                  paramKey="roomId"
                  placeholder="Select room"
                />
              </div>
              {!school?.currentAcademicYearId ? (
                <p className="text-sm text-muted-foreground">No current academic year set.</p>
              ) : periods.length === 0 ? (
                <EmptyState icon={DoorOpen} title="No periods configured" />
              ) : (
                <TimetableGrid sectionId={null} days={days} periods={periods} cells={cells} canManage={false} />
              )}
            </>
          )}
        </TabsContent>

        {canManage ? (
          <TabsContent value="rooms" className="mt-4">
            <RoomManager rooms={rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity }))} />
          </TabsContent>
        ) : null}

        {canManage ? (
          <TabsContent value="periods" className="mt-4">
            <PeriodManager
              periods={periods.map((p) => ({ id: p.id, name: p.name, order: p.order, startTime: p.startTime, endTime: p.endTime, isBreak: p.isBreak }))}
            />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
