"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { assignSubstitute } from "@/actions/substitutions";
import { Button } from "@/components/ui/button";

const SELECT_CLASS =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** Pick a free teacher for one period; the best match is pre-selected. */
export function SubstitutePicker({ dateKey, slotId, candidates, currentId }: { dateKey: string; slotId: string; candidates: { staffId: string; name: string; reason: string }[]; currentId?: string }) {
  const [value, setValue] = useState(currentId ?? candidates[0]?.staffId ?? "");
  const [isPending, startTransition] = useTransition();
  if (candidates.length === 0) return <p className="text-sm text-rose">No teacher is free this period.</p>;
  return (
    <div className="flex w-full gap-2 sm:w-auto">
      <select aria-label="Substitute teacher" value={value} onChange={(e) => setValue(e.target.value)} className={`${SELECT_CLASS} sm:w-72`}>
        {candidates.map((c) => (
          <option key={c.staffId} value={c.staffId}>
            {c.name} ({c.reason})
          </option>
        ))}
      </select>
      <Button
        size="sm"
        disabled={!value || isPending || value === currentId}
        onClick={() =>
          startTransition(async () => {
            const r = await assignSubstitute(dateKey, slotId, value);
            if (r.error) toast.error(r.error);
            else toast.success(r.success ?? "Assigned.");
          })
        }
      >
        {isPending ? "Saving…" : currentId ? "Change" : "Assign"}
      </Button>
    </div>
  );
}
