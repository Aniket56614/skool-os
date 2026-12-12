"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { giveGuardianAccess, giveStudentAccess, resendPortalLogin, type PortalAccessResult } from "@/actions/portal-access";
import type { IssuedLogin } from "@/lib/portal-access";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Copy, KeyRound, RotateCw } from "lucide-react";

type Target = { kind: "guardian"; guardianId: string } | { kind: "student" };

/**
 * Gives a guardian or the student their own portal login, or re-sends a fresh
 * temporary password for an existing one. The password is emailed; it is only
 * shown here when that email could not be sent.
 */
export function PortalAccessButton({
  studentId,
  target,
  login,
  hasEmail,
}: {
  studentId: string;
  target: Target;
  login: { userId: string; email: string; lastLoginAt: string | null } | null;
  hasEmail: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [unsent, setUnsent] = useState<IssuedLogin | null>(null);

  function run(action: () => Promise<PortalAccessResult>) {
    startTransition(async () => {
      const result = await action();
      if (result.error) return void toast.error(result.error);
      if (result.login && !result.login.emailSent) setUnsent(result.login);
      else toast.success(result.success ?? "Done.");
    });
  }

  const give = () =>
    run(() => (target.kind === "guardian" ? giveGuardianAccess(studentId, target.guardianId) : giveStudentAccess(studentId)));

  return (
    <>
      {login ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-xs text-subtle-foreground">
            Signs in as <span className="text-muted-foreground wrap-anywhere">{login.email}</span>
            {login.lastLoginAt ? null : ", not signed in yet"}
          </p>
          <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={() => run(() => resendPortalLogin(studentId, login.userId))}>
            <RotateCw className="size-3.5" /> {isPending ? "Sending…" : "Resend login"}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={isPending || !hasEmail} onClick={give}>
            <KeyRound className="size-3.5" /> {isPending ? "Creating…" : "Give portal access"}
          </Button>
          {hasEmail ? null : <span className="text-xs text-subtle-foreground">Add an email first</span>}
        </div>
      )}

      <Dialog open={!!unsent} onOpenChange={(open) => !open && setUnsent(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Login ready</DialogTitle>
            <DialogDescription>
              We couldn&apos;t email {unsent?.email}. Share these details securely. They&apos;ll choose a new password when they sign in.
            </DialogDescription>
          </DialogHeader>
          {unsent ? (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Email</span>
                <span className="min-w-0 font-medium wrap-anywhere">{unsent.email}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Temporary password</span>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-background px-2 py-1 font-mono">{unsent.tempPassword}</code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Copy password"
                    onClick={() => {
                      navigator.clipboard.writeText(unsent.tempPassword);
                      toast.success("Password copied.");
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setUnsent(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
