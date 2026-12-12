"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { sendFeeReminders } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { BellRing } from "lucide-react";

export function SendRemindersButton() {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await sendFeeReminders();
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={handleClick} disabled={isPending}>
      <BellRing className="h-4 w-4" /> {isPending ? "Sending…" : "Send Fee Reminders"}
    </Button>
  );
}
