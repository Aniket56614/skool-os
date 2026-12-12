import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import type { Prisma, StudentStatus } from "@prisma/client";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";
import { STUDENT_COLUMNS, toColumnRow } from "@/lib/import-columns";

/** Exports students in the import template's columns, so the file can be edited and imported back. */

export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("students.view", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const { session } = auth;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const classId = searchParams.get("classId") ?? "ALL";
  const sectionId = searchParams.get("sectionId") ?? "ALL";
  // Comma-separated ids export just those rows (the current page or a selection).
  const ids = searchParams.get("ids")?.split(",").filter(Boolean);

  const where: Prisma.StudentWhereInput = {
    schoolId: session.schoolId,
    ...(ids ? { id: { in: ids } } : {}),
    ...(status !== "ALL" ? { status: status as StudentStatus } : {}),
    ...(classId !== "ALL" ? { classId } : {}),
    ...(sectionId !== "ALL" ? { sectionId } : {}),
    ...(q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
            { admissionNumber: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const students = await prisma.student.findMany({
    where,
    include: {
      class: true,
      section: true,
      guardians: { include: { guardian: true }, where: { isPrimary: true }, take: 1 },
    },
    orderBy: { admissionNumber: "asc" },
  });

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const rows = students.map((s) => {
    const guardian = s.guardians[0]?.guardian;
    return toColumnRow(STUDENT_COLUMNS, {
      admissionNumber: s.admissionNumber,
      firstName: s.firstName,
      lastName: s.lastName,
      dob: iso(s.dob),
      gender: s.gender,
      className: s.class.name,
      sectionName: s.section.name,
      rollNumber: s.rollNumber,
      admissionDate: iso(s.admissionDate),
      phone: s.phone,
      email: s.email,
      guardianName: guardian ? `${guardian.firstName} ${guardian.lastName}`.trim() : "",
      guardianPhone: guardian?.phone,
      guardianRelation: guardian?.relation,
      guardianEmail: guardian?.email,
    });
  });

  return new NextResponse(buildXlsx({ name: "Students", header: STUDENT_COLUMNS.map((c) => c.label), rows }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="students-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
