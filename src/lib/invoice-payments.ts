import "server-only";

import type { Invoice, Prisma, School } from "@prisma/client";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { recordAudit, type AuditActor } from "@/lib/audit";
import { formatInr } from "@/lib/billing";
import { invoiceTotal } from "@/lib/invoice-tax";
import { notifyUsers } from "@/lib/notifications";
import { notifySuperAdmins } from "@/lib/platform-notify";
import { planChangeEvents, recordPlanEvents } from "@/lib/plan-events";
import { capturePayment, fetchPayment, toPaise, type Gateway } from "@/lib/payments/razorpay";

/** When an invoice's plan period ends: the end of its last day, Indian time. */
export function invoicePeriodEnds(invoice: Pick<Invoice, "periodEnd">): Date {
  return new Date(`${invoice.periodEnd.toISOString().slice(0, 10)}T23:59:59.999+05:30`);
}

/**
 * Marks an unpaid invoice paid, and optionally runs the school's plan to the
 * end of the invoiced period (recorded as a renewal in the plan history).
 * Shared by "Mark paid" on the billing page and online payment.
 */
export async function recordInvoicePaid(
  tx: Prisma.TransactionClient,
  invoice: Invoice & { school: School },
  input: { paidAt: Date; paymentRef: string | null; extendPlan: boolean; description: string },
  actor: AuditActor,
  actorName: string
): Promise<void> {
  const updated = await tx.invoice.update({ where: { id: invoice.id }, data: { status: "PAID", paidAt: input.paidAt, paymentRef: input.paymentRef } });
  await recordAudit(
    actor,
    { action: "UPDATE", entityType: "Invoice", entityId: invoice.id, entityLabel: invoice.number, before: invoice, after: updated, description: input.description, schoolId: invoice.schoolId },
    tx
  );
  if (!input.extendPlan) return;

  const ends = invoicePeriodEnds(invoice);
  const school = await tx.school.update({ where: { id: invoice.schoolId }, data: { plan: invoice.plan, planExpiresAt: ends, planIsTrial: false } });
  await recordAudit(
    actor,
    { action: "UPDATE", entityType: "School", entityId: school.id, entityLabel: school.name, before: invoice.school, after: school, description: `Plan renewed by invoice ${invoice.number}`, schoolId: school.id },
    tx
  );
  // A paid invoice reads as a renewal in the plan history (or a trial converting).
  const events = planChangeEvents(invoice.school, school).map((e) =>
    e.kind === "EXPIRY_CHANGED" ? { ...e, kind: "RENEWED" as const, note: `Invoice ${invoice.number}` } : { ...e, note: e.note ?? `Invoice ${invoice.number}` }
  );
  await recordPlanEvents(tx, school, events.length ? events : [{ kind: "RENEWED", toPlan: school.plan, planExpiresAt: ends, note: `Invoice ${invoice.number}` }], actorName);
}

export type InvoiceSettleResult = { ok: true; alreadyPaid: boolean; number: string } | { ok: false; error: string };

/**
 * Turns a paid Razorpay payment into a paid invoice, exactly once. Called from
 * the school's checkout callback and from the platform webhook, whichever
 * comes first. Razorpay is asked for the payment itself rather than trusting
 * the browser: it must belong to this order, be for the order's full amount
 * and be captured (an authorized one is captured here).
 */
