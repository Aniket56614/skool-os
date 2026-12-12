"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Eye } from "lucide-react";
import { startPlatformPreview } from "@/actions/platform-preview";
import { cn } from "@/lib/utils";

const ROLES = [
  { role: "SUPPORT", label: "Support" },
  { role: "BILLING", label: "Billing" },
] as const;

/** "Preview as Support / Billing" for Owners, to check what each role can reach. */
export function PreviewControls() {
  const [isPending, startTransition] = useTransition();
  const start = (role: (typeof ROLES)[number]["role"]) =>
    startTransition(async () => {
      const r = await startPlatformPreview(role);
      if (r?.error) toast.error(r.error);
    });
  return (
    <div
      role="group"
      aria-label="Preview the platform as another role"
      title="See the platform as that role would, for up to 4 hours"
      className={cn("inline-flex h-8 items-stretch overflow-hidden rounded-lg border text-sm", isPending && "opacity-60")}
    >
      <span className="flex items-center gap-1.5 border-r bg-muted/40 px-2.5 text-muted-foreground">
        <Eye className="size-3.5" aria-hidden /> Preview as
      </span>
      {ROLES.map((r, i) => (
        <button
          key={r.role}
          type="button"
          disabled={isPending}
          onClick={() => start(r.role)}
          className={cn(
            "px-3 font-medium transition-colors outline-none hover:bg-accent focus-visible:bg-accent focus-visible:text-primary disabled:cursor-wait",
            i > 0 && "border-l"
          )}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}
