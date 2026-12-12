import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { buildXlsx, XLSX_MIME, type XlsxCell } from "@/lib/xlsx";
import { TRANSPORT_STUDENT_COLUMNS, toColumnRow } from "@/lib/import-columns";

export const dynamic = "force-dynamic";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Every student on school transport with their class, route, stop, bus and
 * driver, in the importer's columns so the file can be edited and imported
 * back. `routeId` limits it to one route; `template=1` returns example rows
 * built from the school's real routes and stops.
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("transport.view", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const schoolId = auth.session.schoolId;

  const { searchParams } = new URL(request.url);
  const template = searchParams.get("template") === "1";
  const routeId = searchParams.get("routeId");

  let rows: XlsxCell[][];
  if (template) {
    const routes = await prisma.transportRoute.findMany({
      where: { schoolId, isActive: true },
      include: { stops: { orderBy: { sequence: "asc" }, take: 2 } },
      orderBy: { name: "asc" },
      take: 2,
    });
    const examples = routes.flatMap((r) => r.stops.map((s) => ({ route: r.name, stop: s.name })));
    const [a, b] = examples.length ? examples : [{ route: "North Route", stop: "Main Market" }];
    rows = [
      toColumnRow(TRANSPORT_STUDENT_COLUMNS, { admissionNumber: "ADM-2026-001", studentName: "", className: "", sectionName: "", rollNumber: "", route: a.route, stop: a.stop, pickupTime: "", dropTime: "", vehicle: "", driver: "", driverPhone: "", guardianPhone: "" }),
      toColumnRow(TRANSPORT_STUDENT_COLUMNS, { admissionNumber: "ADM-2026-002", studentName: "", className: "", sectionName: "", rollNumber: "", route: (b ?? a).route, stop: (b ?? a).stop, pickupTime: "", dropTime: "", vehicle: "", driver: "", driverPhone: "", guardianPhone: "" }),
    ];
  } else {
    const assignments = await prisma.studentTransport.findMany({
      where: { schoolId, ...(routeId ? { routeId } : {}) },
      include: {
        student: {
          include: {
            class: { select: { name: true } },
            section: { select: { name: true } },
            guardians: { include: { guardian: { select: { phone: true } } }, where: { isPrimary: true }, take: 1 },
          },
        },
        route: { include: { vehicle: { select: { registrationNumber: true } }, driver: { select: { name: true, phone: true } } } },
        stop: true,
      },
      orderBy: [{ route: { name: "asc" } }, { stop: { sequence: "asc" } }, { student: { firstName: "asc" } }],
    });
    rows = assignments.map(({ student: s, route: r, stop }) =>
      toColumnRow(TRANSPORT_STUDENT_COLUMNS, {
        admissionNumber: s.admissionNumber,
        studentName: `${s.firstName} ${s.lastName}`.trim(),
        className: s.class.name,
        sectionName: s.section.name,
        rollNumber: s.rollNumber,
        route: r.name,
        stop: stop.name,
        pickupTime: stop.pickupTime,
        dropTime: stop.dropTime,
        vehicle: r.vehicle?.registrationNumber,
        driver: r.driver?.name,
        driverPhone: r.driver?.phone,
        guardianPhone: s.guardians[0]?.guardian.phone ?? s.phone,
      })
    );
  }

  const filename = template ? "transport-students-import-template.xlsx" : `transport-students-${iso(new Date())}.xlsx`;
  return new NextResponse(buildXlsx({ name: "Transport students", header: TRANSPORT_STUDENT_COLUMNS.map((c) => c.label), rows }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
