"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { encryptSecret } from "@/lib/auth/secrets";
import { outstandingAmount } from "@/lib/fees";
import { createOrder, loadGateway, testCredentials, toPaise, verifyCheckoutSignature } from "@/lib/payments/razorpay";
import { settleOrder } from "@/lib/payments/settle";
import type { ActionResult } from "./auth";

type FormValues = Record<string, string>;

/** The student a family login may pay for: their own child (parent) or themself (student). */
async function payableStudent(session: SessionPayload, studentId: string) {
  return prisma.student.findFirst({
    where: {
      id: studentId,
      schoolId: session.schoolId ?? "",
      ...(session.role === "PARENT" ? { guardians: { some: { guardian: { userId: session.userId } } } } : session.role === "STUDENT" ? { userId: session.userId } : { id: "none" }),
    },
    select: { id: true, firstName: true, lastName: true, admissionNumber: true, schoolId: true },
  });
}

async function currentYearId(schoolId: string) {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  return school?.currentAcademicYearId ?? (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" }, select: { id: true } }))?.id ?? null;
}

export type CheckoutStart = ActionResult & {
  checkout?: { key: string; orderId: string; amountPaise: number; name: string; description: string; prefill: { name: string; email: string; contact: string }; testMode: boolean };
};

/**
 * Starts an online payment for a child's outstanding fees this year: creates
 * the order with the school's Razorpay account and returns what Checkout needs.
 * The amount is worked out here from the ledger (never trusted from the browser);
 * a part payment is only allowed when the school switched it on.
 */
export async function startFeePayment(studentId: string, requestedAmount?: number): Promise<CheckoutStart> {
  const session = await assertPermission("fees.view");
  if (session.role !== "PARENT" && session.role !== "STUDENT") return { error: "Online payment is for families. Staff record payments from the fee ledger." };
  const student = await payableStudent(session, studentId);
  if (!student) return { error: "You can only pay for your own child." };
  const gw = await loadGateway(student.schoolId);
  if (!gw?.enabled) return { error: "Your school hasn't switched on online payment yet." };
  const yearId = await currentYearId(student.schoolId);
  if (!yearId) return { error: "The school has no academic year set up." };

  const [items, school, user] = await Promise.all([
    prisma.studentFeeItem.findMany({ where: { studentId, academicYearId: yearId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } } }),
    prisma.school.findUnique({ where: { id: student.schoolId }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, phone: true, guardian: { select: { firstName: true, lastName: true, phone: true } } } }),
  ]);
  const outstanding = Math.round(items.reduce((n, i) => n + outstandingAmount(i), 0) * 100) / 100;
  if (outstanding <= 0) return { error: "Nothing is due right now." };
  let amount = outstanding;
  if (requestedAmount !== undefined && requestedAmount !== outstanding) {
    if (!gw.allowPartPayment) return { error: "Your school takes the full amount due online." };
    if (!Number.isFinite(requestedAmount) || requestedAmount < 1 || requestedAmount > outstanding) return { error: `Enter an amount between ₹1 and ₹${outstanding.toLocaleString("en-IN")}.` };
    amount = Math.round(requestedAmount * 100) / 100;
  }

  const receipt = `fee_${randomUUID().slice(0, 12)}`;
  const order = await createOrder(gw, { amountPaise: toPaise(amount), receipt, notes: { student: `${student.firstName} ${student.lastName}`, admissionNumber: student.admissionNumber, schoolOsStudentId: student.id } });
  if (!order.ok) return { error: `Couldn't start the payment: ${order.error}` };
  await prisma.paymentOrder.create({ data: { schoolId: student.schoolId, studentId, academicYearId: yearId, gatewayOrderId: order.data.id, amount, createdById: session.userId } });

  return {
    checkout: {
      key: gw.keyId,
      orderId: order.data.id,
      amountPaise: toPaise(amount),
      name: school?.name ?? "School fees",
      description: `Fees for ${student.firstName} ${student.lastName}`,
      prefill: {
        name: user?.guardian ? `${user.guardian.firstName} ${user.guardian.lastName}` : session.name || "",
        email: user?.email && !user.email.endsWith(".local") ? user.email : "",
        contact: (user?.phone || user?.guardian?.phone || "").replace(/^\+91/, ""),
      },
      testMode: gw.testMode,
    },
  };
}

const confirmSchema = z.object({ orderId: z.string().min(1), paymentId: z.string().min(1), signature: z.string().min(1) });

/** Checkout's success callback. Checks the signature, then settles with Razorpay's own record of the payment. */
export async function confirmFeePayment(input: z.infer<typeof confirmSchema>): Promise<ActionResult & { receiptId?: string }> {
  const session = await assertAuthenticated();
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return { error: "The payment response was incomplete." };
  const order = await prisma.paymentOrder.findUnique({ where: { gatewayOrderId: parsed.data.orderId } });
  if (!order || order.schoolId !== session.schoolId || order.createdById !== session.userId) return { error: "Payment order not found." };
  const gw = await loadGateway(order.schoolId);
  if (!gw) return { error: "Online payment isn't set up." };
  if (!verifyCheckoutSignature(parsed.data.orderId, parsed.data.paymentId, parsed.data.signature, gw.keySecret)) return { error: "The payment couldn't be verified. If money was taken, the school will see it and update your fees." };

  const result = await settleOrder(gw, parsed.data.orderId, parsed.data.paymentId, order.schoolId);
  revalidatePath("/fees");
  revalidatePath("/dashboard");
  if (!result.ok) return { error: result.error };
  return { success: result.receiptNumber ? `Payment received. Receipt ${result.receiptNumber}.` : "Payment received.", receiptId: result.receiptId ?? undefined };
}

