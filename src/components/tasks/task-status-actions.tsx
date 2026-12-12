"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, CheckCheck, Play, Send, Undo2, X, type LucideIcon } from "lucide-react";
import { updateTaskStatus } from "@/actions/tasks";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getAllowedNextStatuses, type TaskTransitionContext } from "@/lib/task-transitions";
import { cn } from "@/lib/utils";
import type { TaskStatus, TaskType } from "@prisma/client";

type Move = { status: TaskStatus; label: string };

const MOVE_UI: Record<string, { label: string; icon: LucideIcon; primary: boolean; destructive?: boolean; asksReason?: boolean }> = {
  Approve: { label: "Approve", icon: Check, primary: true },
  Reject: { label: "Reject", icon: X, primary: false, destructive: true, asksReason: true },
  "Start Progress": { label: "Start working", icon: Play, primary: true },
  "Submit for Review": { label: "Submit for review", icon: Send, primary: true },
  "Mark Reviewed": { label: "Mark reviewed", icon: CheckCheck, primary: true },
  "Mark Completed": { label: "Mark complete", icon: Check, primary: true },
  "Send Back": { label: "Send back", icon: Undo2, primary: false, asksReason: true },
};

const REASON_COPY: Record<string, { title: string; description: string; placeholder: string }> = {
  Reject: {
    title: "Reject this request?",
    description: "Say why, so the requester knows what to change. Your note is added to the activity.",
    placeholder: "e.g. Over this term's budget — resubmit in January.",
  },
  "Send Back": {
    title: "Send back for changes?",
    description: "It returns to In progress. Say what still needs doing.",
    placeholder: "e.g. Section B marks are missing.",
  },
};

/**
 * The buttons for every status move the viewer is allowed to make. Moves that
 * undo someone's work (Reject, Send back) ask for a short reason first, which
 * is posted as a comment with the change.
 */
export function TaskStatusActions({
  taskId,
  type,
  status,
  context,
  size = "default",
  className,
}: {
  taskId: string;
  type: TaskType;
  status: TaskStatus;
  context: TaskTransitionContext;
  size?: "sm" | "default";
  className?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [pendingMove, setPendingMove] = useState<TaskStatus | null>(null);
  const [asking, setAsking] = useState<Move | null>(null);
  const [note, setNote] = useState("");
  const allowed = getAllowedNextStatuses(type, status, context);

  function run(move: Move, withNote?: string) {
    setPendingMove(move.status);
    startTransition(async () => {
      const result = await updateTaskStatus(taskId, move.status, withNote?.trim() || undefined);
      setPendingMove(null);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Updated.");
      setAsking(null);
      setNote("");
    });
  }

  if (allowed.length === 0) return null;

  return (
    <>
      <div className={cn("grid grid-cols-2 gap-2 sm:flex sm:flex-wrap", allowed.length === 1 && "grid-cols-1", className)}>
        {/* The forward move leads; undo-style moves follow. */}
        {[...allowed]
          .sort((a, b) => Number(MOVE_UI[b.label]?.primary ?? false) - Number(MOVE_UI[a.label]?.primary ?? false))
          .map((move) => {
            const ui = MOVE_UI[move.label] ?? { label: move.label, icon: Check, primary: true };
            return (
              <Button
                key={move.status}
                size={size}
                variant={ui.primary ? "default" : "outline"}
                className={cn(ui.destructive && "text-rose hover:border-rose/40 hover:bg-rose/10 hover:text-rose")}
                disabled={isPending && pendingMove !== move.status}
                loading={isPending && pendingMove === move.status && !asking}
                onClick={() => (ui.asksReason ? setAsking(move) : run(move))}
              >
                <ui.icon /> {ui.label}
              </Button>
            );
          })}
      </div>

      <Dialog open={!!asking} onOpenChange={(open) => !open && !isPending && setAsking(null)}>
        <DialogContent className="sm:max-w-md">
          {asking ? (
            <>
              <DialogHeader>
                <DialogTitle>{REASON_COPY[asking.label]?.title ?? asking.label}</DialogTitle>
                <DialogDescription>{REASON_COPY[asking.label]?.description}</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor={`reason-${taskId}`}>
                  Reason <span className="font-normal text-subtle-foreground">(recommended)</span>
                </Label>
                <Textarea
                  id={`reason-${taskId}`}
                  rows={3}
                  autoFocus
                  value={note}
                  maxLength={1000}
                  placeholder={REASON_COPY[asking.label]?.placeholder}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(asking, note);
                  }}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" disabled={isPending} onClick={() => setAsking(null)}>
                  Cancel
                </Button>
                <Button variant={asking.status === "REJECTED" ? "destructive" : "default"} loading={isPending} onClick={() => run(asking, note)}>
                  {MOVE_UI[asking.label]?.label ?? asking.label}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
