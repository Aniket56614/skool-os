"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { encryptSecret } from "@/lib/auth/secrets";
import { invoiceTotal } from "@/lib/invoice-tax";
import { settleInvoiceOrder } from "@/lib/invoice-payments";
import { invoicePaymentOpen, loadPlatformGateway } from "@/lib/payments/platform-gateway";
import { createOrder, testCredentials, toPaise, verifyCheckoutSignature } from "@/lib/payments/razorpay";
import { PLAN_LABELS } from "@/lib/plans";
import type { ActionResult } from "./auth";

export type InvoiceCheckoutStart = ActionResult & {
  checkout?: { key: string; orderId: string; amountPaise: number; name: string; description: string; prefill: { name: string; email: string; contact: string }; testMode: boolean };
};

/**
 * Starts paying one of the school's unpaid plan invoices online, with the
 * platform's Razorpay account. The amount is the invoice total (GST included),
 * worked out here, never taken from the browser.
 */
export async function startInvoicePayment(invoiceId: string): Promise<InvoiceCheckoutStart> {
  const session = await assertPermission("school.manage");
  if (!session.schoolId) return { error: "No school context." };
  const gw = await loadPlatformGateway();
  if (!gw || !invoicePaymentOpen(gw, session)) return { error: "Online payment isn't available. Pay by bank transfer or UPI using the details on the invoice." };
  const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, schoolId: session.schoolId }, include: { school: { select: { name: true, email: true, phone: true } } } });
  if (!invoice) return { error: "Invoice not found." };
  if (invoice.status !== "UNPAID") return { error: invoice.status === "PAID" ? "This invoice is already paid." : "This invoice has been cancelled." };
  const amount = invoiceTotal(invoice);
  if (amount < 1) return { error: "Nothing to pay on this invoice." };

  const order = await createOrder(gw, {
    amountPaise: toPaise(amount),
    receipt: `${invoice.number}-${randomUUID().slice(0, 6)}`,
    notes: { invoice: invoice.number, school: invoice.school.name, schoolOsSchoolId: session.schoolId, schoolOsInvoiceId: invoice.id },
  });
  if (!order.ok) return { error: `Couldn't start the payment: ${order.error}` };
  await prisma.invoicePaymentOrder.create({ data: { schoolId: session.schoolId, invoiceId: invoice.id, gatewayOrderId: order.data.id, amount, createdById: session.userId } });

  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, phone: true } });
  return {
    checkout: {
      key: gw.keyId,
      orderId: order.data.id,
      amountPaise: toPaise(amount),
      name: "Skool OS",
      description: `Invoice ${invoice.number} · ${PLAN_LABELS[invoice.plan]} plan`,
      prefill: {
        name: session.name || invoice.school.name,
        email: user?.email && !user.email.endsWith(".local") ? user.email : (invoice.school.email ?? ""),
        contact: (user?.phone || invoice.school.phone || "").replace(/^\+91/, ""),
      },
      testMode: gw.testMode,
    },
  };
}

const confirmSchema = z.object({ orderId: z.string().min(1), paymentId: z.string().min(1), signature: z.string().min(1) });

/** Checkout's success callback. Checks the signature, then settles with Razorpay's own record of the payment. */
export async function confirmInvoicePayment(input: z.infer<typeof confirmSchema>): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return { error: "The payment response was incomplete." };
  const order = await prisma.invoicePaymentOrder.findUnique({ where: { gatewayOrderId: parsed.data.orderId } });
  if (!order || order.schoolId !== session.schoolId || order.createdById !== session.userId) return { error: "Payment order not found." };
  const gw = await loadPlatformGateway();
  if (!gw) return { error: "Online payment isn't set up." };
  if (!verifyCheckoutSignature(parsed.data.orderId, parsed.data.paymentId, parsed.data.signature, gw.keySecret)) {
    return { error: "The payment couldn't be verified. If money was taken, Skool OS will see it and mark the invoice paid." };
  }
  const result = await settleInvoiceOrder(gw, parsed.data.orderId, parsed.data.paymentId);
  revalidatePath("/plan");
  if (!result.ok) return { error: result.error };
  return { success: `Payment received. Invoice ${result.number} is paid.` };
}

/** The school closed Checkout or the payment failed there: keep the order for the record. */
export async function cancelInvoicePayment(orderId: string, reason: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  await prisma.invoicePaymentOrder.updateMany({ where: { gatewayOrderId: orderId, createdById: session.userId, status: "CREATED" }, data: { status: "FAILED", failureReason: reason.slice(0, 200) || "Closed without paying" } });
  return {};
}

// ---------------------------------------------------------------------------
// The platform's Razorpay account (Super Admin)
// ---------------------------------------------------------------------------

