import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { buildStudentFeeLedger, parseFeeLedgerFilters } from "@/lib/fees";
import { buildXlsx, XLSX_MIME } from "@/lib/xlsx";
import { balanceLabel } from "@/components/fees/fee-overview";

export const dynamic = "force-dynamic";

/**
 * The /fees student ledger as a spreadsheet, honouring the same search /
 * class / section / balance filters as the page. Staff only — parents and
 * students have fees.view for their own fees, not the whole school's.
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("fees.view", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const { schoolId, role } = auth.session;
  if (role === "PARENT" || role === "STUDENT") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const year =
    (await prisma.academicYear.findFirst({ where: { schoolId, isActive: true } })) ??
    (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } }));
  if (!year) return NextResponse.json({ error: "No academic year configured" }, { status: 404 });

  const { searchParams } = new URL(request.url);
  const ledger = await buildStudentFeeLedger(schoolId, year.id, parseFeeLedgerFilters((k) => searchParams.get(k)));

  const header = ["Admission No.", "Student", "Class", "Payable (₹)", "Paid (₹)", "Outstanding (₹)", "Status"];
  const rows = ledger.map((r) => [
    r.admissionNumber,
    r.name,
    r.className,
    Math.round(r.payable * 100) / 100,
    Math.round(r.paid * 100) / 100,
    Math.round(r.outstanding * 100) / 100,
    balanceLabel(r),
  ]);

  const filename = `student-fees-${year.name.replace(/[^\w-]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new NextResponse(buildXlsx({ name: "Student fees", header, rows }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
