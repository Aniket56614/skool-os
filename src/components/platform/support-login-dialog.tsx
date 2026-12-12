"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { LifeBuoy } from "lucide-react";
import { startSupportSession } from "@/actions/impersonation";
import { requestSupportAccess } from "@/actions/support";
import type { SupportLoginState } from "@/lib/support-login-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const MODES = [
  { value: "READ_ONLY", label: "Read-only", hint: "Look around; nothing can be changed." },
  { value: "FULL_ACCESS", label: "Full access", hint: "Can change data. Changes are audited as made by you." },
] as const;

type Mode = (typeof MODES)[number]["value"];

/**
 * The "Support login" button. Depending on the school's setting it starts a
 * session straight away, asks the school for approval first, starts an
 * approved session, or is disabled.
 */
export function SupportLoginDialog({ schoolId, state, defaultReason = "" }: { schoolId: string; state: SupportLoginState; defaultReason?: string }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("READ_ONLY");
  const [reason, setReason] = useState(defaultReason);
  const [isPending, startTransition] = useTransition();

  const needsApproval = state.policy === "APPROVAL_REQUIRED" && !state.approved;

  if (state.disabledReason || (needsApproval && state.pending)) {
    return (
      <Button size="sm" variant="outline" disabled title={state.disabledReason ?? "Waiting for the school to approve your request."}>
        <LifeBuoy /> {state.disabledReason ? "Support login" : "Access requested"}
      </Button>
    );
  }

  if (state.approved) {
    const approved = state.approved;
    return (
      <Button
        size="sm"
        variant="outline"
        loading={isPending}
        onClick={() =>
          startTransition(async () => {
            const result = await startSupportSession(schoolId, approved);
            if (result?.error) toast.error(result.error);
          })
        }
      >
        <LifeBuoy /> Start approved session ({approved.mode === "READ_ONLY" ? "read-only" : "full access"})
      </Button>
    );
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      if (needsApproval) {
        const result = await requestSupportAccess(schoolId, { mode, reason });
        if (result.error) return void toast.error(result.error);
        toast.success(result.success);
        setOpen(false);
        return;
      }
      // Redirects on success, so only an error comes back.
      const result = await startSupportSession(schoolId, { mode, reason });
      if (result?.error) toast.error(result.error);
    });
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <LifeBuoy /> {needsApproval ? "Request support access" : "Support login"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{needsApproval ? "Ask the school for support access" : "Sign in to this school for support"}</DialogTitle>
            <DialogDescription>
              {needsApproval
                ? "This school approves each support sign-in. Its admins are notified; once approved you have 24 hours to start the session."
                : `You will be signed in as ${state.adminLabel ?? "the School Admin"} for up to 60 minutes. The session and your reason are shown to the school.`}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Access</legend>
              {MODES.map((m) => (
                <label key={m.value} className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm has-checked:border-primary">
                  <input type="radio" name="support-mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} className="mt-0.5 accent-primary" />
                  <span>
                    <span className="font-medium">{m.label}</span>
                    <span className="block text-xs text-muted-foreground">{m.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="space-y-2">
              <Label htmlFor="support-reason">Reason</Label>
              <Textarea id="support-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Admin can't find the fee structure for Class 5" />
            </div>
            <DialogFooter>
              <Button type="submit" loading={isPending} disabled={reason.trim().length < 5}>
                {needsApproval ? "Send request" : "Start session"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
