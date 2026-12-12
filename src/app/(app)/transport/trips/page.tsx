import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { schoolToday } from "@/lib/school-day";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { DriverTripConsole } from "@/components/transport/driver-trip-console";
import { Bus, History } from "lucide-react";

export default async function DriverTripsPage() {
  const session = await requirePermission("transport.viewOwn");
  if (!session.schoolId || !session.staffId) {
    return <EmptyState icon={Bus} title="Driver profile not linked" description="Ask the transport manager to link your login to a driver profile." />;
  }
  const serviceDate = schoolToday();
  const driver = await prisma.driver.findFirst({
    where: { schoolId: session.schoolId, staffId: session.staffId, isActive: true },
    include: {
      route: {
        include: {
          vehicle: true,
          stops: {
            orderBy: { sequence: "asc" },
            include: {
              students: {
                include: {
                  student: { select: { firstName: true, lastName: true, class: { select: { name: true } }, section: { select: { name: true } } } },
                },
              },
            },
          },
        },
      },
    },
  });
  const route = driver?.route;
  if (!driver || !route || !route.vehicle) {
    return (
      <div>
        <PageHeader title="Today's trips" description="Your daily pickup and drop-off work." icon={Bus} />
        <EmptyState icon={Bus} title="Route or vehicle not assigned" description="Ask the transport manager to assign an active route and vehicle before starting a trip." />
      </div>
    );
  }

  const [trips, inspection] = await Promise.all([
    prisma.transportTrip.findMany({
      where: { schoolId: session.schoolId, driverId: driver.id, serviceDate },
      include: { students: { select: { studentTransportId: true, status: true, receivedBy: true } } },
      orderBy: { startedAt: "asc" },
    }),
    prisma.driverDailyInspection.findUnique({
      where: { driverId_vehicleId_serviceDate: { driverId: driver.id, vehicleId: route.vehicle.id, serviceDate } },
      select: { checks: true, issueNotes: true, checkedAt: true },
    }),
  ]);

  const attendance = new Map<string, { PICKUP: string | null; DROP: string | null; pickupReceiver: string | null; dropReceiver: string | null }>();
  for (const trip of trips) {
    for (const mark of trip.students) {
      if (!mark.studentTransportId) continue;
      const state = attendance.get(mark.studentTransportId) ?? { PICKUP: null, DROP: null, pickupReceiver: null, dropReceiver: null };
      if (trip.direction === "PICKUP") state.PICKUP = mark.status;
      else {
        state.DROP = mark.status;
        state.dropReceiver = mark.receivedBy;
      }
      attendance.set(mark.studentTransportId, state);
    }
  }

  const stops = route.stops.map((stop) => ({
    id: stop.id,
    sequence: stop.sequence,
    name: stop.name,
    address: stop.address,
    pickupTime: stop.pickupTime,
    dropTime: stop.dropTime,
    students: stop.students.map((assignment) => {
      const state = attendance.get(assignment.id);
      return {
        id: assignment.id,
        firstName: assignment.student.firstName,
        lastName: assignment.student.lastName,
        className: assignment.student.class.name,
        sectionName: assignment.student.section.name,
        statusByDirection: { PICKUP: state?.PICKUP ?? null, DROP: state?.DROP ?? null },
        receivedByByDirection: { PICKUP: null, DROP: state?.dropReceiver ?? null },
      };
    }),
  }));

  return (
    <div>
      <PageHeader
        title="Today's trips"
        description="Complete the vehicle check, then record students at each stop."
        icon={Bus}
        actions={<Button asChild variant="outline" size="sm"><Link href="/transport/history"><History className="size-4" />Trip history</Link></Button>}
      />
      <DriverTripConsole
        routeName={route.name}
        vehicleNumber={route.vehicle.registrationNumber}
        stops={stops}
        trips={trips.map((trip) => ({ ...trip, startedAt: trip.startedAt.toISOString(), completedAt: trip.completedAt?.toISOString() ?? null }))}
        savedChecks={inspection?.checks && typeof inspection.checks === "object" && !Array.isArray(inspection.checks) ? inspection.checks as Record<string, boolean> : null}
        savedIssueNotes={inspection?.issueNotes ?? ""}
        savedCheckedAt={inspection?.checkedAt.toISOString() ?? null}
        inspectionLocked={trips.some((trip) => trip.status === "IN_PROGRESS" || trip.status === "DELAYED")}
      />
    </div>
  );
}
