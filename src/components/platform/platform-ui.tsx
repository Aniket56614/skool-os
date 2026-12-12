import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Building blocks shared by every Super Admin page, so the platform console
 * reads as one product: a section card, hover rows, meters and meta pills.
 * Cards take the app-wide card hover (cursor spotlight + top-edge light);
 * rows take the table-row hover (tint + a sky bar at the leading edge).
 */

/** A titled surface card. `flush` drops the body padding for edge-to-edge row lists. */
export function PlatformSection({
  title,
  description,
  count,
  action,
  flush = false,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Small figure beside the title (items in the list, steps done…). */
  count?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("surface flex min-w-0 flex-col overflow-hidden", className)}>
      <header className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5", flush ? "border-b pb-3.5" : "pb-0")}>
        <div className="min-w-0 flex-[1_1_14rem]">
          <h2 className="text-heading flex flex-wrap items-baseline gap-x-2">
            {title}
            {count !== undefined ? <span className="text-[0.8125rem] font-medium text-subtle-foreground tabular-nums">{count}</span> : null}
          </h2>
          {description ? <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">{description}</p> : null}
        </div>
        {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
      </header>
      <div className={cn("min-w-0 flex-1", flush ? "" : "p-4 sm:p-5")}>{children}</div>
    </section>
  );
}

/** Hover treatment for a list row: faint tint and a sky bar sliding in at the leading edge. */
export const ROW_FX =
  "transition-[background-color,box-shadow] duration-200 ease-snappy hover:bg-accent/35 hover:shadow-[inset_2px_0_0_var(--primary)]";

/** A divided list of rows, edge to edge inside a flush section. */
export function RowList({ children, className, as: As = "ul" }: { children: ReactNode; className?: string; as?: "ul" | "ol" }) {
  return <As className={cn("divide-y divide-border text-sm", className)}>{children}</As>;
}

/** One row: title block on the left, `aside` (badges, figures, actions) on the right; stacks on phones. */
export function Row({
  title,
  meta,
  aside,
  href,
  className,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  /** Makes the whole row a link (only when `aside` holds no buttons). */
  href?: string;
  className?: string;
  /** Extra content under the title block (a description, a note). */
  children?: ReactNode;
}) {
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-foreground wrap-anywhere">{title}</div>
        {meta ? <div className="mt-0.5 text-[0.8125rem] text-muted-foreground wrap-anywhere">{meta}</div> : null}
        {children}
      </div>
      {aside ? <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{aside}</div> : null}
    </>
  );
  const cls = cn("flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5", ROW_FX, className);
  return (
    <li>
      {href ? (
        <Link href={href} className={cn(cls, "outline-none focus-visible:bg-accent/35 focus-visible:shadow-[inset_2px_0_0_var(--primary)]")}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

/** Plain "nothing here" line for inside a section. */
export function EmptyLine({ children, flush = false }: { children: ReactNode; flush?: boolean }) {
  return <p className={cn("text-sm text-muted-foreground", flush && "px-4 py-5 sm:px-5")}>{children}</p>;
}

/** A thin progress bar; turns red near its limit. */
export function Meter({ value, max, danger = 90, className }: { value: number; max: number; danger?: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      <div
        className={cn("animate-grow-x h-full rounded-full", pct >= danger ? "bg-destructive" : "bg-primary")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Small bordered pill for metadata (plan names, counts, modes). */
export function MetaPill({ children, tone, className }: { children: ReactNode; tone?: "danger" | "muted"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium wrap-anywhere",
        tone === "danger" ? "border-destructive/30 bg-destructive/10 text-destructive" : tone === "muted" ? "text-muted-foreground" : "bg-muted/40 text-foreground",
        className
      )}
    >
      {children}
    </span>
  );
}

/** "LABEL / value" tile used inside rows and summaries. */
export function Fact({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-label">{label}</p>
      <div className="mt-1 text-sm text-foreground tabular-nums wrap-anywhere">{children}</div>
    </div>
  );
}

/** ₹ figure short enough for a phone stat tile: ₹4.2L, ₹1.1Cr. */
export function compactInr(amount: number) {
  if (Math.abs(amount) < 100_000) return `₹${Math.round(amount).toLocaleString("en-IN")}`;
  return `₹${new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(amount)}`;
}
