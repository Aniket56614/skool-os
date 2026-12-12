"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserPlus } from "lucide-react";
import type { ActionResult } from "@/actions/auth";

export function AssignStudentForm({
  stops,
  action,
}: {
  stops: { value: string; label: string }[];
  action: (values: Record<string, string>) => Promise<ActionResult>;
}) {
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [chosenStopId, setChosenStopId] = useState("");
  const [isPending, startTransition] = useTransition();
  // The stops list changes while this form stays mounted (stops get added/removed), so never trust stale state.
  const stopId = stops.some((s) => s.value === chosenStopId) ? chosenStopId : (stops[0]?.value ?? "");

  if (stops.length === 0) {
    return <p className="text-sm text-muted-foreground">Add at least one stop before assigning students.</p>;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await action({ admissionNumber, stopId });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Assigned.");
      setAdmissionNumber("");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2">
      <div className="space-y-1.5">
        <label htmlFor="assign-adm" className="text-xs font-medium text-muted-foreground">
          Admission number
        </label>
        <Input id="assign-adm" value={admissionNumber} onChange={(e) => setAdmissionNumber(e.target.value)} placeholder="e.g. ADM-1001" className="w-48" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="assign-stop" className="text-xs font-medium text-muted-foreground">
          Stop
        </label>
        <select
          id="assign-stop"
          value={stopId}
          onChange={(e) => setChosenStopId(e.target.value)}
          className="h-9 min-w-44 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {stops.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm" disabled={isPending || !admissionNumber.trim()}>
        <UserPlus className="h-4 w-4" /> {isPending ? "Assigning…" : "Assign"}
      </Button>
    </form>
  );
}
