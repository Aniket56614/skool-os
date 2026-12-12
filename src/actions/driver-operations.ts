"use server";

import { Prisma, type TransportReceivedBy, type TransportTripDirection, type TransportTripStudentStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { assertPermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { schoolToday } from "@/lib/school-day";
import { notifyGuardiansOfStudents, notifyUsers } from "@/lib/notifications";
import { recordAudit } from "@/lib/audit";
import { VEHICLE_CHECKS, type VehicleCheckKey } from "@/lib/transport/driver-ops-shared";
import type { ActionResult } from "./auth";

type VehicleCheckMap = Record<VehicleCheckKey, boolean>;

const RECEIVED_BY_VALUES: TransportReceivedBy[] = ["PARENT", "GUARDIAN", "AUTHORIZED_PERSON", "OTHER"];
const RECEIVED_BY_LABELS: Record<TransportReceivedBy, string> = { PARENT: "a parent", GUARDIAN: "a guardian", AUTHORIZED_PERSON: "an authorized person", OTHER: "another adult" };

function istTime(date = new Date()) {
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** The line a family sees when the driver records their child at a stop. */
function familyMessage(name: string, stop: string, status: TransportTripStudentStatus, receivedBy: TransportReceivedBy | null) {
  const at = istTime();
  switch (status) {
    case "PICKED_UP":
      return { title: `${name} is on the school bus`, body: `${name} boarded at ${stop} at ${at}.` };
    case "ABSENT":
    case "NOT_BOARDING":
      return { title: `${name} did not board the bus`, body: `${name} was not at ${stop} when the bus reached it at ${at}. The bus has continued its route.` };
    case "DROPPED":
      return { title: `${name} was dropped off`, body: `${name} was dropped at ${stop} at ${at}${receivedBy ? ` and handed over to ${RECEIVED_BY_LABELS[receivedBy]}` : ""}.` };
    case "NOT_DROPPED":
      return { title: `${name} was not dropped at ${stop}`, body: `The driver recorded ${name} as not dropped at ${stop} at ${at}. Please contact the school transport office.` };
  }
}

async function ownRoute(schoolId: string | null, staffId: string | null) {
  if (!schoolId || !staffId) return null;
  return prisma.driver.findFirst({
    where: { schoolId, staffId, isActive: true },
    include: { route: { include: { vehicle: true, stops: { orderBy: { sequence: "asc" }, include: { _count: { select: { students: true } } } } } } },
  });
}

function revalidateDriverPages() {
  revalidatePath("/dashboard");
  revalidatePath("/transport");
  revalidatePath("/transport/trips");
  revalidatePath("/transport/students");
  revalidatePath("/transport/vehicle");
  revalidatePath("/transport/history");
}

export async function saveDriverVehicleInspection(checks: Record<string, unknown>, issueNotes: string): Promise<ActionResult> {
  const session = await assertPermission("transport.operateOwn");
  const assignment = await ownRoute(session.schoolId, session.staffId);
  const route = assignment?.route;
  if (!assignment || !route?.vehicle) return { error: "No assigned vehicle was found." };

  if (Object.keys(checks).length !== VEHICLE_CHECKS.length || VEHICLE_CHECKS.some(({ key }) => typeof checks[key] !== "boolean")) {
    return { error: "Complete each item in the vehicle check." };
  }
  const normalized = Object.fromEntries(VEHICLE_CHECKS.map(({ key }) => [key, checks[key]])) as VehicleCheckMap;
  const notes = issueNotes.trim().slice(0, 500);
  if (Object.values(normalized).some((ok) => !ok) && notes.length < 3) {
    return { error: "Add a short note describing the vehicle issue." };
  }

  const serviceDate = schoolToday();
  const previous = await prisma.driverDailyInspection.findUnique({
    where: { driverId_vehicleId_serviceDate: { driverId: assignment.id, vehicleId: route.vehicle.id, serviceDate } },
    select: { checks: true },
  });
  const saved = await prisma.driverDailyInspection.upsert({
    where: { driverId_vehicleId_serviceDate: { driverId: assignment.id, vehicleId: route.vehicle.id, serviceDate } },
    update: { checks: normalized, issueNotes: notes || null, checkedAt: new Date() },
    create: { driverId: assignment.id, vehicleId: route.vehicle.id, serviceDate, checks: normalized, issueNotes: notes || null },
  });
  await recordAudit(session, {
    action: previous ? "UPDATE" : "CREATE",
    entityType: "DriverDailyInspection",
    entityId: saved.id,
    entityLabel: `${route.vehicle.registrationNumber} vehicle check`,
    before: previous,
    after: saved,
  });

  const hasIssue = Object.values(normalized).some((ok) => !ok);
  const issueAlreadyReported = previous && Object.values(previous.checks as Record<string, unknown>).some((ok) => ok === false);
  let managerNotified = false;
  if (hasIssue && !issueAlreadyReported && session.schoolId) {
    const managers = await prisma.user.findMany({ where: { schoolId: session.schoolId, role: "TRANSPORT_MANAGER", isActive: true }, select: { id: true } });
    if (managers.length > 0) {
      await notifyUsers({
        schoolId: session.schoolId,
        category: "ALERT",
        title: `Vehicle issue: ${route.vehicle.registrationNumber}`,
        body: `${assignment.name} reported an issue before starting a trip: ${notes}`,
        userIds: managers.map((manager) => manager.id),
        relatedEntityType: "DriverDailyInspection",
        event: null,
      });
      managerNotified = true;
    }
  }

  revalidateDriverPages();
  return { success: hasIssue ? managerNotified ? "Issue recorded. The transport manager has been notified." : "Issue recorded. Contact the transport manager before starting." : "Vehicle check saved." };
}

export async function startDriverTrip(direction: TransportTripDirection): Promise<ActionResult> {
  const session = await assertPermission("transport.operateOwn");
  if (direction !== "PICKUP" && direction !== "DROP") return { error: "Choose a valid trip type." };
  const assignment = await ownRoute(session.schoolId, session.staffId);
  const route = assignment?.route;
  if (!session.schoolId || !assignment || !route?.vehicle || route.stops.length === 0) return { error: "A route, vehicle and at least one stop must be assigned before starting." };
  if (route.vehicle.status !== "ACTIVE") return { error: "This vehicle is not marked active. Contact the transport manager." };

  const serviceDate = schoolToday();
  const inspection = await prisma.driverDailyInspection.findUnique({
    where: { driverId_vehicleId_serviceDate: { driverId: assignment.id, vehicleId: route.vehicle.id, serviceDate } },
    select: { checks: true },
  });
  const checks = inspection?.checks as Record<string, unknown> | undefined;
  if (!checks || VEHICLE_CHECKS.some(({ key }) => checks[key] !== true)) {
    return { error: "Complete every vehicle safety check before starting the trip." };
  }

  // A trip cancelled by mistake can be started again: one trip per direction per day is
  // enforced by a unique key, so the cancelled row is reset rather than a new one created.
  // Marks already recorded stay, so families who were told aren't messaged again for the same status.
  const cancelled = await prisma.transportTrip.findFirst({
    where: { driverId: assignment.id, serviceDate, direction, status: "CANCELLED" },
  });
  if (cancelled) {
    const restarted = await prisma.transportTrip.update({
      where: { id: cancelled.id },
      data: {
        status: "IN_PROGRESS",
        routeId: route.id,
        vehicleId: route.vehicle.id,
        currentStopSequence: route.stops[0].sequence,
        startedAt: new Date(),
        completedAt: null,
        delayReason: null,
      },
    });
    await recordAudit(session, { action: "UPDATE", entityType: "TransportTrip", entityId: restarted.id, entityLabel: `${route.name} ${direction === "PICKUP" ? "pickup" : "drop-off"}`, before: cancelled, after: restarted });
    revalidateDriverPages();
    return { success: `${direction === "PICKUP" ? "Pickup" : "Drop-off"} trip started again.` };
  }

  try {
    const trip = await prisma.transportTrip.create({
      data: {
        schoolId: session.schoolId,
        routeId: route.id,
        driverId: assignment.id,
        vehicleId: route.vehicle.id,
        serviceDate,
        direction,
        currentStopSequence: route.stops[0].sequence,
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "TransportTrip", entityId: trip.id, entityLabel: `${route.name} ${direction === "PICKUP" ? "pickup" : "drop-off"}`, after: trip });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    return { error: "A trip of this type is already started or completed today." };
  }

  revalidateDriverPages();
  return { success: `${direction === "PICKUP" ? "Pickup" : "Drop-off"} trip started.` };
}

export async function markTripStudent(
  tripId: string,
  studentTransportId: string,
  status: TransportTripStudentStatus,
  receivedBy?: TransportReceivedBy
): Promise<ActionResult> {
  const session = await assertPermission("transport.operateOwn");
  if (!session.schoolId || !session.staffId) return { error: "Your driver profile is not linked." };
  const trip = await prisma.transportTrip.findFirst({
    where: { id: tripId, schoolId: session.schoolId, serviceDate: schoolToday(), driver: { staffId: session.staffId }, status: "IN_PROGRESS" },
    include: { route: { include: { stops: { orderBy: { sequence: "asc" } } } } },
  });
  if (!trip) return { error: "This trip is no longer active." };
  const allowed = trip.direction === "PICKUP"
    ? ["PICKED_UP", "ABSENT", "NOT_BOARDING"]
    : ["DROPPED", "NOT_DROPPED"];
  if (!allowed.includes(status)) return { error: "That status is not available for this trip." };
  if (receivedBy !== undefined && !RECEIVED_BY_VALUES.includes(receivedBy)) return { error: "Choose who received the student." };

  const assignment = await prisma.studentTransport.findFirst({
    where: { id: studentTransportId, routeId: trip.routeId, stop: { sequence: trip.currentStopSequence } },
    select: { id: true, stopId: true, studentId: true, stop: { select: { name: true } }, student: { select: { firstName: true, lastName: true } } },
  });
  if (!assignment) return { error: "That student is not assigned to the current stop." };

  const handedTo = trip.direction === "DROP" && status === "DROPPED" ? receivedBy ?? null : null;
  const key = { tripId_studentId: { tripId, studentId: assignment.studentId } };
  const previous = await prisma.transportTripStudent.findUnique({ where: key });
  if (previous?.status === status && previous.receivedBy === handedTo) return { success: "Student status saved." };
  const saved = await prisma.transportTripStudent.upsert({
    where: key,
    update: { studentTransportId, stopId: assignment.stopId, status, receivedBy: handedTo, markedAt: new Date() },
    create: { tripId, studentId: assignment.studentId, studentTransportId, stopId: assignment.stopId, status, receivedBy: handedTo },
  });
  const studentName = `${assignment.student.firstName} ${assignment.student.lastName}`;
  await recordAudit(session, {
    action: previous ? "UPDATE" : "CREATE",
    entityType: "TransportTripStudent",
    entityId: saved.id,
    entityLabel: `${studentName} · ${trip.direction === "PICKUP" ? "pickup" : "drop-off"}`,
    before: previous,
    after: saved,
  });
  // Families hear about each status change once; re-tapping the same button sends nothing.
  if (previous?.status !== status) {
    try {
      await notifyGuardiansOfStudents({
        schoolId: session.schoolId,
        category: "GENERAL",
        ...familyMessage(studentName, assignment.stop.name, status, handedTo),
        studentIds: [assignment.studentId],
        relatedEntityType: "TransportTrip",
        relatedEntityId: trip.id,
        event: null,
      });
    } catch (err) {
      console.error("[transport] could not notify family", err);
    }
  }
  revalidateDriverPages();
  return { success: "Student status saved." };
}

export async function advanceDriverTrip(tripId: string): Promise<ActionResult> {
  const session = await assertPermission("transport.operateOwn");
  if (!session.schoolId || !session.staffId) return { error: "Your driver profile is not linked." };
  const trip = await prisma.transportTrip.findFirst({
    where: { id: tripId, schoolId: session.schoolId, serviceDate: schoolToday(), driver: { staffId: session.staffId }, status: "IN_PROGRESS" },
    include: {
      route: {
        include: {
          stops: {
            orderBy: { sequence: "asc" },
            include: { _count: { select: { students: true } } },
          },
        },
      },
    },
  });
  if (!trip) return { error: "This trip is no longer active." };
  const current = trip.route.stops.find((stop) => stop.sequence === trip.currentStopSequence);
  if (!current) return { error: "The current stop is no longer on this route." };
  const checked = await prisma.transportTripStudent.count({ where: { tripId, stopId: current.id } });
  if (checked < current._count.students) return { error: "Record a status for every student at this stop before continuing." };

  const next = trip.route.stops.find((stop) => stop.sequence > current.sequence);
  const data = next ? { currentStopSequence: next.sequence } : { status: "COMPLETED" as const, completedAt: new Date() };
  const result = await prisma.transportTrip.updateMany({
    where: { id: tripId, status: "IN_PROGRESS", currentStopSequence: current.sequence },
    data,
  });
  if (result.count === 0) return { error: "The trip changed. Refresh and try again." };
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "TransportTrip",
    entityId: trip.id,
    entityLabel: `${trip.route.name} ${trip.direction === "PICKUP" ? "pickup" : "drop-off"}`,
    before: { status: trip.status, currentStopSequence: trip.currentStopSequence, completedAt: trip.completedAt },
    after: { status: next ? trip.status : "COMPLETED", currentStopSequence: next?.sequence ?? trip.currentStopSequence, completedAt: next ? trip.completedAt : data.completedAt },
  });
  revalidateDriverPages();
  return { success: next ? `Next stop: ${next.name}.` : "Trip completed." };
}

export async function updateDriverTripStatus(tripId: string, nextStatus: "DELAYED" | "IN_PROGRESS" | "CANCELLED", reason = ""): Promise<ActionResult> {
  const session = await assertPermission("transport.operateOwn");
  if (!session.schoolId || !session.staffId) return { error: "Your driver profile is not linked." };
  const trip = await prisma.transportTrip.findFirst({ where: { id: tripId, schoolId: session.schoolId, serviceDate: schoolToday(), driver: { staffId: session.staffId } }, include: { route: { select: { name: true } } } });
  if (!trip || trip.status === "COMPLETED" || trip.status === "CANCELLED") return { error: "This trip can no longer be changed." };
  if (nextStatus === "IN_PROGRESS" && trip.status !== "DELAYED") return { error: "Only a delayed trip can resume." };
  if (nextStatus === "DELAYED" && trip.status !== "IN_PROGRESS") return { error: "Only an active trip can be delayed." };
  if (nextStatus === "DELAYED" && reason.trim().length < 3) return { error: "Add a short reason for the delay." };
  if (nextStatus === "CANCELLED" && reason.trim().length < 3) return { error: "Add a short reason for cancelling the trip." };

  const updated = await prisma.transportTrip.update({
    where: { id: trip.id },
    data: {
      status: nextStatus,
      delayReason: nextStatus === "DELAYED" || nextStatus === "CANCELLED" ? reason.trim().slice(0, 300) : null,
      ...(nextStatus === "CANCELLED" ? { completedAt: new Date() } : {}),
    },
  });
  const { route, ...before } = trip;
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "TransportTrip",
    entityId: trip.id,
    entityLabel: `${route.name} ${trip.direction === "PICKUP" ? "pickup" : "drop-off"}`,
    before,
    after: updated,
  });
  if ((nextStatus === "DELAYED" || nextStatus === "CANCELLED") && session.schoolId) {
    const managers = await prisma.user.findMany({ where: { schoolId: session.schoolId, role: "TRANSPORT_MANAGER", isActive: true }, select: { id: true } });
    await notifyUsers({
      schoolId: session.schoolId,
      category: "ALERT",
      title: `Route ${nextStatus === "DELAYED" ? "delayed" : "cancelled"}`,
      body: `${session.name || "Driver"}: ${reason.trim()}`,
      userIds: managers.map((manager) => manager.id),
      relatedEntityType: "TransportTrip",
      relatedEntityId: trip.id,
      event: null,
    });
  }
  revalidateDriverPages();
  return { success: nextStatus === "IN_PROGRESS" ? "Trip resumed." : nextStatus === "CANCELLED" ? "Trip cancelled." : "Trip marked delayed." };
}
