import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { tryDecryptSecret } from "@/lib/auth/secrets";

/**
 * Razorpay, with each school's own account: parents pay the school directly
 * and Skool OS never holds the money. Keys are stored encrypted per school.
 * A "rzp_test_" key id means test mode (no real money moves).
 */
const API = "https://api.razorpay.com/v1";

export type Gateway = { keyId: string; keySecret: string; webhookSecret: string | null; enabled: boolean; allowPartPayment: boolean; testMode: boolean };

/**
 * The school's gateway, or null when there is none or its secrets can't be
 * read on this server (saved under a different AUTH_SECRET): the school then
 * re-enters its keys instead of payments crashing.
 */
export async function loadGateway(schoolId: string): Promise<Gateway | null> {
  const row = await prisma.paymentGateway.findUnique({ where: { schoolId } });
  if (!row) return null;
  const keySecret = tryDecryptSecret(row.keySecretEnc);
  if (!keySecret) {
    console.error(`[payments] Razorpay secret for school ${schoolId} can't be decrypted with this server's AUTH_SECRET`);
    return null;
  }
  return {
    keyId: row.keyId,
    keySecret,
    webhookSecret: row.webhookSecretEnc ? tryDecryptSecret(row.webhookSecretEnc) : null,
    enabled: row.enabled,
    allowPartPayment: row.allowPartPayment,
    testMode: row.keyId.startsWith("rzp_test_"),
  };
}

async function call<T>(gw: Pick<Gateway, "keyId" | "keySecret">, path: string, init?: { method?: string; body?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Basic ${Buffer.from(`${gw.keyId}:${gw.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    if (!res.ok) return { ok: false, error: json.error?.description ?? `Razorpay returned HTTP ${res.status}` };
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't reach Razorpay" };
  }
}

export function createOrder(gw: Gateway, input: { amountPaise: number; receipt: string; notes: Record<string, string> }) {
  return call<{ id: string; amount: number; status: string }>(gw, "/orders", { method: "POST", body: { amount: input.amountPaise, currency: "INR", receipt: input.receipt.slice(0, 40), notes: input.notes } });
}

export type RazorpayPayment = { id: string; order_id: string | null; amount: number; currency: string; status: "created" | "authorized" | "captured" | "refunded" | "failed"; method?: string; error_description?: string | null };

export function fetchPayment(gw: Gateway, paymentId: string) {
  return call<RazorpayPayment>(gw, `/payments/${encodeURIComponent(paymentId)}`);
}

export function capturePayment(gw: Gateway, paymentId: string, amountPaise: number) {
  return call<RazorpayPayment>(gw, `/payments/${encodeURIComponent(paymentId)}/capture`, { method: "POST", body: { amount: amountPaise, currency: "INR" } });
}

/** A cheap authenticated call, to check the keys a school entered. */
export function testCredentials(gw: Pick<Gateway, "keyId" | "keySecret">) {
  return call<{ count: number }>(gw, "/orders?count=1");
}

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Checkout's success callback: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  const expected = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqualHex(expected, signature);
}

/** Webhooks: HMAC-SHA256 of the raw body with the webhook secret. */
export function verifyWebhookSignature(rawBody: string, signature: string, webhookSecret: string): boolean {
  const expected = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}

export const toPaise = (rupees: number) => Math.round(rupees * 100);
