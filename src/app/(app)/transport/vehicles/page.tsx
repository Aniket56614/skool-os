import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { lastLocations } from "@/lib/transport/gps";
import { createVehicle, deleteVehicle, updateVehicle } from "@/actions/transport";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { TransportTabs } from "@/components/transport/transport-tabs";
import { ExpiryText } from "@/components/transport/expiry-text";
import { VEHICLE_STATUS_LABELS, VEHICLE_TYPE_LABELS, isoDay, vehicleFields } from "@/components/transport/fields";
import { Bus } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { StatusBadge } from "@/components/shared/status-badge";
import { GpsKeyCard } from "@/components/transport/gps-key-card";
import { appUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

export default async function VehiclesPage() {
  const session = await requirePermission("transport.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "transport.manage");

  const vehicles = await prisma.vehicle.findMany({
    where: { schoolId },
    include: { route: { select: { name: true, _count: { select: { students: true } } } } },
    orderBy: { registrationNumber: "asc" },
  });
  const locations = await lastLocations(vehicles.map((v) => v.id));
  const gpsKey = canManage ? await prisma.school.findUnique({ where: { id: schoolId }, select: { gpsKeyCreatedAt: true } }) : null;
  let gpsEndpoint: string | null = null;
  try {
    gpsEndpoint = `${appUrl()}/api/transport/gps`;
  } catch {
    gpsEndpoint = null;
  }

  return (
    <div>
      <PageHeader
        title="Transport"
        description="Vehicles, drivers, routes and student pickups."
        icon={Bus}
        tone="orange"
        actions={canManage ? <FormDialog title="Add vehicle" mode="add" addLabel="Add vehicle" fields={vehicleFields} initial={{ type: "BUS", status: "ACTIVE" }} action={createVehicle} /> : undefined}
      />
      <TransportTabs active="vehicles" />

      {vehicles.length === 0 ? (
        <EmptyState icon={Bus} title="No vehicles yet" description="Add your buses and vans to start planning routes." />
      ) : (
        <div className="card-surface overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Registration</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Seats</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Insurance</TableHead>
                <TableHead>Fitness</TableHead>
                <TableHead>GPS</TableHead>
                {canManage ? <TableHead className="w-24" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {vehicles.map((v) => {
                const loc = locations.get(v.id);
                return (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium">
                      {v.registrationNumber}
                      {v.makeModel ? <span className="block text-xs font-normal text-muted-foreground">{v.makeModel}</span> : null}
                    </TableCell>
                    <TableCell>{VEHICLE_TYPE_LABELS[v.type]}</TableCell>
                    <TableCell className="text-right tabular-nums">{v.capacity}</TableCell>
                    <TableCell>
                      <StatusBadge status={v.status} label={VEHICLE_STATUS_LABELS[v.status]} />
                    </TableCell>
                    <TableCell>
                      {v.route ? (
                        <>
                          {v.route.name}
                          <span className="block text-xs text-muted-foreground">
                            {v.route._count.students}/{v.capacity} seats used
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Unassigned</span>
                      )}
                    </TableCell>
                    <TableCell><ExpiryText date={v.insuranceExpiry} /></TableCell>
                    <TableCell><ExpiryText date={v.fitnessExpiry} /></TableCell>
                    <TableCell className="text-xs">
                      {!v.gpsDeviceId ? (
                        <span className="text-muted-foreground">Not linked</span>
                      ) : loc ? (
                        <>
                          {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                          <span className="block text-muted-foreground">{formatDistanceToNow(loc.recordedAt, { addSuffix: true })}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Linked, no signal yet</span>
                      )}
                    </TableCell>
                    {canManage ? (
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <FormDialog
                            title={`Edit ${v.registrationNumber}`}
                            mode="edit"
                            fields={vehicleFields}
                            initial={{
                              registrationNumber: v.registrationNumber,
                              type: v.type,
                              makeModel: v.makeModel ?? "",
                              capacity: String(v.capacity),
                              status: v.status,
                              insuranceExpiry: isoDay(v.insuranceExpiry),
                              fitnessExpiry: isoDay(v.fitnessExpiry),
                              gpsDeviceId: v.gpsDeviceId ?? "",
                              notes: v.notes ?? "",
                            }}
                            action={updateVehicle.bind(null, v.id)}
                          />
                          <ConfirmActionButton
                            label="Delete vehicle"
                            confirmMessage={`Delete ${v.registrationNumber}? Its route will be left without a vehicle.`}
                            action={deleteVehicle.bind(null, v.id)}
                          />
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {canManage ? <GpsKeyCard endpoint={gpsEndpoint} createdAt={gpsKey?.gpsKeyCreatedAt?.toISOString() ?? null} /> : null}
    </div>
  );
}
