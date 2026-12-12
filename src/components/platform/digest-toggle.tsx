"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setWeeklyDigest } from "@/actions/platform-team";
import { Switch } from "@/components/ui/switch";

/** "Email me a weekly digest" for the signed-in Super Admin. */
export function DigestToggle({ on }: { on: boolean }) {
  const [value, setValue] = useState(on);
  const [isPending, startTransition] = useTransition();
  return (
    <label className="flex items-start justify-between gap-4 text-sm">
      <span>
        <span className="font-medium">Email me a weekly digest</span>
        <span className="block text-[0.8125rem] text-muted-foreground">
          Every Monday at 9am: tickets waiting, trial requests, schools at risk, plans ending and overdue invoices — the parts your role handles.
        </span>
      </span>
      <Switch
        checked={value}
        disabled={isPending}
        aria-label="Email me a weekly digest"
        onCheckedChange={(checked) => {
          setValue(checked);
          startTransition(async () => {
            const r = await setWeeklyDigest(checked);
            if (r.error) {
              setValue(!checked);
              toast.error(r.error);
            } else toast.success(r.success);
          });
        }}
      />
    </label>
  );
}
