"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import {
  assignStudentSchema,
  driverSchema,
  routeSchema,
  stopSchema,
  vehicleSchema,
  type FormValues,
} from "@/lib/validations/transport";
import { revalidatePath } from "next/cache";
import { personLabel, recordAudit } from "@/lib/audit";
import { roleCan } from "@/lib/rbac";
import { schoolToday } from "@/lib/school-day";
import { generateGpsKey } from "@/lib/transport/gps";
import type { ActionResult } from "./auth";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const dateOrNull = (v: string | undefined) => (v ? new Date(`${v}T00:00:00.000Z`) : null);
const numberOrNull = (v: string | undefined) => (v ? Number(v) : null);

function revalidateTransport(routeId?: string) {
  revalidatePath("/transport");
  revalidatePath("/transport/vehicles");
  revalidatePath("/transport/drivers");
  if (routeId) revalidatePath(`/transport/routes/${routeId}`);
}

/** Turns a unique-constraint failure into a message the user can act on. */
function friendlyDbError(err: unknown, messages: Record<string, string>): ActionResult {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    const target = String(err.meta?.target ?? "");
    for (const [needle, message] of Object.entries(messages)) {
      if (target.includes(needle)) return { error: message };
    }
    return { error: "That value is already in use." };
  }
  throw err;
}


// ---------------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------------

function vehicleData(d: ReturnType<typeof vehicleSchema.parse>) {
  return {
    registrationNumber: d.registrationNumber.toUpperCase(),
    type: d.type,
    makeModel: blank(d.makeModel),
    capacity: d.capacity,
    status: d.status,
    insuranceExpiry: dateOrNull(d.insuranceExpiry),
    fitnessExpiry: dateOrNull(d.fitnessExpiry),
    gpsDeviceId: blank(d.gpsDeviceId),
    notes: blank(d.notes),
  };
}

const VEHICLE_ERRORS = {
  registrationNumber: "A vehicle with this registration number already exists.",
  gpsDeviceId: "That GPS device ID is already linked to another of your vehicles.",
};

export async function createVehicle(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = vehicleSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  try {
    const vehicle = await prisma.vehicle.create({ data: { schoolId: session.schoolId, ...vehicleData(parsed.data) } });
    await recordAudit(session, {
      action: "CREATE",
      entityType: "Vehicle",
      entityId: vehicle.id,
      entityLabel: vehicle.registrationNumber,
      after: vehicle,
    });
  } catch (err) {
    return friendlyDbError(err, VEHICLE_ERRORS);
  }
  revalidateTransport();
  return { success: "Vehicle added." };
}

export async function updateVehicle(vehicleId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = vehicleSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const existing = await prisma.vehicle.findFirst({
    where: { id: vehicleId, schoolId: session.schoolId },
    include: { route: { include: { _count: { select: { students: true } } } } },
  });
  if (!existing) return { error: "Vehicle not found." };

  const data = vehicleData(parsed.data);
  const seated = existing.route?._count.students ?? 0;
  if (seated > data.capacity) {
    return { error: `${seated} students ride this vehicle's route; capacity can't be lower than that.` };
  }

  try {
    const updated = await prisma.vehicle.update({ where: { id: existing.id }, data });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "Vehicle",
      entityId: existing.id,
      entityLabel: updated.registrationNumber,
      before: existing,
      after: updated,
    });
  } catch (err) {
    return friendlyDbError(err, VEHICLE_ERRORS);
  }
  revalidateTransport(existing.route?.id);
  return { success: "Vehicle updated." };
}

export async function deleteVehicle(vehicleId: string): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };

  const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, schoolId: session.schoolId } });
  if (!vehicle) return { error: "Vehicle not found." };
  // Trips are the record of which children rode and were handed over: never lost with the bus.
  const trips = await prisma.transportTrip.count({ where: { vehicleId: vehicle.id } });
  if (trips > 0) return { error: `This vehicle has ${trips} trip record(s), so it can't be deleted. Set its status to Retired instead.` };

  await prisma.vehicle.delete({ where: { id: vehicle.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "Vehicle",
    entityId: vehicle.id,
    entityLabel: vehicle.registrationNumber,
    before: vehicle,
  });
  revalidateTransport();
  return { success: "Vehicle deleted." };
}

// ---------------------------------------------------------------------------
// GPS key
// ---------------------------------------------------------------------------

/**
 * Makes (or replaces) the key the school's GPS trackers send. Returned once;
 * only its hash is kept, so a lost key is replaced, never shown again.
 * Replacing it stops the old key straight away.
 */
