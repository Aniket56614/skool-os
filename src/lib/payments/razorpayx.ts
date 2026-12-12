import "server-only";

import { prisma } from "@/lib/db";
import { tryDecryptSecret } from "@/lib/auth/secrets";

/**
 * RazorpayX Payouts, with each school's own account: salaries leave the
 * school's RazorpayX current account straight for the staff member's bank
 * account or UPI ID. Skool OS never holds the money. Same API keys as the
 * school's Razorpay account; a "rzp_test_" key means test mode.
 */
const API = "https://api.razorpay.com/v1";

export type PayoutAccount = { keyId: string; keySecret: string; webhookSecret: string | null; accountNumber: string; enabled: boolean; testMode: boolean };

/** The school's payout account, or null when none is connected or its secret can't be read on this server. */
export async function loadPayoutAccount(schoolId: string): Promise<PayoutAccount | null> {
  const row = await prisma.schoolPayoutAccount.findUnique({ where: { schoolId } });
  if (!row) return null;
  const keySecret = tryDecryptSecret(row.keySecretEnc);
  if (!keySecret) {
    console.error(`[payouts] RazorpayX secret for school ${schoolId} can't be decrypted with this server's AUTH_SECRET`);
    return null;
  }
  return {
    keyId: row.keyId,
    keySecret,
    webhookSecret: row.webhookSecretEnc ? tryDecryptSecret(row.webhookSecretEnc) : null,
    accountNumber: row.accountNumber,
    enabled: row.enabled,
    testMode: row.keyId.startsWith("rzp_test_"),
  };
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(acc: Pick<PayoutAccount, "keyId" | "keySecret">, path: string, init?: { method?: string; body?: unknown; idempotencyKey?: string }): Promise<Result<T>> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        Authorization: `Basic ${Buffer.from(`${acc.keyId}:${acc.keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
        ...(init?.idempotencyKey ? { "X-Payout-Idempotency": init.idempotencyKey } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    if (!res.ok) return { ok: false, error: json.error?.description ?? `RazorpayX returned HTTP ${res.status}` };
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't reach RazorpayX" };
  }
}

export type PayoutDestination = { method: "BANK"; name: string; accountNumber: string; ifsc: string } | { method: "UPI"; name: string; vpa: string };

export function createContact(acc: PayoutAccount, input: { name: string; email?: string | null; phone?: string | null; referenceId: string }) {
  return call<{ id: string }>(acc, "/contacts", {
    method: "POST",
    body: {
      name: input.name.slice(0, 50),
      type: "employee",
      reference_id: input.referenceId.slice(0, 40),
      ...(input.email ? { email: input.email } : {}),
      ...(input.phone ? { contact: input.phone.replace(/^\+91/, "") } : {}),
    },
  });
}

export function createFundAccount(acc: PayoutAccount, contactId: string, to: PayoutDestination) {
  const body =
    to.method === "BANK"
      ? { contact_id: contactId, account_type: "bank_account", bank_account: { name: to.name.slice(0, 120), ifsc: to.ifsc, account_number: to.accountNumber } }
      : { contact_id: contactId, account_type: "vpa", vpa: { address: to.vpa } };
  return call<{ id: string }>(acc, "/fund_accounts", { method: "POST", body });
}

export type RazorpayPayout = {
  id: string;
  status: "queued" | "pending" | "rejected" | "processing" | "processed" | "cancelled" | "reversed" | "failed";
  utr?: string | null;
  failure_reason?: string | null;
  status_details?: { description?: string | null } | null;
};

/**
 * Sends one payout. `idempotencyKey` (the SalaryPayout row id) makes a retry
 * of the same request return the same payout rather than paying twice.
 */
export function createPayout(acc: PayoutAccount, input: { fundAccountId: string; amountPaise: number; mode: "IMPS" | "NEFT" | "UPI"; referenceId: string; narration: string; idempotencyKey: string }) {
  return call<RazorpayPayout>(acc, "/payouts", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: {
      account_number: acc.accountNumber,
      fund_account_id: input.fundAccountId,
      amount: input.amountPaise,
      currency: "INR",
      mode: input.mode,
      purpose: "salary",
      queue_if_low_balance: true,
      reference_id: input.referenceId.slice(0, 40),
      // Shown on the staff member's bank statement: letters, digits and spaces, 30 at most.
      narration: input.narration.replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30),
    },
  });
}

export function fetchPayout(acc: PayoutAccount, payoutId: string) {
  return call<RazorpayPayout>(acc, `/payouts/${encodeURIComponent(payoutId)}`);
}

/** A cheap authenticated call that also checks the account number belongs to these keys. */
export async function testPayoutAccount(acc: Pick<PayoutAccount, "keyId" | "keySecret" | "accountNumber">): Promise<Result<true>> {
  const r = await call<{ count: number }>(acc, `/payouts?account_number=${encodeURIComponent(acc.accountNumber)}&count=1`);
  return r.ok ? { ok: true, data: true } : r;
}

/** IMPS is instant up to ₹5 lakh; NEFT above that. UPI always for a UPI ID. */
export function payoutMode(method: "BANK" | "UPI", amountRupees: number): "IMPS" | "NEFT" | "UPI" {
  if (method === "UPI") return "UPI";
  return amountRupees <= 500_000 ? "IMPS" : "NEFT";
}
