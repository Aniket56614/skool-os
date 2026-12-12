import Link from "next/link";
import { requirePermission, requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { fixedEarnings, monthLabel, RUN_STATUS_LABELS, RUN_STATUS_TONES } from "@/lib/payroll";
import { generatePayroll } from "@/actions/payroll";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { PayrollTabs, inr } from "@/components/payroll/payslip";
import { monthOptions } from "@/components/payroll/fields";
import { Banknote, FileText, IndianRupee, Send, UserX, Users } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PayrollPage() {
  const session = await requireUser();
  if (roleCan(session, "payroll.viewOwn") && !roleCan(session, "payroll.manage")) {
    return <MyPayslips schoolId={session.schoolId} staffId={session.staffId} />;
  }
  await requirePermission("payroll.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;

  const [runs, totals, structures, activeStaff] = await Promise.all([
    prisma.payrollRun.findMany({ where: { schoolId }, orderBy: [{ year: "desc" }, { month: "desc" }], take: 24, include: { _count: { select: { payslips: true } } } }),
    prisma.payslip.groupBy({ by: ["runId"], where: { schoolId }, _sum: { netPay: true } }),
    prisma.salaryStructure.findMany({
      where: { schoolId, staff: { employmentStatus: "ACTIVE" } },
      select: { basic: true, da: true, hra: true, conveyance: true, otherAllowance: true },
    }),
    prisma.staff.count({ where: { schoolId, employmentStatus: "ACTIVE" } }),
  ]);

  const netByRun = new Map(totals.map((t) => [t.runId, Number(t._sum.netPay ?? 0)]));
  const monthlyBill = structures.reduce(
    (s, x) => s + fixedEarnings({ basic: Number(x.basic), da: Number(x.da), hra: Number(x.hra), conveyance: Number(x.conveyance), otherAllowance: Number(x.otherAllowance), pf: 0, esi: 0, professionalTax: 0, tds: 0, otherDeduction: 0 }),
    0
  );
  const missing = activeStaff - structures.length;
  const months = monthOptions();
  const taken = new Set(runs.map((r) => `${r.year}-${String(r.month).padStart(2, "0")}`));
  const free = months.filter((m) => !taken.has(m.value));
  const thisMonth = months[1]?.value;
  const lastRun = runs[0];

  return (
    <div>
      <PageHeader
        title="Payroll"
        description="Monthly salaries, with loss of pay worked out from unpaid leave and absences."
        icon={Banknote}
        actions={
          <>
            {roleCan(session, "payroll.payout") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/payroll/payouts">
                  <Send className="h-4 w-4" /> Online payouts
                </Link>
              </Button>
            ) : null}
            {free.length ? (
            <FormDialog
              title="Draft a month's payroll"
              mode="add"
              addLabel="Run payroll"
              submitLabel="Draft payroll"
              fields={[{ name: "month", label: "Month", type: "select", required: true, options: free, hint: "Pay slips are made for every active staff member with a salary set up." }]}
              initial={{ month: free.some((m) => m.value === thisMonth) ? thisMonth : free[0].value }}
              action={generatePayroll}
            />
            ) : null}
          </>
        }
      />
      <PayrollTabs active="runs" />

      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <KpiCard index={0} label="Monthly salary bill" value={Math.round(monthlyBill)} prefix="₹" format="compact" icon={IndianRupee} tone="info" context="Gross, before deductions" />
        <KpiCard index={1} label="Staff on payroll" value={structures.length} icon={Users} tone="violet" context={`of ${activeStaff} active staff`} />
        <KpiCard index={2} label="Salary not set" value={missing} href="/payroll/salaries?show=missing" icon={UserX} tone={missing > 0 ? "warning" : "success"} />
        <KpiCard
          index={3}
          label={lastRun ? `Net paid · ${monthLabel(lastRun.year, lastRun.month).split(" ")[0]}` : "Last payroll"}
          value={Math.round(lastRun ? (netByRun.get(lastRun.id) ?? 0) : 0)}
          prefix="₹"
          format="compact"
          icon={FileText}
          tone="success"
          href={lastRun ? `/payroll/runs/${lastRun.id}` : undefined}
        />
      </div>

      {runs.length === 0 ? (
        <EmptyState
          icon={Banknote}
          title="No payroll yet"
          description={structures.length ? "Press Run payroll to draft this month's pay slips. You can check and adjust them before finalizing." : "Start by setting each staff member's salary under the Salaries tab."}
          action={
            structures.length ? undefined : (
              <Button asChild size="sm">
                <Link href="/payroll/salaries">Set up salaries</Link>
              </Button>
            )
          }
        />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right max-sm:hidden">Staff</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">
                    <Link href={`/payroll/runs/${r.id}`} className="hover:underline">
                      {monthLabel(r.year, r.month)}
                    </Link>
                    <span className="block text-xs font-normal text-muted-foreground">{r.workingDays} working days</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={r.status} label={RUN_STATUS_LABELS[r.status]} tone={RUN_STATUS_TONES[r.status]} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">{r._count.payslips}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{inr(netByRun.get(r.id) ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

/** Staff see only their own slips, and only once a month's payroll is finalized. */
async function MyPayslips({ schoolId, staffId }: { schoolId: string | null; staffId: string | null }) {
  const slips =
    schoolId && staffId
      ? await prisma.payslip.findMany({
          where: { schoolId, staffId, run: { status: { in: ["FINALIZED", "PAID"] } } },
          include: { run: { select: { year: true, month: true, status: true } } },
          orderBy: [{ run: { year: "desc" } }, { run: { month: "desc" } }],
          take: 24,
        })
      : [];

  return (
    <div>
      <PageHeader title="My Pay Slips" description="Your monthly pay slips, ready to view or print." icon={Banknote} />
      {slips.length === 0 ? (
        <EmptyState icon={FileText} title="No pay slips yet" description="Your pay slip appears here once the school finalizes a month's payroll." />
      ) : (
        <ul className="surface divide-y overflow-hidden">
          {slips.map((s) => (
            <li key={s.id}>
              <Link href={`/payroll/payslips/${s.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised">
                <div className="min-w-0">
                  <p className="text-[0.9375rem] font-medium">{monthLabel(s.run.year, s.run.month)}</p>
                  <p className="text-[0.8125rem] text-muted-foreground">
                    {s.run.status === "PAID" ? "Paid" : "Processing"}
                    {Number(s.lopDays) > 0 ? ` · ${Number(s.lopDays)} day(s) loss of pay` : ""}
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">{inr(Number(s.netPay))}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
