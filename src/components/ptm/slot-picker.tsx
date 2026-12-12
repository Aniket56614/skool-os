"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { bookPtmSlot } from "@/actions/ptm";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Big tap-friendly time buttons for one child's meeting. Taken times are
 * shown but disabled, so families can see the day filling up.
 */
export function PtmSlotPicker({
  sessionId,
  studentId,
  slots,
  taken,
  current,
  withNote = true,
  submitLabel,
}: {
  sessionId: string;
  studentId: string;
  slots: { time: string; label: string }[];
  /** Times booked by other families with the same teacher. */
  taken: string[];
  /** This child's current booking, when moving it. */
  current?: string | null;
  withNote?: boolean;
  submitLabel?: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();
  const free = slots.filter((s) => !taken.includes(s.time) || s.time === current);

  function book() {
    if (!picked) return;
    startTransition(async () => {
      const result = await bookPtmSlot(sessionId, { studentId, slotTime: picked, ...(withNote ? { parentNote: note } : {}) });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Booked.");
        setPicked(null);
      }
    });
  }

  if (free.length === 0) return <p className="text-sm text-muted-foreground">Every time with this teacher is taken. Please contact the class teacher.</p>;

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Meeting time" className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
        {slots.map((s) => {
          const isTaken = taken.includes(s.time) && s.time !== current;
          const on = picked === s.time;
          return (
            <button
              key={s.time}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={isTaken || s.time === current}
              onClick={() => setPicked(s.time)}
              className={cn(
                "h-10 rounded-lg border text-sm tabular-nums transition-colors",
                on ? "border-primary bg-primary/15 font-medium text-foreground" : "border-input text-foreground hover:bg-accent/50",
                s.time === current && "border-primary/50 bg-primary/10 text-primary",
                isTaken && "cursor-not-allowed border-dashed text-subtle-foreground line-through hover:bg-transparent"
              )}
            >
              {s.label}
            </button>
          );
        })}
      </div>
      {withNote ? (
        <div className="space-y-1.5">
          <Label htmlFor={`note-${studentId}`}>Anything you&apos;d like to discuss? (optional)</Label>
          <Textarea id={`note-${studentId}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Maths homework, friendships, upcoming exams" />
        </div>
      ) : null}
      <Button onClick={book} disabled={!picked || isPending} className="w-full sm:w-auto">
        {isPending ? "Booking…" : picked ? `${submitLabel ?? (current ? "Move to" : "Book")} ${slots.find((s) => s.time === picked)?.label}` : "Pick a time"}
      </Button>
    </div>
  );
}
