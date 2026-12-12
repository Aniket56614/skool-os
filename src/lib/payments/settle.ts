import "server-only";

import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { createAllocatedPayment } from "@/lib/fees";
import { guardianUserIdsForStudents, notifyUsers } from "@/lib/notifications";
import { schoolToday } from "@/lib/school-day";
import { capturePayment, fetchPayment, toPaise, type Gateway } from "./razorpay";

export type SettleResult = { ok: true; alreadyPaid: boolean; receiptNumber: string | null; receiptId: string | null } | { ok: false; error: string };

/**
 * Turns a paid Razorpay payment into a fee payment, exactly once. Called from
 * the parent's checkout callback and from the webhook (whichever comes first;
 * the other finds the order already PAID). Razorpay is asked for the payment
 * itself rather than trusting the browser: it must belong to this order, be
 * for the full order amount and be captured (an authorized one is captured here).
 */
export async function settleOrder(gw: Gateway, gatewayOrderId: string, paymentId: string, schoolId: string): Promise<SettleResult> {
  const order = await prisma.paymentOrder.findUnique({ where: { gatewayOrderId }, include: { student: { select: { firstName: true, lastName: true } } } });
  // The order must belong to the school whose keys/webhook this is.
  if (!order || order.schoolId !== schoolId) return { ok: false, error: "Payment order not found." };
  if (order.status === "PAID") {
    const receipt = order.feePaymentId ? await prisma.feeReceipt.findUnique({ where: { paymentId: order.feePaymentId } }) : null;
    return { ok: true, alreadyPaid: true, receiptNumber: receipt?.receiptNumber ?? null, receiptId: receipt?.id ?? null };
  }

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
    if (payment.status === "failed") await prisma.paymentOrder.updateMany({ where: { id: order.id, status: "CREATED" }, data: { status: "FAILED", failureReason: payment.error_description ?? "Payment failed" } });
    return { ok: false, error: `The payment is ${payment.status}, not complete.` };
  }

  const actor = { userId: order.createdById, name: "Online payment", role: "PARENT" as const, schoolId: order.schoolId, impersonatorId: null };
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Claim the order first: a webhook and the checkout callback arriving together can't both record it.
      const claimed = await tx.paymentOrder.updateMany({ where: { id: order.id, status: { not: "PAID" } }, data: { status: "PAID", gatewayPaymentId: paymentId } });
      if (claimed.count === 0) return null;
      const { payment: fee, receipt } = await createAllocatedPayment(tx, {
        schoolId: order.schoolId,
        studentId: order.studentId,
        academicYearId: order.academicYearId,
        amount: Number(order.amount),
        paymentDate: schoolToday(),
        mode: "ONLINE_GATEWAY",
        referenceNumber: paymentId,
        remarks: `Paid online (${payment.method ?? "Razorpay"})${gw.testMode ? " — TEST MODE" : ""}`,
        receivedById: order.createdById,
        gateway: { provider: "RAZORPAY", orderId: gatewayOrderId, paymentId },
      });
      await tx.paymentOrder.update({ where: { id: order.id }, data: { feePaymentId: fee.id } });
      await recordAudit(
        actor,
        { action: "CREATE", entityType: "FeePayment", entityId: fee.id, entityLabel: `${receipt.receiptNumber} — ${order.student.firstName} ${order.student.lastName}`, after: fee, description: `Paid ₹${Number(order.amount).toLocaleString("en-IN")} online (${paymentId})` },
        tx
      );
      return { fee, receipt };
    });
    if (!result) return settleOrder(gw, gatewayOrderId, paymentId, schoolId);

    // Receipt to the family; a heads-up to whoever collects fees.
    const [familyIds, office] = await Promise.all([
      guardianUserIdsForStudents([order.studentId]),
      prisma.user.findMany({ where: { schoolId: order.schoolId, isActive: true, role: { in: ["ACCOUNTANT", "SCHOOL_ADMIN"] } }, select: { id: true } }),
    ]);
    const amount = `₹${Number(order.amount).toLocaleString("en-IN")}`;
    await notifyUsers({
      schoolId: order.schoolId,
      category: "FEES",
      title: `Payment received: ${amount}`,
      body: `Thank you. ${amount} for ${order.student.firstName} has been received. Receipt ${result.receipt.receiptNumber}.`,
      userIds: familyIds,
      familyOfStudentIds: [order.studentId],
      relatedEntityType: "FeePayment",
      relatedEntityId: result.fee.id,
    });
    await notifyUsers({
      schoolId: order.schoolId,
      category: "FEES",
      title: `Online payment: ${amount}`,
      body: `${order.student.firstName} ${order.student.lastName} paid online. Receipt ${result.receipt.receiptNumber}.`,
      userIds: office.map((u) => u.id),
      relatedEntityType: "FeePayment",
      relatedEntityId: result.fee.id,
      event: null,
    });
    return { ok: true, alreadyPaid: false, receiptNumber: result.receipt.receiptNumber, receiptId: result.receipt.id };
  } catch (err) {
    console.error("[payments] settling order failed", gatewayOrderId, err);
    return { ok: false, error: "The payment went through but couldn't be recorded yet. The school will see it shortly." };
  }
}
