import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { monthLabel } from "@/lib/payroll";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { PrintButton } from "@/components/fees/print-button";
import { PayslipDocument, PayslipPrintStyles, payslipInclude } from "@/components/payroll/payslip";
import { Printer } from "lucide-react";

export const dynamic = "force-dynamic";

/** Every pay slip in a run, one per printed page. */
export default async function PrintRunPage({ params }: PageProps<"/payroll/runs/[id]/print">) {
  const session = await requirePermission("payroll.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const { id } = await params;

  const [run, school] = await Promise.all([
    prisma.payrollRun.findFirst({
      where: { id, schoolId },
      include: { payslips: { include: payslipInclude, orderBy: [{ staff: { firstName: "asc" } }, { staff: { lastName: "asc" } }] } },
    }),
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, logoUrl: true, address: true, city: true, state: true, pincode: true } }),
  ]);
  if (!run) notFound();

  return (
    <div>
      <ProfileBackLink href={`/payroll/runs/${run.id}`} label={`Payroll — ${monthLabel(run.year, run.month)}`} />
      <PageHeader
        icon={Printer}
        title={`Pay slips — ${monthLabel(run.year, run.month)}`}
        description={`${run.payslips.length} slip${run.payslips.length === 1 ? "" : "s"} · each prints on its own page${run.status === "DRAFT" ? " · draft, figures may still change" : ""}`}
        actions={<PrintButton />}
      />
      <div id="payslips-print" className="space-y-6">
        {run.payslips.map((p) => (
          <PayslipDocument key={p.id} slip={p} school={school} />
        ))}
      </div>
      <PayslipPrintStyles />
    </div>
  );
}
