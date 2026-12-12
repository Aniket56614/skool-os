import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/payments/razorpay";
import { loadPayoutAccount, type RazorpayPayout } from "@/lib/payments/razorpayx";
import { applyPayoutResult, mapPayoutStatus, RETRYABLE } from "@/lib/payroll-payouts";

export const dynamic = "force-dynamic";

/**
 * RazorpayX webhook for one school's salary payouts (set this URL in the
 * school's RazorpayX dashboard → Webhooks, with the payout.* events). Moves
 * each salary through queued → processed (or failed/reversed) as the bank
 * answers. Updates are idempotent and never move a finished payout backwards.
 */
export async function POST(request: Request, { params }: { params: Promise<{ schoolId: string }> }) {
  const { schoolId } = await params;
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  const acc = await loadPayoutAccount(schoolId);
  if (!acc?.webhookSecret || !signature || !verifyWebhookSignature(raw, signature, acc.webhookSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: { event?: string; payload?: { payout?: { entity?: RazorpayPayout & { reference_id?: string | null } } } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  const entity = event.payload?.payout?.entity;
  if (!event.event?.startsWith("payout.") || !entity?.id) return NextResponse.json({ ok: true });

  // Found by RazorpayX's id, or by our reference id when the create call's answer never came back.
  const payout = await prisma.salaryPayout.findFirst({
    where: { schoolId, OR: [{ gatewayPayoutId: entity.id }, ...(entity.reference_id ? [{ id: entity.reference_id }] : [])] },
  });
  // A payout Skool OS didn't make (another app on the same account) is acknowledged and ignored.
  if (!payout) return NextResponse.json({ ok: true });

  const status = mapPayoutStatus(entity.status);
  await applyPayoutResult(payout, {
    status,
    gatewayPayoutId: entity.id,
    utr: entity.utr ?? null,
    failureReason: RETRYABLE.includes(status) ? (entity.status_details?.description ?? entity.failure_reason ?? `Payout ${entity.status}`) : null,
  });
  return NextResponse.json({ ok: true });
}
