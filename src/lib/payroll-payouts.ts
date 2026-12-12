import "server-only";

import type { PayoutMethod, Prisma, SalaryPayout, SalaryPayoutStatus, SalaryStructure } from "@prisma/client";
import { prisma } from "@/lib/db";
import { monthLabel } from "@/lib/payroll";
import { notifyUsers } from "@/lib/notifications";
import { schoolToday } from "@/lib/school-day";
import {
  createContact,
  createFundAccount,
  createPayout,
  fetchPayout,
  payoutMode,
  type PayoutAccount,
  type PayoutDestination,
  type RazorpayPayout,
} from "@/lib/payments/razorpayx";
import { toPaise } from "@/lib/payments/razorpay";

/** Ended without the money arriving: the slip can be sent again. */
export const RETRYABLE: SalaryPayoutStatus[] = ["FAILED", "REVERSED", "REJECTED", "CANCELLED"];
/** Sent and not finished yet. */
export const IN_FLIGHT: SalaryPayoutStatus[] = ["CREATED", "QUEUED", "PENDING", "PROCESSING"];

export const PAYOUT_STATUS_LABELS: Record<SalaryPayoutStatus, string> = {
  CREATED: "Sending",
  QUEUED: "Queued: low balance",
  PENDING: "Awaiting approval",
  PROCESSING: "Processing",
  PROCESSED: "Paid",
  FAILED: "Failed",
  REVERSED: "Returned",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export function mapPayoutStatus(status: RazorpayPayout["status"]): SalaryPayoutStatus {
  const map: Record<RazorpayPayout["status"], SalaryPayoutStatus> = {
    queued: "QUEUED",
    pending: "PENDING",
    processing: "PROCESSING",
    processed: "PROCESSED",
    failed: "FAILED",
    reversed: "REVERSED",
    rejected: "REJECTED",
    cancelled: "CANCELLED",
  };
  return map[status] ?? "PROCESSING";
}

type PayDetails = Pick<SalaryStructure, "payoutMethod" | "bankAccount" | "ifsc" | "upiId">;

/** Where this salary would go, or why it can't be sent online. */
export function payoutTarget(s: PayDetails | null, name: string): { ok: true; to: PayoutDestination; destination: string } | { ok: false; reason: string } {
  if (!s) return { ok: false, reason: "No salary record" };
  if (s.payoutMethod === "UPI") {
    if (!s.upiId) return { ok: false, reason: "No UPI ID" };
    return { ok: true, to: { method: "UPI", name, vpa: s.upiId }, destination: `UPI ${s.upiId}` };
  }
  if (!s.bankAccount || !s.ifsc) return { ok: false, reason: "No bank account / IFSC" };
  return { ok: true, to: { method: "BANK", name, accountNumber: s.bankAccount, ifsc: s.ifsc }, destination: `A/c ••••${s.bankAccount.slice(-4)} · ${s.ifsc}` };
}

/** What a fund account was made for: a different key, method or detail needs a new one. */
export function fundAccountKey(keyId: string, to: PayoutDestination): string {
  return to.method === "BANK" ? `${keyId}|BANK|${to.accountNumber}|${to.ifsc}` : `${keyId}|UPI|${to.vpa.toLowerCase()}`;
}

/** The RazorpayX fund account for a staff member's current details, made (and remembered) on first use. */
async function ensureFundAccount(
  acc: PayoutAccount,
  staff: { id: string; firstName: string; lastName: string; email: string | null; phone: string | null; salaryStructure: SalaryStructure },
  to: PayoutDestination
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const key = fundAccountKey(acc.keyId, to);
  if (staff.salaryStructure.payoutFundAccountId && staff.salaryStructure.payoutFundAccountKey === key) return { ok: true, id: staff.salaryStructure.payoutFundAccountId };
  const contact = await createContact(acc, { name: `${staff.firstName} ${staff.lastName}`, email: staff.email, phone: staff.phone, referenceId: staff.id });
  if (!contact.ok) return { ok: false, error: `Contact: ${contact.error}` };
  const fund = await createFundAccount(acc, contact.data.id, to);
  if (!fund.ok) return { ok: false, error: `Account details: ${fund.error}` };
  await prisma.salaryStructure.update({ where: { id: staff.salaryStructure.id }, data: { payoutFundAccountId: fund.data.id, payoutFundAccountKey: key } });
  return { ok: true, id: fund.data.id };
}

/**
 * Sends the given payouts (rows already created and their slips claimed),
 * one at a time to stay inside the database's connection limit. Each result,
 * good or bad, is written back to its row and slip.
 */
export async function dispatchPayouts(acc: PayoutAccount, payoutIds: string[]): Promise<void> {
  for (const id of payoutIds) {
    const payout = await prisma.salaryPayout.findUnique({
      where: { id },
      include: {
        run: { select: { year: true, month: true } },
        payslip: { include: { staff: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, salaryStructure: true } } } },
      },
    });
    if (!payout || payout.status !== "CREATED") continue;
    const staff = payout.payslip.staff;
    const target = payoutTarget(staff.salaryStructure, `${staff.firstName} ${staff.lastName}`);
    if (!target.ok || !staff.salaryStructure) {
      await applyPayoutResult(payout, { status: "FAILED", failureReason: target.ok ? "No salary record" : target.reason });
      continue;
    }
    const fund = await ensureFundAccount(acc, { ...staff, salaryStructure: staff.salaryStructure }, target.to);
    if (!fund.ok) {
      await applyPayoutResult(payout, { status: "FAILED", failureReason: fund.error });
      continue;
    }
    const amount = Number(payout.amount);
    const sent = await createPayout(acc, {
      fundAccountId: fund.id,
      amountPaise: toPaise(amount),
      mode: payoutMode(payout.method, amount),
      referenceId: payout.id,
      narration: `Salary ${monthLabel(payout.run.year, payout.run.month)}`,
      idempotencyKey: payout.id,
    });
    if (!sent.ok) {
      await applyPayoutResult(payout, { status: "FAILED", failureReason: sent.error });
      continue;
    }
    await applyPayoutResult(payout, fromGateway(sent.data));
  }
}

