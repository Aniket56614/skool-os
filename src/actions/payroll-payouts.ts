"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { verifyPassword } from "@/lib/auth/password";
import { encryptSecret } from "@/lib/auth/secrets";
import { personLabel, recordAudit } from "@/lib/audit";
import { consumeRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { monthLabel } from "@/lib/payroll";
import { loadPayoutAccount, testPayoutAccount } from "@/lib/payments/razorpayx";
import { RETRYABLE, dispatchPayouts, payoutTarget, refreshPayouts } from "@/lib/payroll-payouts";
import type { ActionResult } from "./auth";

/**
 * Sending salaries moves the school's money, so only its School Admin,
 * Principal and Vice Principal can (payroll.payout), and never from a
 * Super Admin's "view as" session.
 */
async function payoutSession() {
  const session = await assertPermission("payroll.payout");
  if (!session.schoolId) return { error: "No school context." } as const;
  if (session.impersonatorId) return { error: "Salaries can't be sent while viewing as someone else. The school's own admin, principal or vice principal must send them." } as const;
  return { session, schoolId: session.schoolId };
}

function revalidatePayouts(runId?: string) {
  revalidatePath("/payroll");
  revalidatePath("/payroll/payouts");
  if (runId) revalidatePath(`/payroll/runs/${runId}`);
}

// ---------------------------------------------------------------------------
// The school's RazorpayX account
// ---------------------------------------------------------------------------

const accountSchema = z.object({
  keyId: z.string({ message: "Enter the Key ID" }).trim().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, "The Key ID starts with rzp_test_ or rzp_live_"),
  keySecret: z.string().trim().max(200).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
  accountNumber: z
    .string({ message: "Enter the RazorpayX account number" })
    .trim()
    .transform((v) => v.replace(/\s+/g, ""))
    .refine((v) => /^\d{6,20}$/.test(v), "The RazorpayX account number is 6 to 20 digits (Account & Settings → Banking)"),
  enabled: z.boolean(),
});

type AccountRow = { keyId: string; accountNumber: string; enabled: boolean; webhookSecretEnc: string | null };
// Secrets never reach the audit log, only whether they're set.
const safe = (a: AccountRow | null) => (a ? { keyId: a.keyId, accountNumber: `••••${a.accountNumber.slice(-4)}`, enabled: a.enabled, webhookSecretSet: !!a.webhookSecretEnc } : null);

/** Connects (or replaces the keys of) the school's RazorpayX account, after checking them with RazorpayX. */
export async function savePayoutAccount(input: z.infer<typeof accountSchema>): Promise<ActionResult> {
  const ctx = await payoutSession();
  if ("error" in ctx) return { error: ctx.error };
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const existing = await prisma.schoolPayoutAccount.findUnique({ where: { schoolId: ctx.schoolId } });
  const current = existing ? await loadPayoutAccount(ctx.schoolId) : null;
  const keySecret = d.keySecret || null;
  if (!existing && !keySecret) return { error: "Enter the Key Secret." };
  const changesConnection = !!keySecret || !existing || existing.keyId !== d.keyId || existing.accountNumber !== d.accountNumber;
  if (changesConnection) {
    const secret = keySecret ?? (existing?.keyId === d.keyId ? current?.keySecret : null);
    if (!secret) return { error: "Changing the Key ID needs its Key Secret too." };
    const ok = await testPayoutAccount({ keyId: d.keyId, keySecret: secret, accountNumber: d.accountNumber });
    if (!ok.ok) return { error: `RazorpayX didn't accept these details: ${ok.error}` };
  }

  const data = {
    keyId: d.keyId,
    accountNumber: d.accountNumber,
    enabled: d.enabled,
    ...(keySecret ? { keySecretEnc: encryptSecret(keySecret) } : {}),
    ...(d.webhookSecret ? { webhookSecretEnc: encryptSecret(d.webhookSecret) } : {}),
  };
  const saved = existing
    ? await prisma.schoolPayoutAccount.update({ where: { schoolId: ctx.schoolId }, data })
    : await prisma.schoolPayoutAccount.create({ data: { ...data, schoolId: ctx.schoolId, keySecretEnc: encryptSecret(keySecret!) } });
  await recordAudit(ctx.session, {
    action: existing ? "UPDATE" : "CREATE",
    entityType: "SchoolPayoutAccount",
    entityId: saved.id,
    entityLabel: "Salary payouts (RazorpayX)",
    before: safe(existing),
    after: safe(saved),
    description: keySecret ? "Keys updated" : null,
  });
  revalidatePayouts();
  const test = d.keyId.startsWith("rzp_test_");
  return { success: saved.enabled ? `Salary payouts are on${test ? " in TEST mode (no real money moves)" : ""}.` : "Saved. Salary payouts are off." };
}

