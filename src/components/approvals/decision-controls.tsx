"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ApprovalKind } from "@/lib/school-approvals";
import { approveMany, decideApproval } from "@/actions/school-approvals";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, XCircle } from "lucide-react";

/**
 * Note + approve/reject for one pending decision. When a rejection must be
 * explained, the reject button asks for the note first instead of failing.
 */
export function DecisionControls({
  kind,
  id,
  approveLabel = "Approve",
  rejectLabel = "Reject",
  rejectNeedsNote = false,
  className,
}: {
  kind: ApprovalKind;
  id: string;
  approveLabel?: string;
  rejectLabel?: string;
  rejectNeedsNote?: boolean;
  className?: string;
}) {
  const [note, setNote] = useState("");
  const [needNote, setNeedNote] = useState(false);
  const [isPending, startTransition] = useTransition();

  function decide(decision: "approve" | "reject") {
    if (decision === "reject" && rejectNeedsNote && !note.trim()) {
      setNeedNote(true);
      return;
    }
    startTransition(async () => {
      const result = await decideApproval(kind, id, decision, note);
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Done.");
    });
  }

  return (
    <div className={className ?? "flex flex-col gap-2 lg:w-72 lg:shrink-0"}>
      <Textarea
        rows={1}
        aria-label="Note"
        aria-invalid={needNote && !note.trim() ? true : undefined}
        placeholder={rejectNeedsNote ? "Note (needed to decline)" : "Optional note"}
        className="min-h-9 text-sm"
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          if (needNote) setNeedNote(false);
        }}
      />
      {needNote ? <p className="text-xs text-rose">Add a short note so they know why.</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="outline" className="text-rose hover:text-rose" disabled={isPending} onClick={() => decide("reject")}>
          <XCircle className="h-4 w-4" /> {rejectLabel}
        </Button>
        <Button size="sm" disabled={isPending} onClick={() => decide("approve")}>
          <CheckCircle2 className="h-4 w-4" /> {approveLabel}
        </Button>
      </div>
    </div>
  );
}

export function ApproveAllButton({ kind, ids, label }: { kind: ApprovalKind; ids: string[]; label: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={isPending || ids.length === 0}
      onClick={() => {
        if (!window.confirm(`${label}? Each one is approved exactly as if you'd approved it on its own.`)) return;
        startTransition(async () => {
          const r = await approveMany(kind, ids);
          if (r.error) toast.error(r.error);
          else toast.success(r.success ?? "Done.");
        });
      }}
    >
      {isPending ? "Approving…" : label}
    </Button>
  );
}
