import Link from "next/link";
import { format } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/app-url";
import { monthLabel } from "@/lib/payroll";
import { PAYOUT_STATUS_LABELS, PAYOUT_STATUS_TONES } from "@/lib/payroll-payouts";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { StatusBadge } from "@/components/shared/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { inr } from "@/components/payroll/payslip";
import { PayoutAccountSettings } from "@/components/payroll/payout-account-settings";
import { Send } from "lucide-react";

export const dynamic = "force-dynamic";

/** Connect the school's RazorpayX account, and every salary sent online. School Admin, Principal and Vice Principal only. */
export default async function PayrollPayoutsPage() {
  const session = await requirePermission("payroll.payout");
  const schoolId = session.schoolId;
  if (!schoolId) return null;

  const [account, payouts] = await Promise.all([
    prisma.schoolPayoutAccount.findUnique({ where: { schoolId }, select: { keyId: true, accountNumber: true, enabled: true, webhookSecretEnc: true } }),
    prisma.salaryPayout.findMany({
      where: { schoolId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { run: { select: { id: true, year: true, month: true } }, payslip: { select: { staff: { select: { firstName: true, lastName: true, employeeId: true } } } } },
    }),
  ]);

  return (
    <div>
      <ProfileBackLink href="/payroll" label="All payroll" />
      <PageHeader
        title="Online salary payouts"
        description="Send each month's salaries from the school's RazorpayX account to staff bank accounts or UPI IDs. Only the school admin, principal and vice principal can."
        icon={Send}
      />

      <PayoutAccountSettings
        account={
          account
            ? { keyId: account.keyId, accountLast4: account.accountNumber.slice(-4), testMode: account.keyId.startsWith("rzp_test_"), enabled: account.enabled, webhookSet: !!account.webhookSecretEnc }
            : null
        }
        webhookUrl={`${appUrl()}/api/payroll/razorpayx/${schoolId}`}
      />

      <section aria-labelledby="history-heading" className="mt-10">
        <h2 id="history-heading" className="text-heading">
          Recent payouts
        </h2>
        <p className="mt-0.5 mb-4 text-[0.8125rem] text-muted-foreground">The last 50 salaries sent online, newest first.</p>
        {payouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet. Finalize a month&apos;s payroll, then use Pay salaries online on it.</p>
        ) : (
          <div className="surface overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Staff member</TableHead>
                  <TableHead className="max-md:hidden">Month</TableHead>
                  <TableHead className="max-md:hidden">Sent to</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payouts.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.payslip.staff.firstName} {p.payslip.staff.lastName}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {format(p.createdAt, "d MMM yyyy, h:mm a")}
                        <span className="md:hidden"> · {monthLabel(p.run.year, p.run.month)}</span>
                      </span>
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      <Link href={`/payroll/runs/${p.run.id}`} className="hover:underline">
                        {monthLabel(p.run.year, p.run.month)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground tabular-nums max-md:hidden">{p.destination}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{inr(Number(p.amount))}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.status} label={PAYOUT_STATUS_LABELS[p.status]} tone={PAYOUT_STATUS_TONES[p.status]} />
                      {p.utr ? <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">UTR {p.utr}</span> : null}
                      {p.failureReason ? <span className="mt-0.5 block max-w-56 text-xs text-destructive">{p.failureReason}</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