const gatewaySchema = z.object({
  keyId: z.string({ message: "Enter the Key ID" }).trim().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, "The Key ID starts with rzp_test_ or rzp_live_"),
  keySecret: z.string().trim().max(200).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
  enabled: z.boolean(),
});

type GatewayRow = { keyId: string; enabled: boolean; webhookSecretEnc: string | null };
// Secrets are never written to the audit log, only whether they're set.
const safe = (g: GatewayRow | null) => (g ? { keyId: g.keyId, enabled: g.enabled, webhookSecretSet: !!g.webhookSecretEnc } : null);

function revalidateGateway() {
  revalidatePath("/platform/billing");
  revalidatePath("/plan");
}

/** Connects (or replaces the keys of) the platform's Razorpay account, after checking them with Razorpay. */
export async function savePlatformGateway(input: z.infer<typeof gatewaySchema>): Promise<ActionResult> {
  const session = await assertPermission("platform.billing");
  const parsed = gatewaySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const existing = await prisma.platformPaymentGateway.findUnique({ where: { id: "default" } });
  const keySecret = d.keySecret || null;
  if (!existing && !keySecret) return { error: "Enter the Key Secret." };
  if (keySecret || (existing && existing.keyId !== d.keyId)) {
    if (!keySecret) return { error: "Changing the Key ID needs its Key Secret too." };
    const ok = await testCredentials({ keyId: d.keyId, keySecret });
    if (!ok.ok) return { error: `Razorpay didn't accept these keys: ${ok.error}` };
  }

  const data = {
    keyId: d.keyId,
    enabled: d.enabled,
    ...(keySecret ? { keySecretEnc: encryptSecret(keySecret) } : {}),
    ...(d.webhookSecret ? { webhookSecretEnc: encryptSecret(d.webhookSecret) } : {}),
  };
  const saved = existing
    ? await prisma.platformPaymentGateway.update({ where: { id: "default" }, data })
    : await prisma.platformPaymentGateway.create({ data: { ...data, id: "default", keySecretEnc: encryptSecret(keySecret!) } });
  await recordAudit(session, {
    action: existing ? "UPDATE" : "CREATE",
    entityType: "PlatformPaymentGateway",
    entityLabel: "Plan payments (Razorpay)",
    before: safe(existing),
    after: safe(saved),
    description: keySecret ? "Keys updated" : null,
    schoolId: null,
  });
  revalidateGateway();
  const test = d.keyId.startsWith("rzp_test_");
  return { success: saved.enabled ? `Schools can pay invoices online${test ? " (TEST mode: only you, viewing a school, see the button)" : ""}.` : "Saved. Online invoice payment is off." };
}

export async function setPlatformGatewayEnabled(on: boolean): Promise<ActionResult> {
  const session = await assertPermission("platform.billing");
  const before = await prisma.platformPaymentGateway.findUnique({ where: { id: "default" } });
  if (!before) return { error: "Connect Razorpay first." };
  const after = await prisma.platformPaymentGateway.update({ where: { id: "default" }, data: { enabled: on } });
  await recordAudit(session, { action: "UPDATE", entityType: "PlatformPaymentGateway", entityLabel: "Plan payments (Razorpay)", before: safe(before), after: safe(after), schoolId: null });
  revalidateGateway();
  return { success: on ? "Schools can now pay invoices online." : "Online invoice payment turned off." };
}

export async function testPlatformGateway(): Promise<ActionResult> {
  await assertPermission("platform.billing");
  const gw = await loadPlatformGateway();
  if (!gw) return { error: "Enter your Razorpay keys first." };
  const r = await testCredentials(gw);
  return r.ok ? { success: `Connected to Razorpay${gw.testMode ? " (test mode)" : ""}.` } : { error: `Razorpay said: ${r.error}` };
}

/** Deletes the platform's Razorpay keys. Refused while a recent checkout may still complete: its webhook needs them. */
export async function disconnectPlatformGateway(): Promise<ActionResult> {
  const session = await assertPermission("platform.billing");
  const existing = await prisma.platformPaymentGateway.findUnique({ where: { id: "default" } });
  if (!existing) return { error: "Razorpay isn't connected." };
  const open = await prisma.invoicePaymentOrder.count({ where: { status: "CREATED", createdAt: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000) } } });
  if (open > 0) return { error: `${open} invoice payment(s) started in the last 2 hours may still complete. Turn online payment off now and disconnect later.` };
  await prisma.platformPaymentGateway.delete({ where: { id: "default" } });
  await recordAudit(session, { action: "DELETE", entityType: "PlatformPaymentGateway", entityLabel: "Plan payments (Razorpay)", before: safe(existing), description: "Keys removed", schoolId: null });
  revalidateGateway();
  return { success: "Razorpay disconnected. The keys have been deleted." };
}
