"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { resetStaffPassword } from "@/actions/staff";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { KeyRound, Copy } from "lucide-react";

export function ResetPasswordButton({ staffId, email }: { staffId: string; email: string }) {
  const [isPending, startTransition] = useTransition();
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  function handleReset() {
    startTransition(async () => {
      const result = await resetStaffPassword(staffId);
      if (result.error) toast.error(result.error);
      else if (result.emailSent) toast.success(`New password emailed to ${result.email}.`);
      else if (result.tempPassword) setTempPassword(result.tempPassword);
    });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={handleReset} disabled={isPending}>
        <KeyRound className="h-4 w-4" /> {isPending ? "Resetting…" : "Reset Password"}
      </Button>

      <Dialog open={!!tempPassword} onOpenChange={(open) => !open && setTempPassword(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Password reset</DialogTitle>
            <DialogDescription>
              We couldn&apos;t email {email}. Share this new temporary password with them securely.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-4 text-sm">
            <code className="font-mono">{tempPassword}</code>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => {
                if (tempPassword) navigator.clipboard.writeText(tempPassword);
                toast.success("Password copied.");
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setTempPassword(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
