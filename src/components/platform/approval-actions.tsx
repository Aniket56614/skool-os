"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Undo2, X } from "lucide-react";
import { approveRequest, rejectRequest, withdrawRequest } from "@/actions/platform-approvals";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Approve / reject for another Owner's request, or withdraw your own. */
export function ApprovalActions({ id, mine }: { id: string; mine: boolean }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();
  const run = (fn: () => Promise<{ error?: string; success?: string }>) =>
    startTransition(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else if (r.success) toast.success(r.success);
    });

  if (mine) {
    return (
      <Button size="sm" variant="outline" loading={isPending} onClick={() => run(() => withdrawRequest(id))}>
        {!isPending ? <Undo2 /> : null} Withdraw
      </Button>
    );
  }
  if (rejecting) {
    return (
      <form
        className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => rejectRequest(id, reason));
        }}
      >
        <Input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setRejecting(false)}
          placeholder="Why not? (optional)"
          aria-label="Reason for rejecting"
          className="h-8 min-w-0 flex-1 sm:w-56 sm:flex-none"
        />
        <Button type="submit" size="sm" variant="destructive" loading={isPending}>
          Reject
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>
          Cancel
        </Button>
      </form>
    );
  }
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={isPending} onClick={() => setRejecting(true)}>
        <X /> Reject
      </Button>
      <Button size="sm" loading={isPending} onClick={() => run(() => approveRequest(id))}>
        {!isPending ? <Check /> : null} Approve
      </Button>
    </div>
  );
}
