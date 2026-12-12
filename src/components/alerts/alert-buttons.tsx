"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { resolveAlert, runAlertScanNow } from "@/actions/alerts";
import { Button } from "@/components/ui/button";
import { Check, RefreshCw } from "lucide-react";

export function RunScanButton() {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await runAlertScanNow();
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Scan complete.");
    });
  }

  return (
    <Button size="sm" disabled={isPending} onClick={handleClick}>
      <RefreshCw className={isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> {isPending ? "Scanning…" : "Run scan now"}
    </Button>
  );
}

export function ResolveAlertButton({ alertId }: { alertId: string }) {
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await resolveAlert(alertId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Alert resolved.");
    });
  }

  return (
    <Button variant="outline" size="sm" disabled={isPending} onClick={handleClick}>
      <Check className="h-4 w-4" /> Resolve
    </Button>
  );
}
