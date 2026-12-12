import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ICON_TILE, type Tone } from "@/lib/tones";

/**
 * The top of every page: an optional tinted icon tile, a strong title, a
 * one-line description and right-aligned actions. On phones the icon tile is
 * dropped and the actions sit beneath the title in an even two-column grid
 * (an odd last one spans both) — tidy at any count, never scrolling sideways.
 */
export function PageHeader({
  title,
  description,
  actions,
  icon: Icon,
  eyebrow,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
  /** Kept for API compatibility; icons render neutral by design. */
  tone?: Tone;
  /** Small uppercase label above the title (e.g. a module or parent page). */
  eyebrow?: ReactNode;
  /** Extra content rendered under the header row (tabs, meta chips…). */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-5 md:mb-6", className)}>
      <div className="flex flex-col gap-3.5 md:flex-row md:items-end md:justify-between md:gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          {Icon ? (
            <div className={cn("mt-0.5 hidden size-9 shrink-0 md:flex items-center justify-center rounded-lg", ICON_TILE)}>
              <Icon className="size-4.5" strokeWidth={1.75} />
            </div>
          ) : null}
          <div className="min-w-0">
            {eyebrow ? <p className="text-label mb-1">{eyebrow}</p> : null}
            <h1 className="font-heading text-[clamp(1.625rem,1.35rem+0.8vw,2rem)] leading-tight font-semibold tracking-[-0.04em] text-balance text-foreground">{title}</h1>
            {description ? (
              <p className="mt-0.5 max-w-2xl text-[0.9375rem] text-pretty text-muted-foreground md:text-sm">{description}</p>
            ) : null}
          </div>
        </div>
        {actions ? (
          <div className="page-actions md:shrink-0 print:hidden">
            {actions}
          </div>
        ) : null}
      </div>
      {children ? <div className="mt-4 md:mt-5">{children}</div> : null}
    </header>
  );
}