export async function setPayoutAccountEnabled(on: boolean): Promise<ActionResult> {
  const ctx = await payoutSession();
  if ("error" in ctx) return { error: ctx.error };
  const before = await prisma.schoolPayoutAccount.findUnique({ where: { schoolId: ctx.schoolId } });
  if (!before) return { error: "Connect RazorpayX first." };
  const after = await prisma.schoolPayoutAccount.update({ where: { id: before.id }, data: { enabled: on } });
  await recordAudit(ctx.session, { action: "UPDATE", entityType: "SchoolPayoutAccount", entityId: before.id, entityLabel: "Salary payouts (RazorpayX)", before: safe(before), after: safe(after) });
  revalidatePayouts();
  return { success: on ? "Salaries can now be sent online." : "Salary payouts turned off." };
}

export async function testPayoutConnection(): Promise<ActionResult> {
  const ctx = await payoutSession();
  if ("error" in ctx) return { error: ctx.error };
  const acc = await loadPayoutAccount(ctx.schoolId);
  if (!acc) return { error: "Enter your RazorpayX details first." };
  const r = await testPayoutAccount(acc);
  return r.ok ? { success: `Connected to RazorpayX${acc.testMode ? " (test mode)" : ""}.` } : { error: `RazorpayX said: ${r.error}` };
}

/** Deletes the school's RazorpayX keys. Refused while salaries are still on their way: their updates need the keys. */
export async function disconnectPayoutAccount(): Promise<ActionResult> {
  const ctx = await payoutSession();
  if ("error" in ctx) return { error: ctx.error };
  const existing = await prisma.schoolPayoutAccount.findUnique({ where: { schoolId: ctx.schoolId } });
  if (!existing) return { error: "RazorpayX isn't connected." };
  const open = await prisma.salaryPayout.count({ where: { schoolId: ctx.schoolId, status: { in: ["CREATED", "QUEUED", "PENDING", "PROCESSING"] } } });
  if (open > 0) return { error: `${open} salary payment(s) are still on their way. Turn payouts off now and disconnect once they finish.` };
  await prisma.$transaction([
    prisma.schoolPayoutAccount.delete({ where: { id: existing.id } }),
    // Fund accounts belong to that RazorpayX account: forget them.
    prisma.salaryStructure.updateMany({ where: { schoolId: ctx.schoolId }, data: { payoutFundAccountId: null, payoutFundAccountKey: null } }),
  ]);
  await recordAudit(ctx.session, { action: "DELETE", entityType: "SchoolPayoutAccount", entityId: existing.id, entityLabel: "Salary payouts (RazorpayX)", before: safe(existing), description: "Keys removed" });
  revalidatePayouts();
  return { success: "RazorpayX disconnected. The keys have been deleted." };
}

// ---------------------------------------------------------------------------
// Sending a month's salaries
// ---------------------------------------------------------------------------

const sendSchema = z.object({ password: z.string().min(1, "Enter your password to confirm") });

/**
 * Sends every unpaid salary in a finalized run through the school's RazorpayX
 * account: staff with no payout yet, or whose last one failed. Asks for the
 * sender's password again first. Each slip is claimed in the database before
 * anything is sent, so two people pressing Send at once can't pay anyone twice.
 */
