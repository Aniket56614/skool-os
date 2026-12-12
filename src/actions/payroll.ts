"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { personLabel, recordAudit } from "@/lib/audit";
import { computePay, monthLabel, parseMonth } from "@/lib/payroll";
import { buildPayslips, salaryFigures } from "@/lib/payroll-build";
import { IN_FLIGHT, RETRYABLE } from "@/lib/payroll-payouts";
import { markPaidSchema, payrollMonthSchema, payslipAdjustSchema, salaryStructureSchema, type FormValues } from "@/lib/validations/payroll";
import type { ActionResult } from "./auth";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const firstIssue = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Invalid input.";

function revalidatePayroll(runId?: string) {
  revalidatePath("/payroll");
  revalidatePath("/payroll/salaries");
  if (runId) revalidatePath(`/payroll/runs/${runId}`);
}

// ---------------------------------------------------------------------------
// Salary structures
// ---------------------------------------------------------------------------

export async function saveSalaryStructure(staffId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("payroll.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = salaryStructureSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;

  const staff = await prisma.staff.findFirst({ where: { id: staffId, schoolId: session.schoolId }, include: { salaryStructure: true } });
  if (!staff) return { error: "Staff member not found." };

  const data = {
    basic: d.basic,
    da: d.da,
    hra: d.hra,
    conveyance: d.conveyance,
    otherAllowance: d.otherAllowance,
    pf: d.pf,
    esi: d.esi,
    professionalTax: d.professionalTax,
    tds: d.tds,
    otherDeduction: d.otherDeduction,
    bankName: blank(d.bankName),
    bankAccount: blank(d.bankAccount),
    ifsc: blank(d.ifsc),
    pan: blank(d.pan),
    upiId: blank(d.upiId)?.toLowerCase() ?? null,
    payoutMethod: d.payoutMethod,
  };
  // Where salary is sent changing is what a payout fraud looks like: stamp it, so senders see it before paying.
  const prev = staff.salaryStructure;
  const payoutChanged =
    !!prev && (prev.bankAccount !== data.bankAccount || prev.ifsc !== data.ifsc || prev.upiId !== data.upiId || prev.payoutMethod !== data.payoutMethod);
  const saved = await prisma.salaryStructure.upsert({
    where: { staffId: staff.id },
    create: { schoolId: session.schoolId, staffId: staff.id, ...data },
    update: payoutChanged ? { ...data, payoutDetailsChangedAt: new Date(), payoutDetailsChangedBy: session.name || session.email } : data,
  });
  await recordAudit(session, {
    action: staff.salaryStructure ? "UPDATE" : "CREATE",
    entityType: "SalaryStructure",
    entityId: saved.id,
    entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
    before: staff.salaryStructure,
    after: saved,
  });
  revalidatePayroll();
  return { success: `Salary saved for ${personLabel(staff)}.` };
}

/** Clears a staff member's salary so future payroll runs skip them. Payslips already generated keep their own figures. */
export async function deleteSalaryStructure(staffId: string): Promise<ActionResult> {
  const session = await assertPermission("payroll.manage");
  if (!session.schoolId) return { error: "No school context." };
  const staff = await prisma.staff.findFirst({ where: { id: staffId, schoolId: session.schoolId }, include: { salaryStructure: true } });
  if (!staff?.salaryStructure) return { error: "No salary is set for this staff member." };

  await prisma.salaryStructure.delete({ where: { id: staff.salaryStructure.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "SalaryStructure",
    entityId: staff.salaryStructure.id,
    entityLabel: `${personLabel(staff)} (${staff.employeeId})`,
    before: staff.salaryStructure,
  });
  revalidatePayroll();
  return { success: `Salary cleared for ${personLabel(staff)}.` };
}

// ---------------------------------------------------------------------------
// Payroll runs
// ---------------------------------------------------------------------------

export async function generatePayroll(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("payroll.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;
  const parsed = payrollMonthSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { year, month } = parseMonth(parsed.data.month);
  const label = monthLabel(year, month);

  const existing = await prisma.payrollRun.findUnique({ where: { schoolId_year_month: { schoolId, year, month } }, select: { id: true } });
  if (existing) return { error: `Payroll for ${label} already exists. Open it to recalculate or edit.` };

  const { rows, workingDays } = await buildPayslips(prisma, schoolId, year, month);
  if (rows.length === 0) return { error: "No active staff have a salary set up yet. Add salaries under the Salaries tab first." };

  await prisma.$transaction(async (tx) => {
    const run = await tx.payrollRun.create({ data: { schoolId, year, month, workingDays } });
    await tx.payslip.createMany({ data: rows.map((r) => ({ ...r, runId: run.id })) });
    await recordAudit(session, { action: "CREATE", entityType: "PayrollRun", entityId: run.id, entityLabel: label, after: run, description: `${rows.length} pay slip(s) generated` }, tx);
  });
  revalidatePayroll();
  return { success: `${label} payroll drafted for ${rows.length} staff.` };
}

async function loadRun(runId: string) {
  const session = await assertPermission("payroll.manage");
  if (!session.schoolId) return { error: "No school context." } as const;
  const run = await prisma.payrollRun.findFirst({ where: { id: runId, schoolId: session.schoolId } });
  if (!run) return { error: "Payroll run not found." } as const;
  return { session, schoolId: session.schoolId, run, label: monthLabel(run.year, run.month) };
}

/** Throws away a draft's slips and recalculates them from today's salaries, leave and attendance. */
export async function recalculatePayroll(runId: string): Promise<ActionResult> {
  const ctx = await loadRun(runId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.run.status !== "DRAFT") return { error: "Only a draft payroll can be recalculated. Reopen it first." };

  const { rows, workingDays } = await buildPayslips(prisma, ctx.schoolId, ctx.run.year, ctx.run.month);
  if (rows.length === 0) return { error: "No active staff have a salary set up." };
  await prisma.$transaction(async (tx) => {
    await tx.payslip.deleteMany({ where: { runId: ctx.run.id } });
    await tx.payslip.createMany({ data: rows.map((r) => ({ ...r, runId: ctx.run.id })) });
    const saved = await tx.payrollRun.update({ where: { id: ctx.run.id }, data: { workingDays } });
    await recordAudit(ctx.session, { action: "UPDATE", entityType: "PayrollRun", entityId: ctx.run.id, entityLabel: ctx.label, before: ctx.run, after: saved, description: `Recalculated: ${rows.length} pay slip(s); manual adjustments were reset` }, tx);
  });
  revalidatePayroll(ctx.run.id);
  return { success: `Recalculated ${rows.length} pay slips.` };
}

export async function adjustPayslip(payslipId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("payroll.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = payslipAdjustSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const slip = await prisma.payslip.findFirst({
    where: { id: payslipId, schoolId: session.schoolId },
    include: { run: { select: { status: true } }, staff: { select: { firstName: true, lastName: true } } },
  });
  if (!slip) return { error: "Pay slip not found." };
  if (slip.run.status !== "DRAFT") return { error: "This payroll is finalized. Reopen it to make changes." };
  if (parsed.data.lopDays > slip.workingDays) return { error: `Loss-of-pay days can't be more than the ${slip.workingDays} working days.` };

  const pay = computePay(salaryFigures(slip), { workingDays: slip.workingDays, lopDays: parsed.data.lopDays, bonus: parsed.data.bonus, otherDeduction: parsed.data.otherDeduction });
  const updated = await prisma.payslip.update({
    where: { id: slip.id },
    data: {
      lopDays: pay.lopDays,
      lopDeduction: pay.lopDeduction,
      bonus: pay.bonus,
      otherDeduction: pay.otherDeduction,
      grossEarnings: pay.grossEarnings,
      totalDeductions: pay.totalDeductions,
      netPay: pay.netPay,
      note: blank(parsed.data.note),
    },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "Payslip", entityId: slip.id, entityLabel: personLabel(slip.staff), before: slip, after: updated });
  revalidatePayroll(slip.runId);
  return { success: `Pay slip updated. Net pay ₹${pay.netPay.toLocaleString("en-IN")}.` };
}

export async function finalizePayroll(runId: string): Promise<ActionResult> {
  const ctx = await loadRun(runId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.run.status !== "DRAFT") return { error: "This payroll is already finalized." };
  const count = await prisma.payslip.count({ where: { runId: ctx.run.id } });
  if (count === 0) return { error: "There are no pay slips to finalize." };

  const saved = await prisma.payrollRun.update({ where: { id: ctx.run.id }, data: { status: "FINALIZED", finalizedAt: new Date() } });
  await recordAudit(ctx.session, { action: "UPDATE", entityType: "PayrollRun", entityId: ctx.run.id, entityLabel: ctx.label, before: ctx.run, after: saved, description: "Finalized: staff can now see their pay slips" });
  revalidatePayroll(ctx.run.id);
  return { success: `${ctx.label} payroll finalized. Staff can now see their pay slips.` };
}

export async function reopenPayroll(runId: string): Promise<ActionResult> {
  const ctx = await loadRun(runId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.run.status === "PAID") return { error: "Salaries for this month are marked as paid, so it can't be reopened." };
  if (ctx.run.status === "DRAFT") return { error: "This payroll is already a draft." };
  const sent = await prisma.salaryPayout.count({ where: { runId: ctx.run.id, status: { notIn: RETRYABLE } } });
  if (sent > 0) return { error: `${sent} salar${sent === 1 ? "y has" : "ies have"} already been sent online for this month, so it can't be reopened.` };

  const saved = await prisma.payrollRun.update({ where: { id: ctx.run.id }, data: { status: "DRAFT", finalizedAt: null } });
  await recordAudit(ctx.session, { action: "UPDATE", entityType: "PayrollRun", entityId: ctx.run.id, entityLabel: ctx.label, before: ctx.run, after: saved, description: "Reopened for changes" });
  revalidatePayroll(ctx.run.id);
  return { success: `${ctx.label} payroll reopened. Staff won't see these slips until it is finalized again.` };
}

export async function markPayrollPaid(runId: string, values: FormValues): Promise<ActionResult> {
  const ctx = await loadRun(runId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.run.status !== "FINALIZED") return { error: ctx.run.status === "PAID" ? "Already marked as paid." : "Finalize the payroll before marking it paid." };
  const parsed = markPaidSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const inFlight = await prisma.salaryPayout.count({ where: { runId: ctx.run.id, status: { in: IN_FLIGHT } } });
  if (inFlight > 0) return { error: `${inFlight} salar${inFlight === 1 ? "y is" : "ies are"} still being sent online. It's marked paid on its own once they all arrive.` };

  const saved = await prisma.payrollRun.update({ where: { id: ctx.run.id }, data: { status: "PAID", paidOn: new Date(`${parsed.data.paidOn}T00:00:00Z`) } });
  await recordAudit(ctx.session, { action: "UPDATE", entityType: "PayrollRun", entityId: ctx.run.id, entityLabel: ctx.label, before: ctx.run, after: saved });
  revalidatePayroll(ctx.run.id);
  return { success: `${ctx.label} salaries marked as paid.` };
}

export async function deletePayrollRun(runId: string): Promise<ActionResult> {
  const ctx = await loadRun(runId);
  if ("error" in ctx) return { error: ctx.error };
  if (ctx.run.status !== "DRAFT") return { error: "Only a draft payroll can be deleted. Reopen it first." };

  await prisma.$transaction(async (tx) => {
    await tx.payrollRun.delete({ where: { id: ctx.run.id } });
    await recordAudit(ctx.session, { action: "DELETE", entityType: "PayrollRun", entityId: ctx.run.id, entityLabel: ctx.label, before: ctx.run }, tx);
  });
  revalidatePayroll();
  return { success: `${ctx.label} draft deleted.` };
}
