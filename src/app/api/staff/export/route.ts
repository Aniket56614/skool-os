import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import type { EmploymentStatus, Prisma } from "@prisma/client";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";
import { STAFF_COLUMNS, toColumnRow } from "@/lib/import-columns";

/** Exports staff in the import template's columns, so the file can be edited and imported back. */
export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("staff.view", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const departmentId = searchParams.get("departmentId") ?? "ALL";
  // Comma-separated ids export just those rows (the current page or a selection).
  const ids = searchParams.get("ids")?.split(",").filter(Boolean);

  const where: Prisma.StaffWhereInput = {
    schoolId: session.schoolId,
    ...(ids ? { id: { in: ids } } : {}),
    ...(status !== "ALL" ? { employmentStatus: status as EmploymentStatus } : {}),
    ...(departmentId !== "ALL" ? { departmentId } : {}),
    ...(q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
            { employeeId: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const staff = await prisma.staff.findMany({
    where,
    include: { department: true, user: true, subjects: { include: { subject: true } } },
    orderBy: { employeeId: "asc" },
  });

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const rows = staff.map((s) =>
    toColumnRow(STAFF_COLUMNS, {
      employeeId: s.employeeId,
      firstName: s.firstName,
      lastName: s.lastName,
      email: s.email ?? s.user.email,
      phone: s.phone ?? s.user.phone,
      role: s.user.role,
      designation: s.designation,
      department: s.department?.name,
      gender: s.gender,
      dob: s.dob ? iso(s.dob) : "",
      joiningDate: iso(s.joiningDate),
      subjects: s.subjects.map((x) => x.subject.code).join("; "),
      address: s.address,
    })
  );

  return new NextResponse(buildXlsx({ name: "Staff", header: STAFF_COLUMNS.map((c) => c.label), rows }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="staff-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
