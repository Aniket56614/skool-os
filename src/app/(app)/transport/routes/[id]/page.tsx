import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import {
  addStop,
  assignStudentToRoute,
  deleteRoute,
  deleteStop,
  removeStudentFromRoute,
  updateRoute,
  updateStop,
} from "@/actions/transport";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { AssignStudentForm } from "@/components/transport/assign-student-form";
import { routeFields, stopFields } from "@/components/transport/fields";
import { ArrowLeft, Download, Route as RouteIcon } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatIndianPhone } from "@/lib/validations/common";

export const dynamic = "force-dynamic";

export default async function RouteDetailPage({
  params,
}: PageProps<"/transport/routes/[id]">) {
  const session = await requirePermission("transport.view");
  const { id } = await params;
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "transport.manage");

  const route = await prisma.transportRoute.findFirst({
    where: { id, schoolId },
    include: {
      vehicle: true,
      driver: true,
      stops: {
        orderBy: { sequence: "asc" },
        include: { _count: { select: { students: true } } },
      },
      students: {
        include: {
          student: { include: { class: true, section: true } },
          stop: true,
        },
        orderBy: { stop: { sequence: "asc" } },
      },
    },
  });
  if (!route) notFound();

  const [freeVehicles, freeDrivers] = await Promise.all([
    prisma.vehicle.findMany({
      where: {
        schoolId,
        status: "ACTIVE",
        OR: [{ route: null }, { id: route.vehicleId ?? "none" }],
      },
      orderBy: { registrationNumber: "asc" },
    }),
    prisma.driver.findMany({
      where: {
        schoolId,
        isActive: true,
        OR: [{ route: null }, { id: route.driverId ?? "none" }],
      },
      orderBy: { name: "asc" },
    }),
  ]);
  const vehicleOptions = freeVehicles.map((v) => ({
    value: v.id,
    label: `${v.registrationNumber} (${v.capacity} seats)`,
  }));
  const driverOptions = freeDrivers.map((d) => ({
    value: d.id,
    label: d.name,
  }));

  const nextSequence = (route.stops.at(-1)?.sequence ?? 0) + 1;
  const capacity = route.vehicle?.capacity ?? null;

  return (
    <div>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/transport">
            <ArrowLeft className="h-4 w-4" /> All routes
          </Link>
        </Button>
      </div>

      <PageHeader
        title={route.name}
        description={
          route.description ?? "Route details, stops and assigned students."
        }
        icon={RouteIcon}
        tone="orange"
        actions={
          <div className="flex flex-wrap items-center gap-1">
            <Button asChild variant="outline" size="sm">
              <a href={`/api/transport/students?routeId=${route.id}`}>
                <Download className="h-4 w-4" /> Export students
              </a>
            </Button>
            {canManage ? (
              <>
                <FormDialog
                  title={`Edit ${route.name}`}
                  mode="edit"
                  fields={routeFields(vehicleOptions, driverOptions)}
                  initial={{
                    name: route.name,
                    description: route.description ?? "",
                    attendantName: route.attendantName ?? "",
                    vehicleId: route.vehicleId ?? "",
                    driverId: route.driverId ?? "",
                    isActive: String(route.isActive),
                  }}
                  action={updateRoute.bind(null, route.id)}
                />
                <ConfirmActionButton
                  label="Delete route"
                  confirmMessage={`Delete "${route.name}" along with its ${route.stops.length} stop(s) and ${route.students.length} student assignment(s)?`}
                  action={deleteRoute.bind(null, route.id)}
                  redirectTo="/transport"
                />
              </>
            ) : null}
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Status",
            value: (
              <StatusBadge
                status={route.isActive ? "ACTIVE" : "INACTIVE"}
                label={route.isActive ? "Active" : "Inactive"}
              />
            ),
          },
          {
            label: "Vehicle",
            value: route.vehicle
              ? `${route.vehicle.registrationNumber} · ${route.vehicle.capacity} seats`
              : "Not assigned",
          },
          {
            label: "Driver",
            value: route.driver
              ? `${route.driver.name} · ${formatIndianPhone(route.driver.phone)}`
              : "Not assigned",
          },
          {
            label: "Students",
            value: capacity
              ? `${route.students.length} of ${capacity} seats`
              : String(route.students.length),
          },
        ].map((item) => (
          <div key={item.label} className="card-surface p-4">
            <p className="text-xs text-muted-foreground">{item.label}</p>
            <div className="mt-1 text-sm font-medium">{item.value}</div>
          </div>
        ))}
      </div>
      {route.attendantName ? (
        <p className="mb-6 -mt-3 text-sm text-muted-foreground">
          Attendant: {route.attendantName}
        </p>
      ) : null}

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-lg font-semibold">Stops</h2>
          {canManage ? (
            <FormDialog
              title="Add stop"
              mode="add"
              addLabel="Add stop"
              fields={stopFields}
              initial={{ sequence: String(nextSequence) }}
              action={addStop.bind(null, route.id)}
            />
          ) : null}
        </div>
        {route.stops.length === 0 ? (
          <p className="text-sm text-muted-foreground">No stops yet.</p>
        ) : (
          <div className="card-surface overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>Stop</TableHead>
                  <TableHead>Pickup</TableHead>
                  <TableHead>Drop</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  {canManage ? <TableHead className="w-24" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {route.stops.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="tabular-nums">{s.sequence}</TableCell>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell>{s.pickupTime ?? "—"}</TableCell>
                    <TableCell>{s.dropTime ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {s.address ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {s._count.students}
                    </TableCell>
                    {canManage ? (
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <FormDialog
                            title={`Edit stop — ${s.name}`}
                            mode="edit"
                            fields={stopFields}
                            initial={{
                              name: s.name,
                              sequence: String(s.sequence),
                              pickupTime: s.pickupTime ?? "",
                              dropTime: s.dropTime ?? "",
                              address: s.address ?? "",
                              latitude: s.latitude?.toString() ?? "",
                              longitude: s.longitude?.toString() ?? "",
                            }}
                            action={updateStop.bind(null, s.id)}
                          />
                          <ConfirmActionButton
                            label="Delete stop"
                            confirmMessage={`Delete stop "${s.name}"?`}
                            action={deleteStop.bind(null, s.id)}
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
      </section>

      <section>
        <h2 className="mb-3 font-heading text-lg font-semibold">Students</h2>
        {canManage ? (
          <div className="card-surface mb-3 p-4">
            <AssignStudentForm
              stops={route.stops.map((s) => ({
                value: s.id,
                label: `${s.sequence}. ${s.name}`,
              }))}
              action={assignStudentToRoute.bind(null, route.id)}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Assigning a student who already rides another route moves them to
              this one.
            </p>
          </div>
        ) : null}
        {route.students.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No students assigned yet.
          </p>
        ) : (
          <div className="card-surface overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Adm. No.</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Stop</TableHead>
                  {canManage ? <TableHead className="w-12" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {route.students.map((st) => (
                  <TableRow key={st.id}>
                    <TableCell className="font-medium">
                      {st.student.firstName} {st.student.lastName}
                    </TableCell>
                    <TableCell>{st.student.admissionNumber}</TableCell>
                    <TableCell>
                      {st.student.class.name} {st.student.section.name}
                    </TableCell>
                    <TableCell>
                      {st.stop.sequence}. {st.stop.name}
                    </TableCell>
                    {canManage ? (
                      <TableCell>
                        <ConfirmActionButton
                          label="Remove from route"
                          confirmMessage={`Remove ${st.student.firstName} ${st.student.lastName} from this route?`}
                          action={removeStudentFromRoute.bind(null, st.id)}
                        />
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
