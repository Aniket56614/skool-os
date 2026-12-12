import type { ReactNode } from "react";
import { DayBrief, type BriefItem } from "@/components/dashboard/dashboard-hero";
import { cn } from "@/lib/utils";

/**
 * The calm top of a platform page, in the dashboard's voice: a headline that
 * says the answer ("All quiet.", "3 schools want a trial."), one supporting
 * line, optional status chips, and whatever the page leads with underneath
 * (a search bar, a drop zone).
 */
export function PlatformHero({
  title,
  description,
  chips,
  emptyChip,
  actions,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Status chips under the headline; omit for none, [] to show `emptyChip`. */
  chips?: BriefItem[];
  emptyChip?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="mb-9 sm:mb-10">
      <div className="animate-rise flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="font-heading text-[1.875rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance sm:text-[2.5rem]">{title}</h1>
          {description ? <p className="mt-2.5 max-w-2xl text-[0.9375rem] text-pretty text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="page-actions md:shrink-0">{actions}</div> : null}
      </div>
      {chips ? <DayBrief items={chips} emptyLabel={emptyChip} label="Needs a look" /> : null}
      {children ? (
        <div className="animate-rise mt-7" style={{ "--stagger-delay": "120ms" } as React.CSSProperties}>
          {children}
        </div>
      ) : null}
    </section>
  );
}

export type FlatStat = { label: string; value: string; note?: string; tone?: "rose" | "amber" | "emerald" };

const TONE = { rose: "text-rose", amber: "text-amber", emerald: "text-emerald" } as const;

/** A row of figures separated by hairlines: no boxes, no icons. Two to a row on phones. */
export function FlatStats({ stats, label, className }: { stats: FlatStat[]; label: string; className?: string }) {
  return (
    <dl aria-label={label} className={cn("grid grid-cols-2 gap-y-6 border-y py-5 sm:flex sm:divide-x sm:divide-border", className)}>
      {stats.map((s) => (
        <div key={s.label} className="min-w-0 px-0 sm:flex-1 sm:px-6 sm:first:pl-0 max-sm:odd:pr-4 max-sm:even:border-l max-sm:even:pl-4">
          <dt className="text-[0.8125rem] text-muted-foreground">{s.label}</dt>
          <dd className="text-metric mt-2 text-[1.75rem] text-foreground">{s.value}</dd>
          {s.note ? <dd className={cn("mt-1.5 text-[0.8125rem] text-subtle-foreground", s.tone && TONE[s.tone])}>{s.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** A section heading set directly on the page (no card), with an optional count and action. */
export function Heading({ children, count, action, description }: { children: ReactNode; count?: ReactNode; action?: ReactNode; description?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-heading flex items-baseline gap-2">
          {children}
          {count !== undefined ? <span className="text-[0.8125rem] font-medium text-subtle-foreground tabular-nums">{count}</span> : null}
        </h2>
        {description ? <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** An empty state that says what will appear here and why, set quietly on the page. */
export function QuietEmpty({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-4 rounded-2xl border border-dashed px-5 py-6 sm:px-6">
      <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-muted/60 text-subtle-foreground [&_svg]:size-4.5">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <div className="mt-1 max-w-prose text-sm text-pretty text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}
