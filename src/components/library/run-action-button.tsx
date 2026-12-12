"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/actions/auth";

/** A small text button that runs a server action (optionally after a confirm) and toasts the result. */
export function RunActionButton({
  action,
  label,
  pendingLabel,
  confirmMessage,
}: {
  action: () => Promise<ActionResult>;
  label: string;
  pendingLabel?: string;
  confirmMessage?: string;
}) {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Done.");
    });
  }

  return (
    <Button variant="outline" size="sm" disabled={isPending} onClick={handleClick}>
      {isPending ? (pendingLabel ?? "Working…") : label}
    </Button>
  );
}
