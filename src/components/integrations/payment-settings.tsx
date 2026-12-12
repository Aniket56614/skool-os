"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { disconnectGateway, saveGatewaySettings, setGatewayOption, testGatewayConnection } from "@/actions/payments";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { CopyField } from "@/components/shared/copy-field";
import { AlertCircle, Check, CreditCard, ShieldCheck } from "lucide-react";

export type GatewayView = { keyId: string; testMode: boolean; enabled: boolean; allowPartPayment: boolean; webhookSet: boolean };

/** The Razorpay connection: a short guided setup, then switches and the details the school's accountant needs. */
export function PaymentSettings({ gateway, webhookUrl }: { gateway: GatewayView | null; webhookUrl: string | null }) {
  const [replacing, setReplacing] = useState(false);
  if (!gateway) {
    return (
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <section aria-labelledby="connect-title" className="surface p-4 sm:p-6">
          <h2 id="connect-title" className="text-heading">
            Connect your school&apos;s Razorpay account
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Parents pay by UPI, card or net banking from the Fees page. The money goes straight to the school&apos;s bank account, and the receipt is issued and matched to their oldest dues automatically.
          </p>
          <ol className="mt-5 space-y-4">
            <Step n={1} title="Open a Razorpay account for the school">
              Sign up at razorpay.com with the school&apos;s PAN and bank details. You can try everything with test keys first; no real money moves.
            </Step>
            <Step n={2} title="Copy the API keys">
              In the Razorpay dashboard, go to Account &amp; Settings, then API Keys, and generate a key.
            </Step>
            <Step n={3} title="Paste them here">
              <KeysForm webhookUrl={webhookUrl} submitLabel="Connect Razorpay" />
            </Step>
          </ol>
        </section>
        <ParentPreview />
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-5">
        <section aria-labelledby="status-title" className="surface">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
            <div>
              <h2 id="status-title" className="text-heading">
                {gateway.enabled ? "Parents can pay online" : "Online payment is off"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {gateway.testMode ? "Using test keys: try it end to end, no real money moves." : "Live: payments go to the school's bank account."}
              </p>
            </div>
            <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", gateway.testMode ? "tone-amber border-tone/40 bg-tone/10 text-tone" : "tone-emerald border-tone/40 bg-tone/10 text-tone")}>
              {gateway.testMode ? "Test mode" : "Live"}
            </span>
          </div>
          <ul className="mt-3 divide-y border-t">
            <OptionRow option="enabled" label="Accept online payments" detail="Shows Pay online on the Fees page and the parent dashboard." initial={gateway.enabled} />
            <OptionRow option="allowPartPayment" label="Let parents choose the amount" detail="Off: they pay everything due this year in one go." initial={gateway.allowPartPayment} />
          </ul>
        </section>

        <section aria-labelledby="keys-title" className="surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 id="keys-title" className="text-heading">
                Razorpay keys
              </h2>
              <p className="text-xs text-muted-foreground">
                Key ID <span className="font-medium text-foreground tabular-nums">{maskKey(gateway.keyId)}</span>. The secret is stored encrypted and never shown.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <TestButton />
              <Button type="button" variant="outline" size="sm" onClick={() => setReplacing((v) => !v)} aria-expanded={replacing}>
                {replacing ? "Keep current keys" : "Replace keys"}
              </Button>
            </div>
          </div>
          {replacing ? (
            <div className="mt-4 border-t pt-4">
              <KeysForm webhookUrl={null} submitLabel="Check and save keys" initialKeyId={gateway.keyId} current={gateway} onDone={() => setReplacing(false)} />
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <p className="text-xs text-muted-foreground">Stop using Razorpay altogether: the keys are deleted from Skool OS. Past payments and receipts stay.</p>
            <DisconnectButton />
          </div>
        </section>

        <section aria-labelledby="webhook-title" className="surface p-4 sm:p-5">
          <h2 id="webhook-title" className="text-heading">
            Payment confirmations
          </h2>
          <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">
            So a payment is recorded even if the parent closes the page before it finishes. In Razorpay, add a webhook with this URL and the events payment.captured and order.paid, then save its secret with your keys.
          </p>
          {webhookUrl ? <CopyField value={webhookUrl} /> : null}
          <p className={cn("mt-2 flex items-center gap-1.5 text-xs", gateway.webhookSet ? "text-emerald" : "text-amber")}>
            {gateway.webhookSet ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
            {gateway.webhookSet ? "Webhook secret saved." : "No webhook secret yet: add one under Replace keys."}
          </p>
        </section>
      </div>
      <ParentPreview />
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

function KeysForm({
  webhookUrl,
  submitLabel,
  initialKeyId = "",
  current,
  onDone,
}: {
  webhookUrl: string | null;
  submitLabel: string;
  initialKeyId?: string;
  /** Existing settings, kept as they are when only the keys change. */
  current?: { enabled: boolean; allowPartPayment: boolean };
  onDone?: () => void;
}) {
  const [keyId, setKeyId] = useState(initialKeyId);
  const [keySecret, setKeySecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // Adding only a webhook secret to existing keys doesn't need the key secret again.
  const needsSecret = !initialKeyId || keyId !== initialKeyId;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await saveGatewaySettings({ keyId, keySecret, webhookSecret, enabled: String(current?.enabled ?? true), allowPartPayment: String(current?.allowPartPayment ?? false) });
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
      </div>
      <label className="block text-xs text-muted-foreground">
        Webhook secret (optional)
        <Input type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} autoComplete="new-password" className="mt-1" />
      </label>
      {webhookUrl ? (
        <div className="text-xs text-subtle-foreground">
          Webhook URL for Razorpay:
          <CopyField value={webhookUrl} />
        </div>
      ) : null}
      <Button type="submit" disabled={isPending || !keyId || (needsSecret && !keySecret)}>
        {isPending ? "Checking with Razorpay…" : submitLabel}
      </Button>
      <p className="text-xs text-subtle-foreground">The keys are checked with Razorpay before they&apos;re saved.</p>
    </form>
  );
}

function OptionRow({ option, label, detail, initial }: { option: "enabled" | "allowPartPayment"; label: string; detail: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [, startTransition] = useTransition();
  return (
    <li className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      <Switch
        checked={on}
        aria-label={label}
        onCheckedChange={(v) => {
          setOn(v);
          startTransition(async () => {
            const r = await setGatewayOption(option, v);
            if (r.error) {
              setOn(!v);
              toast.error(r.error);
            } else toast.success(r.success);
          });
        }}
      />
    </li>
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
        if (!window.confirm("Disconnect Razorpay and delete the saved keys? Parents won't be able to pay online until keys are added again.")) return;
        startTransition(async () => {
          const r = await disconnectGateway();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        });
      }}
    >
      {isPending ? "Disconnecting…" : "Disconnect Razorpay"}
    </Button>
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
          const r = await testGatewayConnection();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        })
      }
    >
      {isPending ? "Checking…" : "Check connection"}
    </Button>
  );
}

/** What a parent will see on their Fees page, so the school knows what it's switching on. */
function ParentPreview() {
  return (
    <aside aria-labelledby="parent-preview-title" className="min-w-0 lg:sticky lg:top-20 lg:h-fit">
      <h2 id="parent-preview-title" className="mb-2 text-sm font-medium text-foreground">
        What a parent sees
      </h2>
      <div aria-hidden className="rounded-[1.4rem] border border-border-strong bg-background p-3 shadow-card">
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5">
          <p className="text-sm font-medium text-foreground">₹9,000 due for Aadhya</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" /> UPI, cards and net banking. Paid straight to the school.
          </p>
          <div className="mt-3 flex h-9 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground">
            <CreditCard className="h-4 w-4" /> Pay ₹9,000 online
          </div>
        </div>
        <div className="mt-3 space-y-2 px-1 pb-1">
          <div className="h-2 w-2/3 rounded-full bg-muted" />
          <div className="h-2 w-1/2 rounded-full bg-muted" />
        </div>
      </div>
      <p className="mt-2 text-xs text-subtle-foreground">After paying, the parent gets the receipt in the app{" "}and on WhatsApp if that&apos;s on.</p>
    </aside>
  );
}

function maskKey(keyId: string) {
  const prefix = keyId.startsWith("rzp_live_") ? "rzp_live_" : keyId.startsWith("rzp_test_") ? "rzp_test_" : "";
  return `${prefix}…${keyId.slice(-4)}`;
}
