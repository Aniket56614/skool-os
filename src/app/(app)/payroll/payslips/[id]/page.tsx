import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { ProfileBackLink } from "@/components/shared/profile";
import { PrintButton } from "@/components/fees/print-button";
import { PayslipDocument, PayslipPrintStyles, payslipInclude } from "@/components/payroll/payslip";

export const dynamic = "force-dynamic";

/** One pay slip. Payroll managers can open any; staff only their own, and only once finalized. */
export default async function PayslipPage({ params }: PageProps<"/payroll/payslips/[id]">) {
  const session = await requireUser();
  const schoolId = session.schoolId;
  if (!schoolId) notFound();
  const canManage = roleCan(session, "payroll.manage");
  if (!canManage && !roleCan(session, "payroll.viewOwn")) notFound();
  const { id } = await params;

  const slip = await prisma.payslip.findFirst({
    where: canManage ? { id, schoolId } : { id, schoolId, staffId: session.staffId ?? "__none__", run: { status: { in: ["FINALIZED", "PAID"] } } },
    include: payslipInclude,
  });
  if (!slip) notFound();
  const school = await prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, logoUrl: true, address: true, city: true, state: true, pincode: true } });

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <ProfileBackLink href={canManage ? `/payroll/runs/${slip.runId}` : "/payroll"} label={canManage ? "Back to payroll" : "My pay slips"} />
        <PrintButton />
      </div>
      <div id="payslips-print" className="overflow-x-auto">
        <div className="min-w-[560px] print:min-w-0">
          <PayslipDocument slip={slip} school={school} />
        </div>
      </div>
      <PayslipPrintStyles />
    </div>
  );
}
