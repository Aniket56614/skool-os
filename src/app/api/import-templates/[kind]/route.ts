import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import type { Permission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { todayUtc } from "@/lib/import";
import { STAFF_COLUMNS, toColumnRow } from "@/lib/import-columns";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";

export const dynamic = "force-dynamic";

const PERMISSIONS: Record<string, Permission> = {
  staff: "staff.manage",
  "student-attendance": "attendance.student.mark",
  "staff-attendance": "attendance.staff.mark",
  "opening-balances": "fees.manage",
  "fee-payments": "fees.collect",
};

/** Every date of `month` (YYYY-MM) up to today, as YYYY-MM-DD column headers. */
function monthDateHeaders(month: string | null): string[] {
  const today = todayUtc();
  const match = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  const y = match ? Number(match[1]) : today.getUTCFullYear();
  const m = match ? Number(match[2]) - 1 : today.getUTCMonth();
  const headers: string[] = [];
  for (let d = new Date(Date.UTC(y, m, 1)); d.getUTCMonth() === m && d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    headers.push(d.toISOString().slice(0, 10));
  }
  return headers;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const permission = PERMISSIONS[kind];
  if (!permission) return NextResponse.json({ error: "Unknown template" }, { status: 404 });

  const auth = await authorizeRoute(permission, { requireSchool: true });
  if (!auth.ok) return auth.response;
  const schoolId = auth.session.schoolId;
  const month = new URL(request.url).searchParams.get("month");

  let rows: (string | number | null | undefined)[][];
  let filename = `${kind}-import-template.xlsx`;

  switch (kind) {
    case "staff":
      rows = [
        STAFF_COLUMNS.map((c) => c.label),
        toColumnRow(STAFF_COLUMNS, {
          employeeId: "EMP001",
          firstName: "Priya",
          lastName: "Verma",
          email: "priya.verma@example.com",
          phone: "9876543210",
          role: "TEACHER",
          designation: "PGT Mathematics",
          department: "Science",
          gender: "FEMALE",
          dob: "1990-04-15",
          joiningDate: "2020-06-01",
          subjects: "MATH; PHY",
          address: "12 MG Road, Pune",
        }),
      ];
      break;

    case "student-attendance": {
      const dates = monthDateHeaders(month);
      const students = await prisma.student.findMany({
        where: { schoolId, status: "ACTIVE" },
        include: { class: true, section: true },
        orderBy: [{ class: { name: "asc" } }, { section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }],
      });
      rows = [
        ["admissionNumber", "name", "class", ...dates],
        ...students.map((s) => [s.admissionNumber, `${s.firstName} ${s.lastName}`, `${s.class.name}-${s.section.name}`, ...dates.map(() => "")]),
      ];
      filename = `student-attendance-${dates[0]?.slice(0, 7) ?? "register"}.xlsx`;
      break;
    }

    case "staff-attendance": {
      const dates = monthDateHeaders(month);
      const staff = await prisma.staff.findMany({
        where: { schoolId, employmentStatus: "ACTIVE" },
        orderBy: { firstName: "asc" },
      });
      rows = [
        ["employeeId", "name", ...dates],
        ...staff.map((s) => [s.employeeId, `${s.firstName} ${s.lastName}`, ...dates.map(() => "")]),
      ];
      filename = `staff-attendance-${dates[0]?.slice(0, 7) ?? "register"}.xlsx`;
      break;
    }

    case "opening-balances": {
      const students = await prisma.student.findMany({
        where: { schoolId, status: "ACTIVE" },
        include: { class: true, section: true },
        orderBy: [{ class: { name: "asc" } }, { section: { name: "asc" } }, { firstName: "asc" }],
      });
      const due = todayUtc().toISOString().slice(0, 10);
      rows = [
        ["admissionNumber", "name", "class", "amount", "dueDate", "category", "label", "remarks"],
        ...students.map((s) => [s.admissionNumber, `${s.firstName} ${s.lastName}`, `${s.class.name}-${s.section.name}`, "", due, "", "", ""]),
      ];
      break;
    }

    case "fee-payments": {
      const years = await prisma.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "desc" } });
      const current = years.find((y) => y.isActive) ?? years[0];
      const past = years.find((y) => y.id !== current?.id);
      rows = [
        ["admissionNumber", "amount", "paymentDate", "mode", "referenceNumber", "remarks", "academicYear"],
        ["2025001", "15000", "2026-04-10", "CASH", "OLD-RCPT-1042", "Q1 tuition", current?.name ?? ""],
        ["2025002", "8000", "2026-05-02", "UPI", "UPI-4432188", "", ""],
        ...(past ? [["2025001", "24000", past.startDate.toISOString().slice(0, 10), "CASH", "OLD-RCPT-0310", "Full year tuition", past.name]] : []),
      ];
      break;
    }

    default:
      return NextResponse.json({ error: "Unknown template" }, { status: 404 });
  }

  const [header = [], ...body] = rows;
  return new NextResponse(buildXlsx({ name: "Import", header: header.map(String), rows: body }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