export async function createGpsKey(): Promise<ActionResult & { key?: string }> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const before = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { name: true, gpsKeyCreatedAt: true } });
  const { raw, hash } = generateGpsKey();
  const createdAt = new Date();
  await prisma.school.update({ where: { id: session.schoolId }, data: { gpsKeyHash: hash, gpsKeyCreatedAt: createdAt } });
  // Only that a key exists is recorded, never the key.
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: session.schoolId,
    entityLabel: before?.name ?? "School",
    before: { gpsKeyCreatedAt: before?.gpsKeyCreatedAt ?? null },
    after: { gpsKeyCreatedAt: createdAt },
    description: before?.gpsKeyCreatedAt ? "GPS key replaced" : "GPS key created",
  });
  revalidatePath("/transport/vehicles");
  return { success: "GPS key ready. Copy it now: it won't be shown again.", key: raw };
}

/** Switches GPS ingestion off for the school: trackers using the key are refused from now on. */
export async function revokeGpsKey(): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const before = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { name: true, gpsKeyCreatedAt: true } });
  if (!before?.gpsKeyCreatedAt) return { error: "There is no GPS key to turn off." };
  await prisma.school.update({ where: { id: session.schoolId }, data: { gpsKeyHash: null, gpsKeyCreatedAt: null } });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: session.schoolId,
    entityLabel: before.name,
    before: { gpsKeyCreatedAt: before.gpsKeyCreatedAt },
    after: { gpsKeyCreatedAt: null },
    description: "GPS key turned off",
  });
  revalidatePath("/transport/vehicles");
  return { success: "GPS key turned off. Trackers can no longer send locations." };
}

// ---------------------------------------------------------------------------
// Drivers
// ---------------------------------------------------------------------------

async function resolveDriverStaff(schoolId: string, staffId: string | undefined, selfDriverId?: string) {
  if (!staffId) return { staffId: null as string | null };
  const staff = await prisma.staff.findFirst({
    where: { id: staffId, schoolId, user: { role: "DRIVER" } },
    include: { driverProfile: { select: { id: true } } },
  });
  if (!staff) return { error: "That staff member is not a driver login in this school." };
  if (staff.driverProfile && staff.driverProfile.id !== selfDriverId) {
    return { error: "That login is already linked to another driver." };
  }
  return { staffId: staff.id as string | null };
}

const DRIVER_ERRORS = { licenseNumber: "A driver with this licence number already exists." };

export async function createDriver(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = driverSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const staff = await resolveDriverStaff(session.schoolId, blank(d.staffId) ?? undefined);
  if ("error" in staff) return { error: staff.error };

  try {
    const driver = await prisma.driver.create({
      data: {
        schoolId: session.schoolId,
        staffId: staff.staffId,
        name: d.name,
        phone: d.phone,
        licenseNumber: d.licenseNumber.toUpperCase(),
        licenseExpiry: dateOrNull(d.licenseExpiry),
        isActive: d.isActive === "true",
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "Driver", entityId: driver.id, entityLabel: driver.name, after: driver });
  } catch (err) {
    return friendlyDbError(err, DRIVER_ERRORS);
  }
  revalidateTransport();
  return { success: "Driver added." };
}

export async function updateDriver(driverId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = driverSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const existing = await prisma.driver.findFirst({ where: { id: driverId, schoolId: session.schoolId } });
  if (!existing) return { error: "Driver not found." };

  const staff = await resolveDriverStaff(session.schoolId, blank(d.staffId) ?? undefined, existing.id);
  if ("error" in staff) return { error: staff.error };

  try {
    const updated = await prisma.driver.update({
      where: { id: existing.id },
      data: {
        staffId: staff.staffId,
        name: d.name,
        phone: d.phone,
        licenseNumber: d.licenseNumber.toUpperCase(),
        licenseExpiry: dateOrNull(d.licenseExpiry),
        isActive: d.isActive === "true",
      },
    });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "Driver",
      entityId: existing.id,
      entityLabel: updated.name,
      before: existing,
      after: updated,
    });
  } catch (err) {
    return friendlyDbError(err, DRIVER_ERRORS);
  }
  revalidateTransport();
  return { success: "Driver updated." };
}

