import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/payments/razorpay";
import { loadPlatformGateway } from "@/lib/payments/platform-gateway";
import { settleInvoiceOrder } from "@/lib/invoice-payments";

export const dynamic = "force-dynamic";

/**
 * Razorpay webhook for the platform's own account (set this URL in the
 * Skool OS Razorpay dashboard → Webhooks, with events payment.captured and
 * order.paid). It marks plan invoices paid when the school's browser never
 * came back (closed tab, dropped network). Settling is idempotent, so it's
 * safe alongside the checkout callback and Razorpay's retries.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  const gw = await loadPlatformGateway();
  if (!gw?.webhookSecret || !signature || !verifyWebhookSignature(raw, signature, gw.webhookSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string } } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  const payment = event.payload?.payment?.entity;
  if ((event.event === "payment.captured" || event.event === "order.paid") && payment?.id && payment.order_id) {
    const result = await settleInvoiceOrder(gw, payment.order_id, payment.id);
    // An order Skool OS doesn't know (another app on the same account) is acknowledged and ignored.
    if (!result.ok && result.error !== "Payment order not found.") {
      console.error(`[billing] webhook could not settle ${payment.order_id}: ${result.error}`);
      return NextResponse.json({ error: result.error }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}
