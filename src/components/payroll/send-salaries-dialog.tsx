"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, AlertTriangle, RefreshCw, Send } from "lucide-react";
import { refreshRunPayouts, sendSalaries } from "@/actions/payroll-payouts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * Reviews what will be sent (who, how much, who is skipped, whose bank or
 * UPI details changed recently), then asks for the sender's password.
 */
export function SendSalariesDialog({
  runId,
  monthLabel,
  ready,
  missing,
  recentlyChanged,
  testMode,
  retry,
}: {
  runId: string;
  monthLabel: string;
  ready: { count: number; total: number };
  missing: { name: string; reason: string }[];
  recentlyChanged: { name: string; detail: string }[];
  testMode: boolean;
  /** Some were sent already: this sends the rest and retries failed ones. */
  retry: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await sendSalaries(runId, { password });
      if (r.error) {
        setError(r.error);
        return;
      }
      toast.success(r.success ?? "Sending salaries.");
      setPassword("");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(v) => (setOpen(v), setError(null))}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={ready.count === 0}>
          <Send className="h-4 w-4" /> {retry ? "Send remaining" : "Pay salaries online"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Send {monthLabel} salaries</DialogTitle>
            <DialogDescription>
              {rupees(ready.total)} to {ready.count} staff member{ready.count === 1 ? "" : "s"}, from the school&apos;s RazorpayX account. Each goes by IMPS/NEFT or UPI and shows Paid here once it lands.
            </DialogDescription>
          </DialogHeader>

          <div className="my-4 space-y-3 text-sm">
            {testMode ? <p className="rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-amber">Test mode: no real money moves.</p> : null}
            {recentlyChanged.length ? (
              <div className="rounded-lg border border-amber/40 bg-amber/5 px-3 py-2.5">
                <p className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-4 w-4 text-amber" /> Payment details changed in the last 30 days
                </p>
                <ul className="mt-1.5 space-y-0.5 text-[0.8125rem] text-muted-foreground">
                  {recentlyChanged.map((c) => (
                    <li key={c.name}>
                      <span className="text-foreground">{c.name}</span> · {c.detail}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs text-muted-foreground">Check with the staff member before sending if you didn&apos;t expect this.</p>
              </div>
            ) : null}
            {missing.length ? (
              <div className="rounded-lg border px-3 py-2.5">
                <p className="font-medium">
                  {missing.length} skipped: no payment details
                </p>
                <ul className="mt-1.5 max-h-28 space-y-0.5 overflow-y-auto text-[0.8125rem] text-muted-foreground">
                  {missing.map((m) => (
                    <li key={m.name}>
                      {m.name} · {m.reason}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs text-muted-foreground">Add their bank account or UPI ID under Salaries, then send the rest from here.</p>
              </div>
            ) : null}
            <div className="space-y-1.5 pt-1">
              <Label htmlFor="payout-password">Your password</Label>
              <Input id="payout-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <p className="text-xs text-muted-foreground">Confirms it&apos;s you sending the school&apos;s money.</p>
            </div>
            {error ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending || !password}>
              {isPending ? "Sending…" : `Send ${rupees(ready.total)}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks RazorpayX for the latest on payouts still on their way. */
export function RefreshPayoutsButton({ runId }: { runId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          const r = await refreshRunPayouts(runId);
          if (r.error) toast.error(r.error);
          else {
            toast.success(r.success);
            router.refresh();
          }
        })
      }
    >
      <RefreshCw className={isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Refresh status
    </Button>
  );
}
