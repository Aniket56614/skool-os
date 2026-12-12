import { NextResponse } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { STUDENT_COLUMNS, toColumnRow } from "@/lib/import-columns";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";

export async function GET() {
  const auth = await authorizeRoute("students.import");
  if (!auth.ok) return auth.response;

  const example = toColumnRow(STUDENT_COLUMNS, {
    admissionNumber: "2025001",
    firstName: "Aarav",
    lastName: "Sharma",
    dob: "2015-06-12",
    gender: "MALE",
    className: "Class 5",
    sectionName: "A",
    rollNumber: "1",
    admissionDate: "2025-04-01",
    phone: "",
    email: "",
    guardianName: "Rohan Sharma",
    guardianPhone: "9876543210",
    guardianRelation: "Father",
    guardianEmail: "rohan.sharma@example.com",
  });

  return new NextResponse(buildXlsx({ name: "Students", header: STUDENT_COLUMNS.map((c) => c.label), rows: [example] }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="student-import-template.xlsx"`,
    },
  });
}
