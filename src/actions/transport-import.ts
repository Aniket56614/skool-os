"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { personLabel, recordAudit } from "@/lib/audit";
import type { ImportSkip } from "@/lib/import";
import { revalidatePath } from "next/cache";
import type { LibraryImportResult } from "./library-import";

export type TransportStudentImportRow = {
  row: number;
  admissionNumber: string;
  route: string;
  stop: string;
};

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/**
 * Puts students on a route and stop (matched by admission number, route name
 * and stop name or number). A student already on transport is moved; one
 * already at that exact stop is left alone. Seat limits are enforced across
 * the whole file, not just per row.
 */
export async function importTransportStudents(rows: TransportStudentImportRow[]): Promise<LibraryImportResult> {
  const session = await assertPermission("transport.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const admissionNumbers = [...new Set(rows.map((r) => r.admissionNumber.trim()).filter(Boolean))];
  const [routes, students, seated] = await Promise.all([
    prisma.transportRoute.findMany({
      where: { schoolId },
      include: { vehicle: { select: { registrationNumber: true, capacity: true } }, stops: { select: { id: true, name: true, sequence: true } } },
    }),
    prisma.student.findMany({
      where: { schoolId, status: "ACTIVE", admissionNumber: { in: admissionNumbers, mode: "insensitive" } },
      include: { transport: true },
    }),
    prisma.studentTransport.groupBy({ by: ["routeId"], where: { schoolId }, _count: true }),
  ]);
  const onRoute = new Map(seated.map((g) => [g.routeId, g._count]));

  const skipped: ImportSkip[] = [];
  const touchedRoutes = new Set<string>();
  const seen = new Set<string>();
  let created = 0;
  let updated = 0;

  for (const row of rows) {
    const adm = row.admissionNumber.trim();
    if (!adm) {
      skipped.push({ row: row.row, reason: "Admission Number is required" });
      continue;
    }
    if (seen.has(lower(adm))) {
      skipped.push({ row: row.row, reason: `${adm} appears more than once in the file` });
      continue;
    }
    seen.add(lower(adm));
    const student = students.find((s) => lower(s.admissionNumber) === lower(adm));
    if (!student) {
      skipped.push({ row: row.row, reason: `No active student with admission number "${adm}"` });
      continue;
    }
    const route = routes.find((r) => lower(r.name) === lower(row.route));
    if (!route) {
      skipped.push({ row: row.row, reason: row.route.trim() ? `No route named "${row.route}"` : "Route is required" });
      continue;
    }
    if (!route.isActive) {
      skipped.push({ row: row.row, reason: `${route.name} is inactive` });
      continue;
    }
    // Accept the stop's name, its number on the route, or the "3. Main Market" form the route page shows.
    const stopText = lower(row.stop).replace(/^\d+\.\s*/, "");
    const stop = route.stops.find((s) => lower(s.name) === stopText || String(s.sequence) === lower(row.stop));
    if (!stop) {
      skipped.push({ row: row.row, reason: row.stop.trim() ? `${route.name} has no stop "${row.stop}"` : "Stop is required" });
      continue;
    }

    const before = student.transport;
    if (before && before.routeId === route.id && before.stopId === stop.id) continue;
    if (route.vehicle && before?.routeId !== route.id && (onRoute.get(route.id) ?? 0) >= route.vehicle.capacity) {
      skipped.push({ row: row.row, reason: `${route.vehicle.registrationNumber} on ${route.name} is full (${route.vehicle.capacity} seats)` });
      continue;
    }

    const after = await prisma.studentTransport.upsert({
      where: { studentId: student.id },
      create: { schoolId, studentId: student.id, routeId: route.id, stopId: stop.id },
      update: { routeId: route.id, stopId: stop.id },
    });
    await recordAudit(session, {
      action: before ? "UPDATE" : "CREATE",
      entityType: "StudentTransport",
      entityId: after.id,
      entityLabel: `${personLabel(student)} (${student.admissionNumber})`,
      before,
      after,
      description: `${route.name}, stop ${stop.name} (imported from spreadsheet)`,
    });
    if (before?.routeId !== route.id) {
      onRoute.set(route.id, (onRoute.get(route.id) ?? 0) + 1);
      if (before) {
        onRoute.set(before.routeId, Math.max(0, (onRoute.get(before.routeId) ?? 1) - 1));
        touchedRoutes.add(before.routeId);
      }
    }
    touchedRoutes.add(route.id);
    student.transport = after;
    if (before) updated++;
    else created++;
  }

  if (touchedRoutes.size > 0) {
    revalidatePath("/transport");
    for (const id of touchedRoutes) revalidatePath(`/transport/routes/${id}`);
  }
  return { imported: created + updated, created, updated, skipped };
}
