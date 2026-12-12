"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { toggleUserActive } from "@/actions/users";
import { Button } from "@/components/ui/button";

export function ToggleUserActiveButton({ userId, isActive }: { userId: string; isActive: boolean }) {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await toggleUserActive(userId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  return (
    <Button variant={isActive ? "outline" : "default"} size="sm" onClick={handleClick} disabled={isPending}>
      {isPending ? "Saving…" : isActive ? "Deactivate" : "Reactivate"}
    </Button>
  );
}