export async function deleteDriver(driverId: string): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };

  const driver = await prisma.driver.findFirst({ where: { id: driverId, schoolId: session.schoolId } });
  if (!driver) return { error: "Driver not found." };
  // Deleting would cascade away every trip they drove, including pickup and hand-over records.
  const trips = await prisma.transportTrip.count({ where: { driverId: driver.id } });
  if (trips > 0) return { error: `This driver has ${trips} trip record(s), so they can't be deleted. Mark them inactive instead.` };

  await prisma.driver.delete({ where: { id: driver.id } });
  await recordAudit(session, { action: "DELETE", entityType: "Driver", entityId: driver.id, entityLabel: driver.name, before: driver });
  revalidateTransport();
  return { success: "Driver deleted." };
}

// ---------------------------------------------------------------------------
// Routes (including vehicle / driver assignment)
// ---------------------------------------------------------------------------

async function validateRouteAssignments(
  schoolId: string,
  routeId: string | null,
  vehicleId: string | null,
  driverId: string | null,
  seatedStudents: number
): Promise<{ error?: string }> {
  if (vehicleId) {
    const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, schoolId }, include: { route: { select: { id: true, name: true } } } });
    if (!vehicle) return { error: "Selected vehicle was not found." };
    if (vehicle.status !== "ACTIVE") return { error: `${vehicle.registrationNumber} is ${vehicle.status.toLowerCase()} and can't be assigned.` };
    if (vehicle.route && vehicle.route.id !== routeId) return { error: `${vehicle.registrationNumber} is already assigned to route "${vehicle.route.name}".` };
    if (seatedStudents > vehicle.capacity) {
      return { error: `${vehicle.registrationNumber} seats ${vehicle.capacity} but this route has ${seatedStudents} students.` };
    }
  }
  if (driverId) {
    const driver = await prisma.driver.findFirst({ where: { id: driverId, schoolId }, include: { route: { select: { id: true, name: true } } } });
    if (!driver) return { error: "Selected driver was not found." };
    if (!driver.isActive) return { error: `${driver.name} is inactive and can't be assigned.` };
    if (driver.route && driver.route.id !== routeId) return { error: `${driver.name} is already assigned to route "${driver.route.name}".` };
  }
  return {};
}

const ROUTE_ERRORS = {
  name: "A route with this name already exists.",
  vehicleId: "That vehicle is already assigned to another route.",
  driverId: "That driver is already assigned to another route.",
};

export async function createRoute(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = routeSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const vehicleId = blank(d.vehicleId);
  const driverId = blank(d.driverId);
  const check = await validateRouteAssignments(session.schoolId, null, vehicleId, driverId, 0);
  if (check.error) return { error: check.error };

  try {
    const route = await prisma.transportRoute.create({
      data: {
        schoolId: session.schoolId,
        name: d.name,
        description: blank(d.description),
        attendantName: blank(d.attendantName),
        vehicleId,
        driverId,
        isActive: d.isActive === "true",
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "TransportRoute", entityId: route.id, entityLabel: route.name, after: route });
  } catch (err) {
    return friendlyDbError(err, ROUTE_ERRORS);
  }
  revalidateTransport();
  return { success: "Route created." };
}

export async function updateRoute(routeId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = routeSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const route = await prisma.transportRoute.findFirst({
    where: { id: routeId, schoolId: session.schoolId },
    include: { _count: { select: { students: true } } },
  });
  if (!route) return { error: "Route not found." };

  const vehicleId = blank(d.vehicleId);
  const driverId = blank(d.driverId);
  const check = await validateRouteAssignments(session.schoolId, route.id, vehicleId, driverId, route._count.students);
  if (check.error) return { error: check.error };

  try {
    const updated = await prisma.transportRoute.update({
      where: { id: route.id },
      data: {
        name: d.name,
        description: blank(d.description),
        attendantName: blank(d.attendantName),
        vehicleId,
        driverId,
        isActive: d.isActive === "true",
      },
    });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "TransportRoute",
      entityId: route.id,
      entityLabel: updated.name,
      before: route,
      after: updated,
    });
  } catch (err) {
    return friendlyDbError(err, ROUTE_ERRORS);
  }
  revalidateTransport(route.id);
  return { success: "Route updated." };
}

