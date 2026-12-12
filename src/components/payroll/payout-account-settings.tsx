"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertCircle, Check } from "lucide-react";
import { disconnectPayoutAccount, savePayoutAccount, setPayoutAccountEnabled, testPayoutConnection } from "@/actions/payroll-payouts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CopyField } from "@/components/shared/copy-field";
import { cn } from "@/lib/utils";

export type PayoutAccountView = { keyId: string; accountLast4: string; testMode: boolean; enabled: boolean; webhookSet: boolean };

/** The school's RazorpayX connection: salaries are paid out of this account, straight to each staff member. */
export function PayoutAccountSettings({ account, webhookUrl }: { account: PayoutAccountView | null; webhookUrl: string }) {
  const [replacing, setReplacing] = useState(false);
  if (!account) {
    return (
      <section aria-labelledby="connect-title" className="surface p-4 sm:p-6">
        <h2 id="connect-title" className="text-heading">
          Connect the school&apos;s RazorpayX account
        </h2>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          Salaries go from the school&apos;s RazorpayX current account straight to each staff member&apos;s bank account (IMPS/NEFT) or UPI ID. Skool OS never holds the money. Try it with test keys first: no real money moves.
        </p>
        <ol className="mt-5 space-y-4">
          <Step n={1} title="Activate RazorpayX">
            In the Razorpay dashboard, open RazorpayX and activate it with the school&apos;s business details. Add funds to its account.
          </Step>
          <Step n={2} title="Copy the keys and account number">
            Account &amp; Settings → API Keys for the Key ID and secret. Account &amp; Settings → Banking for the RazorpayX account number.
          </Step>
          <Step n={3} title="Paste them here">
            <KeysForm webhookUrl={webhookUrl} submitLabel="Connect RazorpayX" />
          </Step>
        </ol>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby="status-title" className="surface">
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
          <div>
            <h2 id="status-title" className="text-heading">
              {account.enabled ? "Salaries can be sent online" : "Salary payouts are off"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {account.testMode ? "Test keys: try it end to end, no real money moves." : "Live: salaries leave the school's RazorpayX account."} Paid from account ••••{account.accountLast4}.
            </p>
          </div>
          <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", account.testMode ? "tone-amber border-tone/40 bg-tone/10 text-tone" : "tone-emerald border-tone/40 bg-tone/10 text-tone")}>
            {account.testMode ? "Test mode" : "Live"}
          </span>
        </div>
        <div className="mt-3 flex items-center gap-3 border-t px-4 py-3.5 sm:px-5">
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-foreground">Send salaries online</span>
            <span className="block text-xs text-muted-foreground">Shows &ldquo;Pay salaries online&rdquo; on finalized payroll runs, for the admin, principal and vice principal.</span>
          </span>
          <EnabledSwitch initial={account.enabled} />
        </div>
      </section>

      <section aria-labelledby="keys-title" className="surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id="keys-title" className="text-heading">
              RazorpayX keys
            </h2>
            <p className="text-xs text-muted-foreground">
              Key ID <span className="font-medium text-foreground tabular-nums">{maskKey(account.keyId)}</span>. The secret is stored encrypted and never shown.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <TestButton />
            <Button type="button" variant="outline" size="sm" onClick={() => setReplacing((v) => !v)} aria-expanded={replacing}>
              {replacing ? "Keep current details" : "Change details"}
            </Button>
          </div>
        </div>
        {replacing ? (
          <div className="mt-4 border-t pt-4">
            <KeysForm webhookUrl={null} submitLabel="Check and save" initialKeyId={account.keyId} enabled={account.enabled} onDone={() => setReplacing(false)} />
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <p className="text-xs text-muted-foreground">Stop paying salaries online: the keys are deleted. Past payouts stay on record.</p>
          <DisconnectButton />
        </div>
      </section>

      <section aria-labelledby="webhook-title" className="surface p-4 sm:p-5">
        <h2 id="webhook-title" className="text-heading">
          Payout updates
        </h2>
        <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">
          So each salary shows Paid, Failed or Returned as soon as the bank answers. In RazorpayX, add a webhook with this URL and the payout events (payout.processed, payout.failed, payout.reversed, payout.queued, payout.pending, payout.rejected), then save its secret under Change details.
        </p>
        <CopyField value={webhookUrl} />
        <p className={cn("mt-2 flex items-center gap-1.5 text-xs", account.webhookSet ? "text-emerald" : "text-amber")}>
          {account.webhookSet ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          {account.webhookSet ? "Webhook secret saved." : "No webhook secret yet: use Refresh status on a run until it's added."}
        </p>
      </section>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
      <span aria-hidden className="flex size-7 items-center justify-center rounded-full border border-primary/40 text-xs font-semibold text-primary tabular-nums">
        {n}
      </span>
      <div className="min-w-0 pt-0.5">
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
        <div className="mt-0.5 text-sm text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

function KeysForm({ webhookUrl, submitLabel, initialKeyId = "", enabled = true, onDone }: { webhookUrl: string | null; submitLabel: string; initialKeyId?: string; enabled?: boolean; onDone?: () => void }) {
  const [keyId, setKeyId] = useState(initialKeyId);
  const [keySecret, setKeySecret] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const needsSecret = !initialKeyId || keyId !== initialKeyId;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await savePayoutAccount({ keyId, keySecret, accountNumber, webhookSecret, enabled });
      if (r.error) setError(r.error);
      else {
        toast.success(r.success ?? "Saved.");
        setKeySecret("");
        setWebhookSecret("");
        onDone?.();
      }
    });
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-3">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          Key ID
          <Input value={keyId} onChange={(e) => setKeyId(e.target.value.trim())} placeholder="rzp_test_… or rzp_live_…" autoComplete="off" spellCheck={false} className="mt-1" required />
        </label>
        <label className="text-xs text-muted-foreground">
          Key secret
          <Input type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" className="mt-1" required={needsSecret} placeholder={needsSecret ? undefined : "Unchanged"} />
        </label>
        <label className="text-xs text-muted-foreground">
          RazorpayX account number
          <Input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} inputMode="numeric" autoComplete="off" spellCheck={false} className="mt-1" required />
        </label>
        <label className="text-xs text-muted-foreground">
          Webhook secret (optional)
          <Input type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} autoComplete="new-password" className="mt-1" />
        </label>
      </div>
      {webhookUrl ? (
        <div className="text-xs text-subtle-foreground">
          Webhook URL for RazorpayX:
          <CopyField value={webhookUrl} />
        </div>
      ) : null}
      <Button type="submit" disabled={isPending || !keyId || !accountNumber || (needsSecret && !keySecret)} className="max-sm:w-full">
        {isPending ? "Checking with RazorpayX…" : submitLabel}
      </Button>
      <p className="text-xs text-subtle-foreground">The details are checked with RazorpayX before they&apos;re saved.</p>
    </form>
  );
}

function EnabledSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [, startTransition] = useTransition();
  return (
    <Switch
      checked={on}
      aria-label="Send salaries online"
      onCheckedChange={(v) => {
        setOn(v);
        startTransition(async () => {
          const r = await setPayoutAccountEnabled(v);
          if (r.error) {
            setOn(!v);
            toast.error(r.error);
          } else toast.success(r.success);
        });
      }}
    />
  );
}

function TestButton() {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const r = await testPayoutConnection();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        })
      }
    >
      {isPending ? "Checking…" : "Check connection"}
    </Button>
  );
}

function DisconnectButton() {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="text-destructive"
      disabled={isPending}
      onClick={() => {
        if (!window.confirm("Disconnect RazorpayX and delete the saved keys? Salaries can't be sent online until it's connected again.")) return;
        startTransition(async () => {
          const r = await disconnectPayoutAccount();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        });
      }}
    >
      {isPending ? "Disconnecting…" : "Disconnect RazorpayX"}
    </Button>
  );
}

function maskKey(keyId: string) {
  const prefix = keyId.startsWith("rzp_live_") ? "rzp_live_" : keyId.startsWith("rzp_test_") ? "rzp_test_" : "";
  return `${prefix}…${keyId.slice(-4)}`;
}
