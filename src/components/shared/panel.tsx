import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ICON_TILE, type Tone } from "@/lib/tones";

/**
 * The standard content container: a surface card with an optional header
 * (icon chip + title + description + trailing action). Used by dashboard
 * widgets and detail pages alike so every section reads the same way.
 */
export function Panel({
  title,
  description,
  icon: Icon,
  action,
  children,
  className,
  contentClassName,
  flush = false,
  style,
}: {
  title?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  /** Kept for API compatibility; icons render neutral by design. */
  tone?: Tone;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  contentClassName?: string;
  /** Removes content padding — for tables and edge-to-edge lists. */
  flush?: boolean;
  style?: React.CSSProperties;
}) {
  const hasHeader = title || action;
  return (
    <section className={cn("surface flex min-w-0 flex-col", className)} style={style}>
      {hasHeader ? (
        <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-4 sm:flex-nowrap sm:px-5", flush ? "border-b pb-3.5" : "pb-0")}>
          <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-2.5">
            {Icon ? (
              <div className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", ICON_TILE)}>
                <Icon className="size-3.5" strokeWidth={1.9} />
              </div>
            ) : null}
            <div className="min-w-0">
              {title ? <h2 className="text-heading truncate">{title}</h2> : null}
              {description ? <p className="truncate text-xs text-subtle-foreground">{description}</p> : null}
            </div>
          </div>
          {action ? <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1">{action}</div> : null}
        </div>
      ) : null}
      <div className={cn("min-w-0 flex-1", flush ? "" : "p-4 sm:p-5", hasHeader && !flush && "pt-4 sm:pt-4", contentClassName)}>
        {children}
      </div>
    </section>
  );
}
