"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import type { ActionResult } from "@/actions/auth";

/** Icon button that asks for confirmation, runs a server action, then optionally navigates. */
export function ConfirmActionButton({
  action,
  label,
  confirmMessage,
  redirectTo,
}: {
  action: () => Promise<ActionResult>;
  label: string;
  confirmMessage: string;
  redirectTo?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleClick() {
    if (!window.confirm(confirmMessage)) return;
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Done.");
      if (redirectTo) router.push(redirectTo);
    });
  }

  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={isPending} onClick={handleClick}>
      <Trash2 className="h-3.5 w-3.5 text-destructive" />
    </Button>
  );
}
