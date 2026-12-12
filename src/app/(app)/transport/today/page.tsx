import { Bus, Route as RouteIcon } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { schoolToday } from "@/lib/school-day";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TransportTabs } from "@/components/transport/transport-tabs";
import { VEHICLE_CHECKS } from "@/lib/transport/driver-ops-shared";

export const dynamic = "force-dynamic";

const TRIP_LABELS: Record<string, string> = { IN_PROGRESS: "On route", DELAYED: "Delayed", COMPLETED: "Completed", CANCELLED: "Cancelled" };

type TripSummary = {
  status: string;
  currentStopSequence: number;
  delayReason: string | null;
  students: { status: string }[];
};

function TripCell({ trip, stops, total, done }: { trip: TripSummary | undefined; stops: { sequence: number; name: string }[]; total: number; done: string }) {
  if (!trip) return <span className="text-sm text-muted-foreground">Not started</span>;
  const stop = stops.find((s) => s.sequence === trip.currentStopSequence);
  const boarded = trip.students.filter((s) => s.status === done).length;
  return (
    <div className="space-y-1">
      <StatusBadge status={trip.status} label={TRIP_LABELS[trip.status] ?? trip.status} />
      <p className="text-xs text-muted-foreground tabular-nums">
        {boarded} of {total} {done === "PICKED_UP" ? "on board" : "dropped"}
        {trip.status === "IN_PROGRESS" || trip.status === "DELAYED" ? ` · at ${stop?.name ?? "—"}` : ""}
      </p>
      {trip.delayReason ? <p className="text-xs text-muted-foreground">{trip.delayReason}</p> : null}
    </div>
  );
}

export default async function TransportTodayPage() {
  const session = await requirePermission("transport.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const serviceDate = schoolToday();

  const routes = await prisma.transportRoute.findMany({
    where: { schoolId, isActive: true },
    include: {
      driver: { select: { id: true, name: true, inspections: { where: { serviceDate }, select: { checks: true, issueNotes: true } } } },
      vehicle: { select: { registrationNumber: true } },
      stops: { orderBy: { sequence: "asc" }, select: { sequence: true, name: true } },
      trips: { where: { serviceDate }, select: { direction: true, status: true, currentStopSequence: true, delayReason: true, students: { select: { status: true } } } },
      _count: { select: { students: true } },
    },
    orderBy: { name: "asc" },
  });

  return (
    <div>
      <AutoRefresh />
      <PageHeader title="Transport" description="Today's pickups, drop-offs and vehicle checks across every route." icon={Bus} tone="orange" />
      <TransportTabs active="today" />
      {routes.length === 0 ? (
        <EmptyState icon={RouteIcon} title="No active routes" description="Create a route and assign a driver to see today's trips here." />
      ) : (
        <div className="card-surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Route</TableHead>
                <TableHead>Vehicle check</TableHead>
                <TableHead>Morning pickup</TableHead>
                <TableHead>Afternoon drop-off</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {routes.map((route) => {
                const inspection = route.driver?.inspections[0];
                const checks = inspection?.checks as Record<string, unknown> | undefined;
                const failed = checks ? VEHICLE_CHECKS.filter(({ key }) => checks[key] === false) : [];
                return (
                  <TableRow key={route.id}>
                    <TableCell>
                      <p className="font-medium">{route.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {route.driver?.name ?? "No driver"} · {route.vehicle?.registrationNumber ?? "No vehicle"} · {route._count.students} students
                      </p>
                    </TableCell>
                    <TableCell>
                      {!route.driver ? (
                        <span className="text-sm text-muted-foreground">—</span>
                      ) : !inspection ? (
                        <span className="text-sm text-muted-foreground">Not done yet</span>
                      ) : failed.length === 0 ? (
                        <StatusBadge status="COMPLETED" label="All OK" />
                      ) : (
                        <div className="space-y-1">
                          <StatusBadge status="REJECTED" label={`${failed.length} issue${failed.length === 1 ? "" : "s"}`} />
                          <p className="text-xs text-muted-foreground">{failed.map((f) => f.label).join(", ")}</p>
                          {inspection.issueNotes ? <p className="text-xs text-muted-foreground">“{inspection.issueNotes}”</p> : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <TripCell trip={route.trips.find((t) => t.direction === "PICKUP")} stops={route.stops} total={route._count.students} done="PICKED_UP" />
                    </TableCell>
                    <TableCell>
                      <TripCell trip={route.trips.find((t) => t.direction === "DROP")} stops={route.stops} total={route._count.students} done="DROPPED" />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
