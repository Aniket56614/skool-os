"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { toggleSchoolActive } from "@/actions/platform";
import { Button } from "@/components/ui/button";

export function ToggleSchoolActiveButton({ schoolId, isActive }: { schoolId: string; isActive: boolean }) {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await toggleSchoolActive(schoolId);
      if (result.error) toast.error(result.error);
    });
  }

  return (
    <Button variant={isActive ? "outline" : "default"} size="sm" onClick={handleClick} disabled={isPending}>
      {isPending ? "Saving…" : isActive ? "Deactivate" : "Reactivate"}
    </Button>
  );
}