export async function sendSalaries(runId: string, input: z.infer<typeof sendSchema>): Promise<ActionResult> {
  const ctx = await payoutSession();
  if ("error" in ctx) return { error: ctx.error };
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const limitKey = `payout-confirm:${ctx.session.userId}`;
  const limit = await consumeRateLimit(limitKey, 5, 15 * 60);
  if (!limit.ok) return { error: `Too many attempts. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minutes.` };
  const user = await prisma.user.findUnique({ where: { id: ctx.session.userId }, select: { passwordHash: true } });
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) return { error: "That password isn't right." };
  await resetRateLimit(limitKey);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, schoolId: ctx.schoolId } });
  if (!run) return { error: "Payroll run not found." };
  if (run.status !== "FINALIZED") return { error: run.status === "PAID" ? "This month is already marked paid." : "Finalize the payroll before sending salaries." };
  const acc = await loadPayoutAccount(ctx.schoolId);
  if (!acc?.enabled) return { error: "Connect and switch on RazorpayX under Payroll → Online payouts first." };

  const slips = await prisma.payslip.findMany({
    where: { runId: run.id, netPay: { gt: 0 }, OR: [{ payoutStatus: null }, { payoutStatus: { in: RETRYABLE } }] },
    include: { staff: { select: { firstName: true, lastName: true, employeeId: true, salaryStructure: true } } },
  });
  const ready = slips.flatMap((s) => {
    const t = payoutTarget(s.staff.salaryStructure, `${s.staff.firstName} ${s.staff.lastName}`);
    return t.ok ? [{ slip: s, target: t }] : [];
  });
  const skipped = slips.length - ready.length;

  const created = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const { slip, target } of ready) {
      // Claim the slip: only one payout can be in progress for it.
      const claimed = await tx.payslip.updateMany({ where: { id: slip.id, OR: [{ payoutStatus: null }, { payoutStatus: { in: RETRYABLE } }] }, data: { payoutStatus: "CREATED" } });
      if (claimed.count === 0) continue;
      rows.push(
        await tx.salaryPayout.create({
          data: {
            schoolId: ctx.schoolId,
            runId: run.id,
            payslipId: slip.id,
            staffId: slip.staffId,
            amount: slip.netPay,
            method: target.to.method,
            destination: target.destination,
            initiatedById: ctx.session.userId,
          },
        })
      );
    }
    if (rows.length) {
      const byId = new Map(ready.map((r) => [r.slip.id, r.slip.staff]));
      await recordAudit(
        ctx.session,
        rows.map((p) => ({
          action: "CREATE" as const,
          entityType: "SalaryPayout",
          entityId: p.id,
          entityLabel: `${personLabel(byId.get(p.payslipId)!)} — ${monthLabel(run.year, run.month)}`,
          after: p,
          description: `Sent ₹${Number(p.amount).toLocaleString("en-IN")} online to ${p.destination}${acc.testMode ? " (TEST MODE)" : ""}`,
        })),
        tx
      );
    }
    return rows;
  }, { timeout: 60_000 });

  // Payouts recorded before a restart but never handed to RazorpayX: safe to send again (same idempotency key).
  const stuck = await prisma.salaryPayout.findMany({
    where: { runId: run.id, status: "CREATED", gatewayPayoutId: null, createdAt: { lt: new Date(Date.now() - 5 * 60_000) } },
    select: { id: true },
  });
  const ids = [...created.map((p) => p.id), ...stuck.map((p) => p.id)];
  if (ids.length === 0) {
    return { error: skipped ? `Nothing sent: ${skipped} staff member(s) have no bank account or UPI ID on their salary record.` : "Every salary in this run has already been sent." };
  }

  const task = () => dispatchPayouts(acc, ids);
  try {
    // After the response, so a big staff doesn't hold the page; statuses fill in as RazorpayX answers.
    after(task);
  } catch {
    await task();
  }
  revalidatePayouts(run.id);
  const total = created.reduce((n, p) => n + Number(p.amount), 0);
  return {
    success: `Sending ${created.length} salar${created.length === 1 ? "y" : "ies"} (₹${total.toLocaleString("en-IN")})${acc.testMode ? " in TEST mode" : ""}.${skipped ? ` ${skipped} skipped: no bank account or UPI ID.` : ""} Statuses update here as they arrive.`,
  };
}

/** Asks RazorpayX for the latest on this run's unfinished payouts. */
export async function refreshRunPayouts(runId: string): Promise<ActionResult> {
  const session = await assertPermission("payroll.manage");
  if (!session.schoolId) return { error: "No school context." };
  const run = await prisma.payrollRun.findFirst({ where: { id: runId, schoolId: session.schoolId }, select: { id: true } });
  if (!run) return { error: "Payroll run not found." };
  const acc = await loadPayoutAccount(session.schoolId);
  if (!acc) return { error: "RazorpayX isn't connected." };
  const changed = await refreshPayouts(acc, run.id);
  revalidatePayouts(run.id);
  return { success: changed ? `${changed} payment status${changed === 1 ? "" : "es"} updated.` : "No change yet." };
}
