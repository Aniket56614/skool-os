"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertCircle, Check } from "lucide-react";
import { disconnectPlatformGateway, savePlatformGateway, setPlatformGatewayEnabled, testPlatformGateway } from "@/actions/invoice-payments";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CopyField } from "@/components/shared/copy-field";
import { cn } from "@/lib/utils";

export type PlatformGatewayView = { keyId: string; testMode: boolean; enabled: boolean; webhookSet: boolean };

/**
 * Skool OS's own Razorpay account, which plan invoices are paid into. Kept
 * apart from each school's account (which only ever receives that school's fees).
 */
export function PlanPaymentSettings({ gateway, webhookUrl }: { gateway: PlatformGatewayView | null; webhookUrl: string }) {
  const [replacing, setReplacing] = useState(false);
  if (!gateway) {
    return (
      <div className="space-y-3">
        <p className="max-w-prose text-sm text-muted-foreground">
          Connect the Skool OS Razorpay account and school admins get a Pay button on each unpaid invoice (Your plan page). A paid invoice is marked paid and renews the plan on its own. Start with test keys: while they&apos;re in use, only you see the button, when viewing a school.
        </p>
        <KeysForm webhookUrl={webhookUrl} submitLabel="Connect Razorpay" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
          <EnabledSwitch initial={gateway.enabled} />
          <span className="min-w-0">
            <span className="block font-medium">Schools can pay invoices online</span>
            <span className="block text-xs text-muted-foreground">
              {gateway.testMode ? "Test keys: only a Super Admin viewing a school sees Pay. No real money moves." : "Live: payments go to the Skool OS bank account."}
            </span>
          </span>
        </label>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", gateway.testMode ? "tone-amber border-tone/40 bg-tone/10 text-tone" : "tone-emerald border-tone/40 bg-tone/10 text-tone")}>
          {gateway.testMode ? "Test mode" : "Live"}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <p className="text-xs text-muted-foreground">
          Key ID <span className="font-medium text-foreground tabular-nums">{maskKey(gateway.keyId)}</span>. The secret is stored encrypted and never shown.
        </p>
        <div className="flex flex-wrap gap-2">
          <TestButton />
          <Button type="button" variant="outline" size="sm" onClick={() => setReplacing((v) => !v)} aria-expanded={replacing}>
            {replacing ? "Keep current keys" : "Replace keys"}
          </Button>
          <DisconnectButton />
        </div>
      </div>
      {replacing ? <KeysForm webhookUrl={null} submitLabel="Check and save keys" initialKeyId={gateway.keyId} enabled={gateway.enabled} onDone={() => setReplacing(false)} /> : null}

      <div className="border-t pt-4">
        <p className="max-w-prose text-xs text-muted-foreground">
          So an invoice is marked paid even if the school closes the page before payment finishes: in Razorpay, add a webhook with this URL and the events payment.captured and order.paid, then save its secret under Replace keys.
        </p>
        <CopyField value={webhookUrl} />
        <p className={cn("mt-2 flex items-center gap-1.5 text-xs", gateway.webhookSet ? "text-emerald" : "text-amber")}>
          {gateway.webhookSet ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          {gateway.webhookSet ? "Webhook secret saved." : "No webhook secret yet."}
        </p>
      </div>
    </div>
  );
}

function KeysForm({
  webhookUrl,
  submitLabel,
  initialKeyId = "",
  enabled = true,
  onDone,
}: {
  webhookUrl: string | null;
  submitLabel: string;
  initialKeyId?: string;
  enabled?: boolean;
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
      const r = await savePlatformGateway({ keyId, keySecret, webhookSecret, enabled });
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
    <form onSubmit={submit} className="space-y-3">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-muted-foreground">
          Key ID
          <Input value={keyId} onChange={(e) => setKeyId(e.target.value.trim())} placeholder="rzp_test_… or rzp_live_…" autoComplete="off" spellCheck={false} className="mt-1" required />
        </label>
        <label className="text-xs text-muted-foreground">
          Key secret
          <Input type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" className="mt-1" required={needsSecret} placeholder={needsSecret ? undefined : "Unchanged"} />
        </label>
        <label className="text-xs text-muted-foreground">
          Webhook secret (optional)
          <Input type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} autoComplete="new-password" className="mt-1" />
        </label>
      </div>
      {webhookUrl ? (
        <div className="text-xs text-subtle-foreground">
          Webhook URL for Razorpay (events payment.captured and order.paid):
          <CopyField value={webhookUrl} />
        </div>
      ) : null}
      <Button type="submit" size="sm" disabled={isPending || !keyId || (needsSecret && !keySecret)} className="max-sm:w-full">
        {isPending ? "Checking with Razorpay…" : submitLabel}
      </Button>
    </form>
  );
}

function EnabledSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [, startTransition] = useTransition();
  return (
    <Switch
      checked={on}
      aria-label="Schools can pay invoices online"
      onCheckedChange={(v) => {
        setOn(v);
        startTransition(async () => {
          const r = await setPlatformGatewayEnabled(v);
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
          const r = await testPlatformGateway();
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
        if (!window.confirm("Disconnect Razorpay and delete the saved keys? Schools won't be able to pay invoices online until keys are added again.")) return;
        startTransition(async () => {
          const r = await disconnectPlatformGateway();
          if (r.error) toast.error(r.error);
          else toast.success(r.success);
        });
      }}
    >
      {isPending ? "Disconnecting…" : "Disconnect"}
    </Button>
  );
}

function maskKey(keyId: string) {
  const prefix = keyId.startsWith("rzp_live_") ? "rzp_live_" : keyId.startsWith("rzp_test_") ? "rzp_test_" : "";
  return `${prefix}…${keyId.slice(-4)}`;
}
