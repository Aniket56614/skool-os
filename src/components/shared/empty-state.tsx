import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/tones";

/**
 * An intentional empty state: one quiet icon, a clear headline, guidance and
 * (ideally) the action that fixes the emptiness.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  bordered = true,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  /** Kept for API compatibility; icons render neutral by design. */
  tone?: Tone;
  /** Smaller padding for use inside dashboard widgets. */
  compact?: boolean;
  /** Draws the dashed frame; turn off when already inside a card. */
  bordered?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "group relative flex flex-col items-center justify-center overflow-hidden text-center",
        compact ? "gap-3 px-4 py-8" : "gap-4 px-6 py-12 md:py-14",
        bordered && "rounded-xl border border-dashed border-border-strong bg-surface/50",
        className
      )}
    >
      <div aria-hidden className={cn("flex shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground", compact ? "size-10" : "size-12")}>
        <Icon className={compact ? "size-4.5" : "size-5"} strokeWidth={1.75} />
      </div>
      <div className="relative max-w-sm space-y-1">
        <p className={cn("font-heading font-semibold tracking-tight", compact ? "text-sm" : "text-base")}>{title}</p>
        {description ? <p className="text-[0.8125rem] text-pretty text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="relative flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  );
}
