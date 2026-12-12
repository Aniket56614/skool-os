import "server-only";

import { unguardedPrisma } from "@/lib/db";
import { tryDecryptSecret } from "@/lib/auth/secrets";
import type { Gateway } from "./razorpay";

/**
 * The platform's own Razorpay account: schools pay their plan invoices into
 * it, so this money reaches Skool OS (unlike fees, which go to each school's
 * account). Null when none is connected or its secret can't be read on this
 * server (saved under a different AUTH_SECRET).
 */
export async function loadPlatformGateway(): Promise<Gateway | null> {
  const row = await unguardedPrisma.platformPaymentGateway.findUnique({ where: { id: "default" } });
  if (!row) return null;
  const keySecret = tryDecryptSecret(row.keySecretEnc);
  if (!keySecret) {
    console.error("[billing] the platform's Razorpay secret can't be decrypted with this server's AUTH_SECRET");
    return null;
  }
  return {
    keyId: row.keyId,
    keySecret,
    webhookSecret: row.webhookSecretEnc ? tryDecryptSecret(row.webhookSecretEnc) : null,
    enabled: row.enabled,
    allowPartPayment: false,
    testMode: row.keyId.startsWith("rzp_test_"),
  };
}

/**
 * Whether this signed-in school user is offered "Pay online" for invoices.
 * Test keys only for a Super Admin viewing the school, so a school can't
 * renew its plan with test money while the platform is trying Razorpay out.
 */
export function invoicePaymentOpen(gw: Pick<Gateway, "enabled" | "testMode"> | null, session: { impersonatorId?: string | null }): boolean {
  return !!gw?.enabled && (!gw.testMode || !!session.impersonatorId);
}

/** Whether schools can pay invoices online for real (live keys, switched on): said on invoice PDFs and emails. */
export async function invoicesPayableOnline(): Promise<boolean> {
  const row = await unguardedPrisma.platformPaymentGateway.findUnique({ where: { id: "default" }, select: { enabled: true, keyId: true } });
  return !!row?.enabled && row.keyId.startsWith("rzp_live_");
}
