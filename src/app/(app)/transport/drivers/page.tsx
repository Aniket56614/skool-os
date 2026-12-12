import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { createDriver, deleteDriver, updateDriver } from "@/actions/transport";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { TransportTabs } from "@/components/transport/transport-tabs";
import { ExpiryText } from "@/components/transport/expiry-text";
import { driverFields, isoDay } from "@/components/transport/fields";
import { Bus, UserRound } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { PhoneText } from "@/components/shared/phone-text";

export const dynamic = "force-dynamic";

export default async function DriversPage() {
  const session = await requirePermission("transport.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "transport.manage");

  const [drivers, driverLogins] = await Promise.all([
    prisma.driver.findMany({
      where: { schoolId },
      include: { route: { select: { name: true } }, staff: { select: { firstName: true, lastName: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE", user: { role: "DRIVER" } },
      select: { id: true, firstName: true, lastName: true, employeeId: true, driverProfile: { select: { id: true } } },
    }),
  ]);

  // A login can be linked to one driver only, so offer free ones (plus the driver's own when editing).
  const loginOptions = (ownStaffId?: string | null) =>
    driverLogins
      .filter((s) => !s.driverProfile || s.id === ownStaffId)
      .map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName} (${s.employeeId})` }));

  return (
    <div>
      <PageHeader
        title="Transport"
        description="Vehicles, drivers, routes and student pickups."
        icon={Bus}
        tone="orange"
        actions={canManage ? <FormDialog title="Add driver" mode="add" addLabel="Add driver" fields={driverFields(loginOptions())} initial={{ isActive: "true" }} action={createDriver} /> : undefined}
      />
      <TransportTabs active="drivers" />

      {drivers.length === 0 ? (
        <EmptyState icon={UserRound} title="No drivers yet" description="Add your drivers, then assign them to routes." />
      ) : (
        <div className="card-surface overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Driver</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Licence</TableHead>
                <TableHead>Licence expiry</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Login</TableHead>
                <TableHead>Status</TableHead>
                {canManage ? <TableHead className="w-24" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {drivers.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">{d.name}</TableCell>
                  <TableCell>
                    <PhoneText phone={d.phone} />
                  </TableCell>
                  <TableCell>{d.licenseNumber}</TableCell>
                  <TableCell><ExpiryText date={d.licenseExpiry} /></TableCell>
                  <TableCell>{d.route?.name ?? <span className="text-muted-foreground">Unassigned</span>}</TableCell>
                  <TableCell>{d.staff ? `${d.staff.firstName} ${d.staff.lastName}` : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>
                    <StatusBadge status={d.isActive ? "ACTIVE" : "INACTIVE"} label={d.isActive ? "Active" : "Inactive"} />
                  </TableCell>
                  {canManage ? (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <FormDialog
                          title={`Edit ${d.name}`}
                          mode="edit"
                          fields={driverFields(loginOptions(d.staffId))}
                          initial={{
                            name: d.name,
                            phone: d.phone,
                            licenseNumber: d.licenseNumber,
                            licenseExpiry: isoDay(d.licenseExpiry),
                            staffId: d.staffId ?? "",
                            isActive: String(d.isActive),
                          }}
                          action={updateDriver.bind(null, d.id)}
                        />
                        <ConfirmActionButton
                          label="Delete driver"
                          confirmMessage={`Delete ${d.name}? Their route will be left without a driver.`}
                          action={deleteDriver.bind(null, d.id)}
                        />
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