export async function deleteRoute(routeId: string): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };

  const route = await prisma.transportRoute.findFirst({ where: { id: routeId, schoolId: session.schoolId } });
  if (!route) return { error: "Route not found." };
  // Trips cascade with the route; keep the pickup and hand-over history by retiring it instead.
  const trips = await prisma.transportTrip.count({ where: { routeId: route.id } });
  if (trips > 0) return { error: `This route has ${trips} trip record(s), so it can't be deleted. Mark it inactive instead.` };

  // Stops and student assignments are removed with the route (cascade).
  await prisma.transportRoute.delete({ where: { id: route.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "TransportRoute",
    entityId: route.id,
    entityLabel: route.name,
    before: route,
    description: "Its stops and student assignments were removed with it",
  });
  revalidateTransport();
  return { success: "Route deleted." };
}

// ---------------------------------------------------------------------------
// Stops
// ---------------------------------------------------------------------------

function stopData(d: ReturnType<typeof stopSchema.parse>) {
  return {
    name: d.name,
    sequence: d.sequence,
    pickupTime: blank(d.pickupTime),
    dropTime: blank(d.dropTime),
    address: blank(d.address),
    latitude: numberOrNull(d.latitude),
    longitude: numberOrNull(d.longitude),
  };
}

export async function addStop(routeId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = stopSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const route = await prisma.transportRoute.findFirst({ where: { id: routeId, schoolId: session.schoolId } });
  if (!route) return { error: "Route not found." };

  const stop = await prisma.routeStop.create({ data: { routeId: route.id, ...stopData(parsed.data) } });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "RouteStop",
    entityId: stop.id,
    entityLabel: `${stop.name} (${route.name})`,
    after: stop,
  });
  revalidateTransport(route.id);
  return { success: "Stop added." };
}

export async function updateStop(stopId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = stopSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const stop = await prisma.routeStop.findFirst({ where: { id: stopId, route: { schoolId: session.schoolId } }, include: { route: true } });
  if (!stop) return { error: "Stop not found." };

  const updated = await prisma.routeStop.update({ where: { id: stop.id }, data: stopData(parsed.data) });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "RouteStop",
    entityId: stop.id,
    entityLabel: `${updated.name} (${stop.route.name})`,
    before: stop,
    after: updated,
  });
  revalidateTransport(stop.routeId);
  return { success: "Stop updated." };
}

export async function deleteStop(stopId: string): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };

  const stop = await prisma.routeStop.findFirst({
    where: { id: stopId, route: { schoolId: session.schoolId } },
    include: { route: true, _count: { select: { students: true } } },
  });
  if (!stop) return { error: "Stop not found." };
  if (stop._count.students > 0) {
    return { error: `${stop._count.students} student(s) use this stop. Move or remove them first.` };
  }
  const tripRecords = await prisma.transportTripStudent.count({ where: { stopId: stop.id } });
  if (tripRecords > 0) {
    return { error: `Pickups and drop-offs have been recorded at this stop (${tripRecords}), so it can't be deleted without losing that history.` };
  }

  await prisma.routeStop.delete({ where: { id: stop.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "RouteStop",
    entityId: stop.id,
    entityLabel: `${stop.name} (${stop.route.name})`,
    before: stop,
  });
  revalidateTransport(stop.routeId);
  return { success: "Stop deleted." };
}

// ---------------------------------------------------------------------------
// Student assignments
// ---------------------------------------------------------------------------

export async function assignStudentToRoute(routeId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = assignStudentSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const schoolId = session.schoolId;

  const route = await prisma.transportRoute.findFirst({
    where: { id: routeId, schoolId },
    include: { vehicle: true, stops: { where: { id: parsed.data.stopId }, select: { id: true, name: true } } },
  });
  if (!route) return { error: "Route not found." };
  if (!route.isActive) return { error: "This route is inactive." };
  const stop = route.stops[0];
  if (!stop) return { error: "That stop doesn't belong to this route." };

  const student = await prisma.student.findFirst({
    where: { schoolId, status: "ACTIVE", admissionNumber: { equals: parsed.data.admissionNumber, mode: "insensitive" } },
    include: { transport: true },
  });
  if (!student) return { error: `No active student found with admission number "${parsed.data.admissionNumber}".` };

  if (route.vehicle) {
    const onRoute = await prisma.studentTransport.count({ where: { routeId: route.id, NOT: { studentId: student.id } } });
    if (onRoute >= route.vehicle.capacity) {
      return { error: `${route.vehicle.registrationNumber} is full (${route.vehicle.capacity} seats).` };
    }
  }

  const moved = !!student.transport && student.transport.routeId !== route.id;
  const assignment = await prisma.studentTransport.upsert({
    where: { studentId: student.id },
    create: { schoolId, studentId: student.id, routeId: route.id, stopId: stop.id },
    update: { routeId: route.id, stopId: stop.id },
  });
  await recordAudit(session, {
    action: student.transport ? "UPDATE" : "CREATE",
    entityType: "StudentTransport",
    entityId: assignment.id,
    entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
    before: student.transport,
    after: assignment,
    description: `${route.name}, stop ${stop.name}`,
  });
  revalidateTransport(route.id);
  if (student.transport && student.transport.routeId !== route.id) revalidatePath(`/transport/routes/${student.transport.routeId}`);
  return { success: moved ? `${student.firstName} moved to this route.` : `${student.firstName} assigned.` };
}