/** The family closed Checkout or the payment failed there: keep the order for the record. */
export async function cancelFeePayment(orderId: string, reason: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  await prisma.paymentOrder.updateMany({ where: { gatewayOrderId: orderId, createdById: session.userId, status: "CREATED" }, data: { status: "FAILED", failureReason: reason.slice(0, 200) || "Closed without paying" } });
  return {};
}

// ---------------------------------------------------------------------------
// School settings
// ---------------------------------------------------------------------------

const gatewaySchema = z.object({
  keyId: z.string({ message: "Enter the Key ID" }).trim().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, "The Key ID starts with rzp_test_ or rzp_live_"),
  keySecret: z.string().trim().max(200).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
  enabled: z.enum(["true", "false"]),
  allowPartPayment: z.enum(["true", "false"]),
});

export async function saveGatewaySettings(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = gatewaySchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const existing = await prisma.paymentGateway.findUnique({ where: { schoolId: session.schoolId } });
  if (!existing && !d.keySecret) return { error: "Enter the Key Secret." };
  const keySecret = d.keySecret || null;
  // Check the keys work before saving them (only when a new secret or key id was entered).
  if (keySecret || (existing && existing.keyId !== d.keyId)) {
    if (!keySecret) return { error: "Changing the Key ID needs its Key Secret too." };
    const ok = await testCredentials({ keyId: d.keyId, keySecret });
    if (!ok.ok) return { error: `Razorpay didn't accept these keys: ${ok.error}` };
  }

  const data = {
    keyId: d.keyId,
    enabled: d.enabled === "true",
    allowPartPayment: d.allowPartPayment === "true",
    ...(keySecret ? { keySecretEnc: encryptSecret(keySecret) } : {}),
    ...(d.webhookSecret ? { webhookSecretEnc: encryptSecret(d.webhookSecret) } : {}),
  };
  const saved = existing
    ? await prisma.paymentGateway.update({ where: { schoolId: session.schoolId }, data })
    : await prisma.paymentGateway.create({ data: { ...data, schoolId: session.schoolId, keySecretEnc: encryptSecret(keySecret!) } });
  // Secrets are never written to the audit log, only that they changed.
  const safe = (g: typeof saved | null) => (g ? { keyId: g.keyId, enabled: g.enabled, allowPartPayment: g.allowPartPayment, webhookSecretSet: !!g.webhookSecretEnc } : null);
  await recordAudit(session, { action: existing ? "UPDATE" : "CREATE", entityType: "PaymentGateway", entityId: saved.id, entityLabel: "Online payments (Razorpay)", before: safe(existing), after: safe(saved), description: keySecret ? "Keys updated" : null });
  revalidatePath("/integrations");
  revalidatePath("/fees");
  return { success: data.enabled ? `Online payment is on${d.keyId.startsWith("rzp_test_") ? " in TEST mode (no real money moves)" : ""}.` : "Saved. Online payment is off." };
}

/**
 * Removes the school's Razorpay keys and turns online payment off. Refused while
 * a recent checkout is still open: its webhook needs the keys to record the payment.
 */
export async function disconnectGateway(): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const existing = await prisma.paymentGateway.findUnique({ where: { schoolId: session.schoolId } });
  if (!existing) return { error: "Razorpay isn't connected." };

  const openCheckouts = await prisma.paymentOrder.count({
    where: { schoolId: session.schoolId, status: "CREATED", createdAt: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000) } },
  });
  if (openCheckouts > 0) {
    return { error: `${openCheckouts} parent payment(s) started in the last 2 hours may still complete. Turn online payment off now and disconnect later.` };
  }

  await prisma.paymentGateway.delete({ where: { id: existing.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "PaymentGateway",
    entityId: existing.id,
    entityLabel: "Online payments (Razorpay)",
    before: { keyId: existing.keyId, enabled: existing.enabled, allowPartPayment: existing.allowPartPayment, webhookSecretSet: !!existing.webhookSecretEnc },
    description: "Keys removed",
  });
  revalidatePath("/integrations");
  revalidatePath("/fees");
  return { success: "Razorpay disconnected. The keys have been deleted." };
}

export async function testGatewayConnection(): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  const gw = await loadGateway(session.schoolId ?? "");
  if (!gw) return { error: "Enter your Razorpay keys first." };
  const r = await testCredentials(gw);
  return r.ok ? { success: `Connected to Razorpay${gw.testMode ? " (test mode)" : ""}.` } : { error: `Razorpay said: ${r.error}` };
}

/** One switch on the settings page: online payment on/off, or part payments allowed. */
export async function setGatewayOption(option: "enabled" | "allowPartPayment", on: boolean): Promise<ActionResult> {
  const session = await assertPermission("school.manage");
  const before = await prisma.paymentGateway.findUnique({ where: { schoolId: session.schoolId ?? "" } });
  if (!before) return { error: "Connect your Razorpay account first." };
  const after = await prisma.paymentGateway.update({ where: { id: before.id }, data: { [option]: on } });
  const safe = (g: typeof before) => ({ keyId: g.keyId, enabled: g.enabled, allowPartPayment: g.allowPartPayment });
  await recordAudit(session, { action: "UPDATE", entityType: "PaymentGateway", entityId: before.id, entityLabel: "Online payments (Razorpay)", before: safe(before), after: safe(after) });
  revalidatePath("/integrations");
  revalidatePath("/fees");
  if (option === "enabled") return { success: on ? "Parents can now pay online." : "Online payment turned off." };
  return { success: on ? "Parents can choose how much to pay." : "Parents pay the full amount due." };
}
