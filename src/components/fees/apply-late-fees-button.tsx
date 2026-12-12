"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { applyLateFees } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { AlarmClockOff } from "lucide-react";

export function ApplyLateFeesButton() {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await applyLateFees();
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={handleClick} disabled={isPending}>
      <AlarmClockOff className="h-4 w-4" /> {isPending ? "Applying…" : "Apply Late Fees"}
    </Button>
  );
}
