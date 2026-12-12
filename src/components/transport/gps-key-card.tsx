"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { createGpsKey, revokeGpsKey } from "@/actions/transport";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/shared/copy-field";

/**
 * The school's own key for GPS trackers. A new key is shown once, right
 * after it's made; afterwards only when it was made is known.
 */
export function GpsKeyCard({ endpoint, createdAt }: { endpoint: string | null; createdAt: string | null }) {
  const [newKey, setNewKey] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function makeKey() {
    if (createdAt && !window.confirm("Replace the GPS key? Trackers using the current key stop sending locations until you give them the new one.")) return;
    startTransition(async () => {
      const r = await createGpsKey();
      if (r.error || !r.key) {
        toast.error(r.error ?? "Couldn't make a key.");
        return;
      }
      setNewKey(r.key);
      toast.success(r.success ?? "GPS key ready.");
      router.refresh();
    });
  }

  function turnOff() {
    if (!window.confirm("Turn off the GPS key? Trackers stop sending locations until you make a new key.")) return;
    startTransition(async () => {
      const r = await revokeGpsKey();
      if (r.error) {
        toast.error(r.error);
        return;
      }
      setNewKey(null);
      toast.success(r.success ?? "Turned off.");
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="gps-key-title" className="surface mt-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="gps-key-title" className="text-heading">
            GPS trackers
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Give your tracker provider this address and key. Positions are matched to your vehicles by their GPS device ID.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {createdAt ? (
            <Button variant="ghost" size="sm" disabled={isPending} onClick={turnOff}>
              Turn off
            </Button>
          ) : null}
          <Button variant="outline" size="sm" disabled={isPending} onClick={makeKey}>
            {createdAt ? "Replace key" : "Create key"}
          </Button>
        </div>
      </div>

      {endpoint ? <CopyField value={endpoint} /> : null}

      {newKey ? (
        <div className="mt-3">
          <p className="text-xs font-medium text-amber">Copy this key now. It won&apos;t be shown again.</p>
          <CopyField value={newKey} />
          <p className="mt-1.5 text-xs text-subtle-foreground">Trackers send it as the header Authorization: Bearer &lt;key&gt;.</p>
        </div>
      ) : (
        <p className="mt-3 text-xs text-subtle-foreground">
          {createdAt ? `Key made ${formatDistanceToNow(new Date(createdAt), { addSuffix: true })}. Lost it? Replace it and update your trackers.` : "No key yet, so no tracker can send locations."}
        </p>
      )}
    </section>
  );
}
