import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "./animated-number";

export type DashboardStat = {
  label: string;
  value: string;
  icon: LucideIcon;
  /** One short line under the figure. */
  note?: string;
  /** Colours the note when it's a status or a change (e.g. "Not marked yet", "+1.0% vs last month"). */
  noteTone?: "amber" | "emerald" | "rose";
  href?: string;
};

const NOTE_TONE = { amber: "text-amber", emerald: "text-emerald", rose: "text-rose" } as const;

/** Counts up the leading whole number of a value ("1,204", "18 / 24"); anything else renders as-is. */
function StatValue({ value, delay }: { value: string; delay: number }) {
  const m = value.match(/^([\d,]+)(.*)$/);
  if (!m) return <>{value}</>;
  return (
    <>
      <AnimatedNumber value={Number(m[1].replace(/,/g, ""))} delay={delay} />
      {m[2]}
    </>
  );
}

/**
 * Today's headline numbers as one joined card with hairline dividers. Each
 * cell takes the app's card hover (cursor spotlight + top-edge light) and its
 * icon tilts to the accent; linked cells open the matching filtered list.
 */
export function StatRow({ stats, label = "Today in numbers", delay = 0 }: { stats: DashboardStat[]; label?: string; delay?: number }) {
  const three = stats.length === 3;
  return (
    <section aria-label={label}>
      <div
        className={cn(
          "grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border shadow-card",
          three ? "sm:grid-cols-3" : "sm:grid-cols-4"
        )}
      >
        {stats.map((s, i) => {
          const d = delay + i * 60;
          const Icon = s.icon;
          const body = (
            <div className="animate-rise flex h-full flex-col" style={{ "--stagger-delay": `${d}ms` } as React.CSSProperties}>
              <div className="flex items-start justify-between gap-3">
                <p className="pt-1 text-[0.8125rem] font-medium text-muted-foreground">{s.label}</p>
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-subtle-foreground ring-1 ring-border ring-inset transition-[color,background-color,rotate,scale] duration-300 ease-snappy group-hover/stat:-rotate-8 group-hover/stat:scale-110 group-hover/stat:bg-primary/12 group-hover/stat:text-primary group-hover/stat:ring-primary/25 max-sm:size-7"
                >
                  <Icon className="size-4 max-sm:size-3.5" strokeWidth={1.9} />
                </span>
              </div>
              <p className="text-metric mt-3 text-[1.875rem] wrap-anywhere text-foreground sm:text-[2.125rem]">
                <StatValue value={s.value} delay={d + 120} />
              </p>
              {s.note ? (
                <p className={cn("mt-2 text-[0.8125rem] text-subtle-foreground", s.noteTone && NOTE_TONE[s.noteTone])}>{s.note}</p>
              ) : null}
            </div>
          );
          const cls = cn("group/stat surface-fx relative block bg-card p-4 sm:p-5", three && i === 2 && "max-sm:col-span-2");
          return s.href ? (
            <Link
              key={s.label}
              href={s.href}
              aria-label={`${s.label}: ${s.value}${s.note ? `, ${s.note}` : ""}`}
              className={cn(cls, "outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset")}
            >
              {body}
            </Link>
          ) : (
            <div key={s.label} className={cls}>
              {body}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** A plain section heading with an optional link on the right. */
export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex min-h-7 items-center justify-between gap-3">
      <h2 className="text-[0.9375rem] font-semibold">{children}</h2>
      {action}
    </div>
  );
}