export async function settleInvoiceOrder(gw: Gateway, gatewayOrderId: string, paymentId: string): Promise<InvoiceSettleResult> {
  const order = await prisma.invoicePaymentOrder.findUnique({ where: { gatewayOrderId }, include: { invoice: { include: { school: true } } } });
  if (!order) return { ok: false, error: "Payment order not found." };
  const { invoice } = order;
  if (order.status === "PAID") return { ok: true, alreadyPaid: true, number: invoice.number };

  const fetched = await fetchPayment(gw, paymentId);
  if (!fetched.ok) return { ok: false, error: fetched.error };
  let payment = fetched.data;
  const expected = toPaise(Number(order.amount));
  if (payment.order_id !== gatewayOrderId) return { ok: false, error: "That payment belongs to a different order." };
  if (payment.amount !== expected || payment.currency !== "INR") return { ok: false, error: "The amount paid doesn't match the order." };
  if (payment.status === "authorized") {
    const captured = await capturePayment(gw, paymentId, expected);
    if (!captured.ok) return { ok: false, error: captured.error };
    payment = captured.data;
  }
  if (payment.status !== "captured") {
    if (payment.status === "failed") {
      await prisma.invoicePaymentOrder.updateMany({ where: { id: order.id, status: "CREATED" }, data: { status: "FAILED", failureReason: payment.error_description ?? "Payment failed" } });
    }
    return { ok: false, error: `The payment is ${payment.status}, not complete.` };
  }

  const actor: AuditActor = { userId: order.createdById, name: "Online payment", role: "SCHOOL_ADMIN", schoolId: order.schoolId, impersonatorId: null };
  const paymentRef = `Razorpay ${paymentId}${gw.testMode ? " (TEST MODE)" : ""}`;
  // Never shortens a plan: an invoice for a period already covered just gets marked paid.
  const extendPlan = !invoice.school.planExpiresAt || invoicePeriodEnds(invoice) > invoice.school.planExpiresAt;
  let outcome: "paid" | "claimed" | "void";
  try {
    outcome = await prisma.$transaction(async (tx) => {
      // Claim the order first: a webhook and the checkout callback arriving together can't both record it.
      const claimed = await tx.invoicePaymentOrder.updateMany({ where: { id: order.id, status: { not: "PAID" } }, data: { status: "PAID", gatewayPaymentId: paymentId } });
      if (claimed.count === 0) return "claimed";
      const current = await tx.invoice.findUnique({ where: { id: invoice.id }, include: { school: true } });
      // Paid by hand meanwhile, or voided: the money still arrived, so the order stays PAID for the team to reconcile.
      if (!current || current.status !== "UNPAID") return "void";
      await recordInvoicePaid(tx, current, { paidAt: new Date(), paymentRef, extendPlan, description: `Paid online (${payment.method ?? "Razorpay"})` }, actor, "Online payment");
      return "paid";
    });
  } catch (err) {
    console.error("[billing] settling invoice order failed", gatewayOrderId, err);
    return { ok: false, error: "The payment went through but couldn't be recorded yet. It will show as paid shortly." };
  }
  if (outcome === "claimed") return settleInvoiceOrder(gw, gatewayOrderId, paymentId);

  const total = formatInr(invoiceTotal(invoice));
  if (outcome === "void") {
    await notifySuperAdmins({
      kind: "invoice-paid",
      title: `Check payment: ${invoice.school.name} paid ${total} online`,
      body: `Invoice ${invoice.number} was already ${invoice.status === "VOID" ? "void" : "paid"} when Razorpay payment ${paymentId} arrived. Refund it or apply it by hand.`,
      href: `/platform/schools/${invoice.schoolId}?tab=plan`,
      permission: "platform.billing",
    });
    return { ok: true, alreadyPaid: true, number: invoice.number };
  }

  await notifySuperAdmins({
    kind: "invoice-paid",
    title: `${invoice.school.name} paid ${total} online`,
    body: `Invoice ${invoice.number}${extendPlan ? `, plan renewed to ${format(invoicePeriodEnds(invoice), "d MMM yyyy")}` : ""}.${gw.testMode ? " Test mode: no real money moved." : ""}`,
    href: `/platform/schools/${invoice.schoolId}?tab=plan`,
    permission: "platform.billing",
    dedupeKey: `invoice-paid:${invoice.id}`,
  });
  const admins = await prisma.user.findMany({ where: { schoolId: invoice.schoolId, role: "SCHOOL_ADMIN", isActive: true }, select: { id: true } });
  await notifyUsers({
    schoolId: invoice.schoolId,
    category: "GENERAL",
    title: `Invoice ${invoice.number} paid`,
    body: `${total} received by Skool OS. Thank you.${extendPlan ? ` Your plan now runs until ${format(invoicePeriodEnds(invoice), "d MMM yyyy")}.` : ""}`,
    userIds: admins.map((a) => a.id),
    relatedEntityType: "Invoice",
    relatedEntityId: invoice.id,
    event: null,
  });
  return { ok: true, alreadyPaid: false, number: invoice.number };
}
