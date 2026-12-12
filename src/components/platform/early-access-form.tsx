"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setSchoolEarlyAccess } from "@/actions/platform-schools";
import type { EarlyAccessFeature } from "@/lib/early-access";
import { Switch } from "@/components/ui/switch";

/** One switch per early-access feature for this school; saves on each change. */
export function EarlyAccessForm({ schoolId, features, enabled }: { schoolId: string; features: EarlyAccessFeature[]; enabled: string[] }) {
  const [on, setOn] = useState(new Set(enabled));
  const [isPending, startTransition] = useTransition();
  return (
    <ul className="divide-y rounded-lg border">
      {features.map((f) => (
        <li key={f.key}>
          <label className="flex items-start justify-between gap-4 px-3.5 py-3 text-sm">
            <span>
              <span className="font-medium">{f.label}</span>
              <span className="block text-[0.8125rem] text-muted-foreground">{f.description}</span>
            </span>
            <Switch
              checked={on.has(f.key)}
              disabled={isPending}
              aria-label={f.label}
              onCheckedChange={(checked) => {
                const next = new Set(on);
                if (checked) next.add(f.key);
                else next.delete(f.key);
                setOn(next);
                startTransition(async () => {
                  const r = await setSchoolEarlyAccess(schoolId, [...next]);
                  if (r.error) {
                    toast.error(r.error);
                    setOn(new Set(on));
                  } else toast.success(r.success);
                });
              }}
            />
          </label>
        </li>
      ))}
    </ul>
  );
}
