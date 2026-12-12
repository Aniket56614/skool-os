import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { lopBreakdown, monthLabel, RUN_STATUS_LABELS, RUN_STATUS_TONES } from "@/lib/payroll";
import { adjustPayslip, deletePayrollRun, finalizePayroll, markPayrollPaid, recalculatePayroll, reopenPayroll } from "@/actions/payroll";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { RunActionButton } from "@/components/library/run-action-button";
import { inr } from "@/components/payroll/payslip";
import { adjustFields, markPaidFields } from "@/components/payroll/fields";
import { RefreshPayoutsButton, SendSalariesDialog } from "@/components/payroll/send-salaries-dialog";
import { IN_FLIGHT, PAYOUT_STATUS_LABELS, PAYOUT_STATUS_TONES, RETRYABLE, payoutTarget } from "@/lib/payroll-payouts";
import { roleCan } from "@/lib/rbac";
import { Banknote, CalendarMinus, IndianRupee, Printer, Users } from "lucide-react";

export const dynamic = "force-dynamic";

function daysAgo(n: number) {
  return new Date(Date.now() - n * 86_400_000);
}

const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export default async function PayrollRunPage({ params }: PageProps<"/payroll/runs/[id]">) {
  const session = await requirePermission("payroll.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const { id } = await params;

  const [run, payoutAccount] = await Promise.all([
    prisma.payrollRun.findFirst({
      where: { id, schoolId },
      include: {
        payslips: {
          include: {
            staff: {
              select: {
                firstName: true,
                lastName: true,
                employeeId: true,
                designation: true,
                salaryStructure: { select: { payoutMethod: true, bankAccount: true, ifsc: true, upiId: true, payoutDetailsChangedAt: true, payoutDetailsChangedBy: true } },
              },
            },
            // The latest payout, for its failure reason.
            payouts: { orderBy: { createdAt: "desc" }, take: 1, select: { failureReason: true, destination: true, utr: true } },
          },
          orderBy: [{ staff: { firstName: "asc" } }, { staff: { lastName: "asc" } }],
        },
      },
    }),
    prisma.schoolPayoutAccount.findUnique({ where: { schoolId }, select: { enabled: true, keyId: true } }),
  ]);
  if (!run) notFound();

  // Online payouts: only the admin, principal and vice principal send, never while "viewing as".
  const canSend = roleCan(session, "payroll.payout") && !session.impersonatorId && !!payoutAccount?.enabled && run.status === "FINALIZED";
  const unsent = run.payslips.filter((p) => Number(p.netPay) > 0 && (!p.payoutStatus || RETRYABLE.includes(p.payoutStatus)));
  const targets = unsent.map((p) => ({ p, name: `${p.staff.firstName} ${p.staff.lastName}`, t: payoutTarget(p.staff.salaryStructure ? { ...p.staff.salaryStructure } : null, "") }));
  const readyRows = targets.filter((x) => x.t.ok);
  const monthAgo = daysAgo(30);
  const recentlyChanged = readyRows.flatMap(({ p, name }) => {
    const s = p.staff.salaryStructure;
    return s?.payoutDetailsChangedAt && s.payoutDetailsChangedAt > monthAgo
      ? [{ name, detail: `changed ${s.payoutDetailsChangedAt.toLocaleDateString("en-IN")}${s.payoutDetailsChangedBy ? ` by ${s.payoutDetailsChangedBy}` : ""}` }]
      : [];
  });
  const anySent = run.payslips.some((p) => p.payoutStatus);
  const inFlight = run.payslips.some((p) => p.payoutStatus && IN_FLIGHT.includes(p.payoutStatus));

  const label = monthLabel(run.year, run.month);
  const draft = run.status === "DRAFT";
  const sum = (k: "grossEarnings" | "totalDeductions" | "netPay" | "lopDeduction") => run.payslips.reduce((s, p) => s + Number(p[k]), 0);
  const lopStaff = run.payslips.filter((p) => Number(p.lopDays) > 0).length;

  return (
    <div>
      <ProfileBackLink href="/payroll" label="All payroll" />
      <PageHeader
        title={`Payroll — ${label}`}
        description={`${run.workingDays} working days · ${run.payslips.length} staff${run.paidOn ? ` · paid on ${run.paidOn.toLocaleDateString("en-IN", { timeZone: "UTC" })}` : ""}`}
        icon={Banknote}
        actions={
          <>
            {draft ? (
              <>
                <RunActionButton label="Delete draft" pendingLabel="Deleting…" confirmMessage={`Delete the ${label} draft and all its pay slips?`} action={deletePayrollRun.bind(null, run.id)} />
                <RunActionButton
                  label="Recalculate"
                  pendingLabel="Recalculating…"
                  confirmMessage="Rebuild every slip from current salaries, leave and attendance? Manual adjustments will be lost."
                  action={recalculatePayroll.bind(null, run.id)}
                />
              </>
            ) : null}
            {run.status === "FINALIZED" ? <RunActionButton label="Reopen" pendingLabel="Reopening…" confirmMessage="Reopen for changes? Staff won't see their slips until you finalize again." action={reopenPayroll.bind(null, run.id)} /> : null}
            {run.payslips.length ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/payroll/runs/${run.id}/print`}>
                  <Printer className="h-4 w-4" /> Print all
                </Link>
              </Button>
            ) : null}
            {draft && run.payslips.length ? (
              <RunActionButton label="Finalize" pendingLabel="Finalizing…" confirmMessage={`Finalize ${label}? Staff will be able to see their pay slips.`} action={finalizePayroll.bind(null, run.id)} />
            ) : null}
            {inFlight ? <RefreshPayoutsButton runId={run.id} /> : null}
            {canSend && unsent.length ? (
              <SendSalariesDialog
                runId={run.id}
                monthLabel={label}
                ready={{ count: readyRows.length, total: Math.round(readyRows.reduce((n, x) => n + Number(x.p.netPay), 0) * 100) / 100 }}
                missing={targets.flatMap((x) => (x.t.ok ? [] : [{ name: x.name, reason: x.t.reason }]))}
                recentlyChanged={recentlyChanged}
                testMode={payoutAccount!.keyId.startsWith("rzp_test_")}
                retry={anySent}
              />
            ) : null}
            {run.status === "FINALIZED" && !inFlight ? (
              <FormDialog title="Mark salaries as paid" mode="add" addLabel="Mark paid" submitLabel="Mark paid" fields={markPaidFields} initial={{ paidOn: new Date().toISOString().slice(0, 10) }} action={markPayrollPaid.bind(null, run.id)} />
            ) : null}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={run.status} label={RUN_STATUS_LABELS[run.status]} tone={RUN_STATUS_TONES[run.status]} />
          <span className="text-sm text-muted-foreground">
            {draft ? "Check each slip and adjust if needed, then finalize. Staff can't see drafts." : run.status === "FINALIZED" ? "Staff can now see their pay slips." : "Salaries paid. This month is locked."}
          </span>
        </div>
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <KpiCard index={0} label="Gross earnings" value={Math.round(sum("grossEarnings"))} prefix="₹" format="compact" icon={IndianRupee} tone="info" />
        <KpiCard index={1} label="Deductions" value={Math.round(sum("totalDeductions"))} prefix="₹" format="compact" icon={IndianRupee} tone="violet" />
        <KpiCard index={2} label="Net pay" value={Math.round(sum("netPay"))} prefix="₹" format="compact" icon={Banknote} tone="success" />
        <KpiCard index={3} label="Loss of pay" value={Math.round(sum("lopDeduction"))} prefix="₹" format="compact" icon={CalendarMinus} tone={lopStaff ? "warning" : "success"} context={`${lopStaff} staff affected`} />
      </div>

      {run.payslips.length === 0 ? (
        <EmptyState icon={Users} title="No pay slips" description="Press Recalculate to build slips for staff with a salary set up." />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff member</TableHead>
                <TableHead className="text-right">Loss of pay</TableHead>
                <TableHead className="text-right max-md:hidden">Gross</TableHead>
                <TableHead className="text-right max-md:hidden">Deductions</TableHead>
                <TableHead className="text-right">Net pay</TableHead>
                {anySent ? <TableHead>Payment</TableHead> : null}
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {run.payslips.map((p) => {
                const lop = Number(p.lopDays);
                const why = lopBreakdown({ preJoiningDays: Number(p.preJoiningDays), unpaidLeaveDays: Number(p.unpaidLeaveDays), absentDays: Number(p.absentDays), lopDays: lop });
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      {p.staff.firstName} {p.staff.lastName}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {p.staff.employeeId} · {p.staff.designation}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {lop > 0 ? <span className="font-medium text-amber">{days(lop)}d</span> : <span className="text-muted-foreground">—</span>}
                      {why.parts.length || why.adjusted ? (
                        <span className="block text-xs text-muted-foreground">{[...why.parts.map((s) => s.replace(" without approved leave", "")), ...(why.adjusted ? ["adjusted"] : [])].join(" · ")}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums max-md:hidden">{inr(Number(p.grossEarnings))}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground max-md:hidden">{inr(Number(p.totalDeductions))}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{inr(Number(p.netPay))}</TableCell>
                    {anySent ? (
                      <TableCell>
                        {p.payoutStatus ? (
                          <>
                            <StatusBadge status={p.payoutStatus} label={PAYOUT_STATUS_LABELS[p.payoutStatus]} tone={PAYOUT_STATUS_TONES[p.payoutStatus]} />
                            <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                              {p.payoutStatus === "PROCESSED" && p.payouts[0]?.utr ? `UTR ${p.payouts[0].utr}` : p.payouts[0]?.destination}
                            </span>
                            {p.payouts[0]?.failureReason && RETRYABLE.includes(p.payoutStatus) ? <span className="block max-w-56 text-xs text-destructive">{p.payouts[0].failureReason}</span> : null}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">Not sent</span>
                        )}
                      </TableCell>
                    ) : null}
                    <TableCell>
                      <div className="flex justify-end gap-1.5">
                        {draft ? (
                          <FormDialog
                            title={`Adjust — ${p.staff.firstName} ${p.staff.lastName}`}
                            mode="edit"
                            fields={adjustFields}
                            initial={{ lopDays: String(lop), bonus: String(Number(p.bonus)), otherDeduction: String(Number(p.otherDeduction)), note: p.note ?? "" }}
                            action={adjustPayslip.bind(null, p.id)}
                          />
                        ) : null}
                        <Button asChild variant="ghost" size="icon-sm" aria-label={`Pay slip for ${p.staff.firstName} ${p.staff.lastName}`}>
                          <Link href={`/payroll/payslips/${p.id}`}>
                            <Printer className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
