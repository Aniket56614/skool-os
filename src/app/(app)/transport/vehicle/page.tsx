import Link from "next/link";
import { Bus, CalendarClock, IdCard, MapPinned, Wrench } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { lastLocations } from "@/lib/transport/gps";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { ExpiryText } from "@/components/transport/expiry-text";
import { VEHICLE_STATUS_LABELS, VEHICLE_TYPE_LABELS } from "@/components/transport/fields";
import { Button } from "@/components/ui/button";

function isRecent(recordedAt: Date) {
  return Date.now() - recordedAt.getTime() < 15 * 60_000;
}

export default async function DriverVehiclePage() {
  const session = await requirePermission("transport.viewOwn");
  const driver = session.schoolId && session.staffId
    ? await prisma.driver.findFirst({
        where: { schoolId: session.schoolId, staffId: session.staffId, isActive: true },
        include: { route: { include: { vehicle: true } } },
      })
    : null;
  if (!driver?.route?.vehicle) return <EmptyState icon={Bus} title="No vehicle assigned" description="Ask the transport manager to assign a vehicle to your route." />;

  const vehicle = driver.route.vehicle;
  const location = vehicle.gpsDeviceId ? (await lastLocations([vehicle.id])).get(vehicle.id) ?? null : null;
  const locationIsRecent = location ? isRecent(location.recordedAt) : false;
  const coordinates = location ? `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}` : null;

  return (
    <div>
      <PageHeader title="My vehicle" description="Vehicle information and safety documents for your assigned route." icon={Bus} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
        <div className="space-y-4">
          <Panel title={vehicle.registrationNumber} description={`${VEHICLE_TYPE_LABELS[vehicle.type] ?? vehicle.type}${vehicle.makeModel ? ` · ${vehicle.makeModel}` : ""}`} icon={Bus} action={<StatusBadge status={vehicle.status} label={VEHICLE_STATUS_LABELS[vehicle.status] ?? vehicle.status} />}>
            <dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <div><dt className="text-label">Assigned route</dt><dd className="mt-1 font-medium">{driver.route.name}</dd></div>
              <div><dt className="text-label">Seating capacity</dt><dd className="mt-1 font-medium tabular-nums">{vehicle.capacity} seats</dd></div>
              <div><dt className="text-label">Driver</dt><dd className="mt-1 font-medium">{driver.name}</dd></div>
              <div><dt className="text-label">Service schedule</dt><dd className="mt-1 text-sm text-muted-foreground">No service records are tracked yet.</dd></div>
            </dl>
          </Panel>

          <Panel title="Compliance documents" description="Ask your transport manager about any expired or missing documents." icon={IdCard}>
            <dl className="divide-y">
              <div className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0"><dt>Driving licence</dt><dd><ExpiryText date={driver.licenseExpiry} /></dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-3"><dt>Vehicle insurance</dt><dd><ExpiryText date={vehicle.insuranceExpiry} /></dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-3 last:pb-0"><dt>Fitness certificate</dt><dd><ExpiryText date={vehicle.fitnessExpiry} /></dd></div>
            </dl>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="Vehicle location" description="Latest position received from the vehicle's GPS tracker." icon={MapPinned}>
            {location && coordinates ? (
              <div>
                <p className="text-sm font-medium">{coordinates}</p>
                <p className="mt-1 text-sm text-muted-foreground">Updated {location.recordedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusBadge status={locationIsRecent ? "ACTIVE" : "INACTIVE"} label={locationIsRecent ? "Live update" : "Location may be old"} />
                  {location.speedKph !== null ? <span className="text-sm text-muted-foreground">{Math.round(location.speedKph)} km/h</span> : null}
                </div>
                <Button asChild variant="outline" size="sm" className="mt-4"><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`} target="_blank" rel="noreferrer">Open in Maps<MapPinned className="size-4" /></a></Button>
              </div>
            ) : <p className="text-sm text-muted-foreground">No GPS location has been received for this vehicle.</p>}
          </Panel>
          <Panel title="Before each trip" description="Complete the daily safety checklist on the Trips page before driving." icon={Wrench}>
            <Button asChild><Link href="/transport/trips"><CalendarClock className="size-4" />Open today&apos;s checklist</Link></Button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