function fromGateway(p: RazorpayPayout) {
  const status = mapPayoutStatus(p.status);
  return {
    status,
    gatewayPayoutId: p.id,
    utr: p.utr ?? null,
    failureReason: RETRYABLE.includes(status) ? (p.status_details?.description ?? p.failure_reason ?? `Payout ${p.status}`) : null,
  };
}

/**
 * Records a payout's new state on its row and its pay slip. Never moves a
 * finished payout backwards (webhooks can arrive out of order). When it is
 * the last salary of the month to arrive, the run is marked paid.
 */
export async function applyPayoutResult(
  payout: Pick<SalaryPayout, "id" | "schoolId" | "runId" | "payslipId" | "staffId" | "status" | "amount">,
  update: { status: SalaryPayoutStatus; gatewayPayoutId?: string; utr?: string | null; failureReason?: string | null }
): Promise<void> {
  const finished = (s: SalaryPayoutStatus) => s === "PROCESSED" || RETRYABLE.includes(s);
  // Processed can still turn into reversed (the bank returned it); nothing else leaves a finished state.
  if (finished(payout.status) && !(payout.status === "PROCESSED" && update.status === "REVERSED")) return;
  if (payout.status === update.status && !update.utr) return;
  // Among unfinished states, a late webhook (queued after processing) doesn't move it back.
  const rank: Partial<Record<SalaryPayoutStatus, number>> = { CREATED: 0, QUEUED: 1, PENDING: 1, PROCESSING: 2 };
  if (IN_FLIGHT.includes(update.status) && (rank[update.status] ?? 0) < (rank[payout.status] ?? 0)) return;

  const data: Prisma.SalaryPayoutUpdateInput = {
    status: update.status,
    ...(update.gatewayPayoutId ? { gatewayPayoutId: update.gatewayPayoutId } : {}),
    ...(update.utr ? { utr: update.utr } : {}),
    ...(update.failureReason !== undefined ? { failureReason: update.failureReason?.slice(0, 300) ?? null } : {}),
    ...(update.status === "PROCESSED" ? { processedAt: new Date() } : {}),
  };
  const changed = await prisma.$transaction(async (tx) => {
    const res = await tx.salaryPayout.updateMany({ where: { id: payout.id, status: payout.status }, data: data as Prisma.SalaryPayoutUpdateManyMutationInput });
    if (res.count === 0) return false;
    // The slip shows its latest payout.
    await tx.payslip.update({ where: { id: payout.payslipId }, data: { payoutStatus: update.status } });
    return true;
  });
  if (!changed || payout.status === update.status) return;

  if (update.status === "PROCESSED") {
    const staff = await prisma.staff.findUnique({ where: { id: payout.staffId }, select: { userId: true } });
    const run = await prisma.payrollRun.findUnique({ where: { id: payout.runId }, select: { year: true, month: true } });
    if (staff && run) {
      await notifyUsers({
        schoolId: payout.schoolId,
        category: "GENERAL",
        title: `Salary for ${monthLabel(run.year, run.month)} sent`,
        body: `₹${Number(payout.amount).toLocaleString("en-IN")} has been credited to your account${update.utr ? ` (ref. ${update.utr})` : ""}.`,
        userIds: [staff.userId],
        relatedEntityType: "Payslip",
        relatedEntityId: payout.payslipId,
        event: null,
      });
    }
    await completeRunIfAllPaid(payout.runId);
  } else if (RETRYABLE.includes(update.status)) {
    // Whoever can send salaries hears about one that didn't arrive.
    const [staff, senders] = await Promise.all([
      prisma.staff.findUnique({ where: { id: payout.staffId }, select: { firstName: true, lastName: true } }),
      prisma.user.findMany({ where: { schoolId: payout.schoolId, isActive: true, role: { in: ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"] } }, select: { id: true } }),
    ]);
    await notifyUsers({
      schoolId: payout.schoolId,
      category: "ALERT",
      title: `Salary ${update.status === "REVERSED" ? "returned" : "not sent"}: ${staff ? `${staff.firstName} ${staff.lastName}` : "staff member"}`,
      body: `${update.failureReason ?? "RazorpayX didn't complete the payout."} Check their bank or UPI details, then send again from the payroll run.`,
      userIds: senders.map((u) => u.id),
      relatedEntityType: "PayrollRun",
      relatedEntityId: payout.runId,
      event: null,
    });
  }
}

/** Marks a finalized run paid once every slip with pay due has a processed payout. */
async function completeRunIfAllPaid(runId: string): Promise<void> {
  const run = await prisma.payrollRun.findUnique({ where: { id: runId }, include: { payslips: { select: { netPay: true, payoutStatus: true } } } });
  if (!run || run.status !== "FINALIZED") return;
  if (!run.payslips.every((p) => Number(p.netPay) <= 0 || p.payoutStatus === "PROCESSED")) return;
  const paidOn = schoolToday();
  const claimed = await prisma.payrollRun.updateMany({ where: { id: runId, status: "FINALIZED" }, data: { status: "PAID", paidOn } });
  if (claimed.count === 0) return;
  await prisma.auditLog.create({
    data: {
      schoolId: run.schoolId,
      userId: null,
      userName: "RazorpayX payouts",
      userRole: "SYSTEM",
      action: "UPDATE",
      entityType: "PayrollRun",
      entityId: run.id,
      entityLabel: monthLabel(run.year, run.month),
      newValue: { status: "PAID", paidOn: paidOn.toISOString().slice(0, 10) },
      description: "Every salary sent online has arrived: marked paid",
    },
  });
}

/** Asks RazorpayX for the latest state of a run's unfinished payouts (the webhook's backup). */
export async function refreshPayouts(acc: PayoutAccount, runId: string): Promise<number> {
  const open = await prisma.salaryPayout.findMany({ where: { runId, status: { in: IN_FLIGHT }, gatewayPayoutId: { not: null } } });
  let changed = 0;
  for (const p of open) {
    const r = await fetchPayout(acc, p.gatewayPayoutId!);
    if (!r.ok) continue;
    const next = fromGateway(r.data);
    if (next.status !== p.status) changed++;
    await applyPayoutResult(p, next);
  }
  return changed;
}

/** Payout method label for the UI. */
export const PAYOUT_METHOD_LABELS: Record<PayoutMethod, string> = { BANK: "Bank transfer", UPI: "UPI" };

export const PAYOUT_STATUS_TONES: Record<SalaryPayoutStatus, "amber" | "blue" | "emerald" | "rose" | "neutral"> = {
  CREATED: "blue",
  QUEUED: "amber",
  PENDING: "amber",
  PROCESSING: "blue",
  PROCESSED: "emerald",
  FAILED: "rose",
  REVERSED: "rose",
  REJECTED: "rose",
  CANCELLED: "neutral",
};