/** Takes a child off transport. Their pickup and drop-off history stays (it's kept against the student). */
export async function removeStudentFromRoute(studentTransportId: string): Promise<ActionResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) return { error: "No school context." };

  const link = await prisma.studentTransport.findFirst({
    where: { id: studentTransportId, schoolId: session.schoolId },
    include: { student: true, route: true },
  });
  if (!link) return { error: "Assignment not found." };

  await prisma.studentTransport.delete({ where: { id: link.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "StudentTransport",
    entityId: link.id,
    entityLabel: `${personLabel(link.student)} (${link.student.admissionNumber})`,
    before: link,
    description: `Removed from ${link.route.name}`,
  });
  revalidateTransport(link.routeId);
  return { success: "Student removed from route." };
}

// ---------------------------------------------------------------------------
// Student lookup (read-only, so not audited)
// ---------------------------------------------------------------------------

export type TransportStudentHit = {
  id: string;
  name: string;
  admissionNumber: string;
  classLabel: string;
  transport: {
    id: string;
    routeId: string;
    routeName: string;
    stopId: string;
    stopLabel: string;
    pickupTime: string | null;
    dropTime: string | null;
    driverName: string | null;
    driverPhone: string | null;
    vehicle: string | null;
    pickupStatus: string | null;
    dropStatus: string | null;
  } | null;
};

/** "Which bus does this child take?" — name or admission number, with today's boarding marks. */
export async function searchTransportStudents(query: string): Promise<{ hits: TransportStudentHit[] }> {
  const session = await assertPermission("transport.view");
  if (!session.schoolId) return { hits: [] };
  const terms = query.trim().split(/\s+/).filter((t) => t.length > 0).slice(0, 3);
  if (terms.join("").length < 2) return { hits: [] };
  const serviceDate = schoolToday();

  const students = await prisma.student.findMany({
    where: {
      schoolId: session.schoolId,
      status: "ACTIVE",
      // Without student access, only riders are searchable.
      ...(roleCan(session, "students.view") ? {} : { transport: { isNot: null } }),
      AND: terms.map((t) => ({
        OR: [
          { firstName: { contains: t, mode: "insensitive" as const } },
          { lastName: { contains: t, mode: "insensitive" as const } },
          { admissionNumber: { contains: t, mode: "insensitive" as const } },
        ],
      })),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      admissionNumber: true,
      class: { select: { name: true } },
      section: { select: { name: true } },
      transport: {
        select: {
          id: true,
          routeId: true,
          stop: { select: { id: true, name: true, sequence: true, pickupTime: true, dropTime: true } },
          route: { select: { name: true, driver: { select: { name: true, phone: true } }, vehicle: { select: { registrationNumber: true } } } },
          tripAttendance: { where: { trip: { serviceDate } }, select: { status: true, trip: { select: { direction: true } } } },
        },
      },
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    take: 8,
  });

  return {
    hits: students.map((s) => {
      const t = s.transport;
      const mark = (direction: "PICKUP" | "DROP") => t?.tripAttendance.find((a) => a.trip.direction === direction)?.status ?? null;
      return {
        id: s.id,
        name: `${s.firstName} ${s.lastName}`,
        admissionNumber: s.admissionNumber,
        classLabel: `${s.class.name} ${s.section.name}`,
        transport: t
          ? {
              id: t.id,
              routeId: t.routeId,
              routeName: t.route.name,
              stopId: t.stop.id,
              stopLabel: `${t.stop.sequence}. ${t.stop.name}`,
              pickupTime: t.stop.pickupTime,
              dropTime: t.stop.dropTime,
              driverName: t.route.driver?.name ?? null,
              driverPhone: t.route.driver?.phone ?? null,
              vehicle: t.route.vehicle?.registrationNumber ?? null,
              pickupStatus: mark("PICKUP"),
              dropStatus: mark("DROP"),
            }
          : null,
      };
    }),
  };
}
