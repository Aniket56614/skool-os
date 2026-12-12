import { Bus, History } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default async function DriverTripHistoryPage() {
  const session = await requirePermission("transport.viewOwn");
  if (!session.schoolId || !session.staffId) return <EmptyState icon={History} title="Driver profile not linked" description="Ask the transport manager to link your login to a driver profile." />;
  const driver = await prisma.driver.findFirst({ where: { schoolId: session.schoolId, staffId: session.staffId }, select: { id: true } });
  const trips = driver
    ? await prisma.transportTrip.findMany({
        where: { schoolId: session.schoolId, driverId: driver.id },
        include: { route: { select: { name: true } }, vehicle: { select: { registrationNumber: true } }, students: { select: { status: true } } },
        orderBy: [{ serviceDate: "desc" }, { startedAt: "desc" }],
        take: 40,
      })
    : [];

  return (
    <div>
      <PageHeader title="Trip history" description="Your previous pickup and drop-off trips." icon={History} />
      {trips.length === 0 ? <EmptyState icon={Bus} title="No trips recorded yet" description="Completed trips will appear here." /> : (
        <div className="card-surface overflow-hidden">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Trip</TableHead><TableHead>Route</TableHead><TableHead>Vehicle</TableHead><TableHead>Students recorded</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {trips.map((trip) => (
                <TableRow key={trip.id}>
                  <TableCell>{trip.serviceDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</TableCell>
                  <TableCell>{trip.direction === "PICKUP" ? "Morning pickup" : "Afternoon drop-off"}</TableCell>
                  <TableCell className="font-medium">{trip.route.name}</TableCell>
                  <TableCell>{trip.vehicle.registrationNumber}</TableCell>
                  <TableCell className="tabular-nums">{trip.students.length}</TableCell>
                  <TableCell><StatusBadge status={trip.status} label={trip.status === "IN_PROGRESS" ? "In progress" : trip.status === "CANCELLED" ? "Cancelled" : trip.status === "DELAYED" ? "Delayed" : "Completed"} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
