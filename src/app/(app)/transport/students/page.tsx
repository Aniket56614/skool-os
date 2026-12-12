import { Bus, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { schoolToday } from "@/lib/school-day";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { DriverStudentsList, type DriverStudentRow } from "@/components/transport/driver-students-list";

export default async function DriverStudentsPage() {
  const session = await requirePermission("transport.viewOwn");
  if (!session.schoolId || !session.staffId) return <EmptyState icon={Users} title="Driver profile not linked" description="Ask the transport manager to link your login to a driver profile." />;
  const serviceDate = schoolToday();
  const driver = await prisma.driver.findFirst({
    where: { schoolId: session.schoolId, staffId: session.staffId, isActive: true },
    include: {
      route: {
        include: {
          stops: {
            orderBy: { sequence: "asc" },
            include: {
              students: {
                include: {
                  student: {
                    select: {
                      firstName: true,
                      lastName: true,
                      photoUrl: true,
                      emergencyContactName: true,
                      emergencyContactPhone: true,
                      class: { select: { name: true } },
                      section: { select: { name: true } },
                      guardians: { where: { isPrimary: true }, include: { guardian: { select: { firstName: true, lastName: true, phone: true, relation: true } } } },
                    },
                  },
                },
              },
            },
          },
          trips: { where: { serviceDate }, include: { students: { select: { studentTransportId: true, status: true, receivedBy: true } } } },
        },
      },
    },
  });
  const route = driver?.route;
  if (!route) {
    return <EmptyState icon={Bus} title="No route assigned" description="Ask the transport manager to assign your route. Only students assigned to your route will appear here." />;
  }

  const marks = new Map<string, { pickup: string | null; drop: string | null }>();
  for (const trip of route.trips) {
    for (const item of trip.students) {
      if (!item.studentTransportId) continue;
      const entry = marks.get(item.studentTransportId) ?? { pickup: null, drop: null };
      if (trip.direction === "PICKUP") entry.pickup = item.status;
      else entry.drop = item.status;
      marks.set(item.studentTransportId, entry);
    }
  }
  const students: DriverStudentRow[] = route.stops.flatMap((stop) => stop.students.map((assignment) => {
    const guardian = assignment.student.guardians[0]?.guardian;
    return {
      id: assignment.id,
      name: `${assignment.student.firstName} ${assignment.student.lastName}`,
      photoUrl: assignment.student.photoUrl,
      classLabel: `${assignment.student.class.name} ${assignment.student.section.name}`,
      stopName: stop.name,
      pickupTime: stop.pickupTime,
      dropTime: stop.dropTime,
      pickupStatus: marks.get(assignment.id)?.pickup ?? null,
      dropStatus: marks.get(assignment.id)?.drop ?? null,
      contactName: guardian ? `${guardian.relation}: ${guardian.firstName} ${guardian.lastName}` : assignment.student.emergencyContactName,
      contactPhone: guardian?.phone ?? assignment.student.emergencyContactPhone,
    };
  }));

  return (
    <div>
      <PageHeader title="My students" description={`${route.name} · transport details for your assigned students.`} icon={Users} />
      <DriverStudentsList students={students} />
    </div>
  );
}
