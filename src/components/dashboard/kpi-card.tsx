import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { semanticToneClass, type Tone } from "@/lib/tones";
import { Sparkline } from "@/components/charts/sparkline";

export type KpiTrend = {
  direction: "up" | "down" | "flat";
  label: string; // e.g. "+8.2%"
  comparison: string; // e.g. "vs last month"
  /** up = good news in green, down = bad news in green (e.g. fewer absences) */
  goodDirection?: "up" | "down";
};

function formatValue(value: number, format: "number" | "compact") {
  return format === "compact"
    ? new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(value)
    : value.toLocaleString("en-IN");
}

/**
 * Metric card: label, a large figure, the change vs. a comparison period,
 * an optional sparkline and one line of context. Icons stay neutral; only a
 * status tone (emerald/amber/rose) colours the sparkline — everything else
 * uses the accent. Pass `embedded` when rendering inside <KpiStrip>.
 */
export function KpiCard({
  label,
  value,
  prefix,
  suffix,
  icon: Icon,
  trend,
  tone = "default",
  index = 0,
  sparkline,
  context,
  href,
  format = "number",
  embedded = false,
  className,
}: {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  icon: LucideIcon;
  trend?: KpiTrend;
  tone?: Tone;
  index?: number;
  /** Recent history for the mini chart (nulls = no data that day). */
  sparkline?: (number | null)[];
  /** One short line of supporting context under the trend. */
  context?: string;
  href?: string;
  format?: "number" | "compact";
  /** Drop the card frame — the parent strip draws the borders. */
  embedded?: boolean;
  className?: string;
}) {
  const good = trend ? (trend.direction === "flat" ? null : (trend.goodDirection ?? "up") === trend.direction) : null;
  const TrendIcon = trend?.direction === "up" ? ArrowUpRight : trend?.direction === "down" ? ArrowDownRight : Minus;
  const display = `${prefix ?? ""}${formatValue(value, format)}${suffix ?? ""}`;

  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="truncate text-[0.8125rem] font-medium text-muted-foreground">{label}</p>
        <Icon
          aria-hidden
          className="size-4 shrink-0 max-sm:hidden text-subtle-foreground transition-[color,rotate,scale] duration-300 ease-snappy group-hover/kpi:-rotate-8 group-hover/kpi:scale-115 group-hover/kpi:text-primary"
          strokeWidth={1.75}
        />
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-metric text-[1.875rem] text-foreground sm:text-[1.75rem]">{display}</p>
          <div className="mt-2.5 flex min-h-5.5 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.8125rem] sm:text-xs">
            {trend ? (
              <>
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded-full py-0.5 pr-2 pl-1.5 font-medium tabular-nums",
                    good === true && "bg-emerald/12 text-emerald",
                    good === false && "bg-rose/12 text-rose",
                    good === null && "bg-muted text-muted-foreground"
                  )}
                >
                  <TrendIcon
                    className={cn(
                      "size-3.5 transition-transform duration-300 ease-snappy",
                      trend.direction === "up" && "group-hover/kpi:translate-x-0.5 group-hover/kpi:-translate-y-0.5",
                      trend.direction === "down" && "group-hover/kpi:translate-x-0.5 group-hover/kpi:translate-y-0.5"
                    )}
                    strokeWidth={2}
                  />
                  {trend.label}
                </span>
                {trend.comparison ? <span className="hidden text-subtle-foreground sm:inline">{trend.comparison}</span> : null}
              </>
            ) : context ? (
              <span className="line-clamp-2 text-subtle-foreground sm:truncate">{context}</span>
            ) : null}
          </div>
        </div>
        {sparkline ? <Sparkline data={sparkline} className="mb-1 shrink-0" width={84} height={32} /> : null}
      </div>

      {trend && context ? <p className="-mt-1 hidden truncate text-xs text-subtle-foreground sm:block">{context}</p> : null}
    </>
  );

  const cls = cn(
    "group/kpi animate-fade-in-up relative flex min-w-0 flex-col gap-2.5 p-4 sm:gap-3 sm:p-5",
    semanticToneClass(tone),
    embedded ? "surface-fx bg-card" : "surface surface-lift",
    href && "outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset",
    className
  );
  const style = { "--stagger-delay": `${index * 40}ms` } as React.CSSProperties;

  return href ? (
    <Link href={href} className={cls} style={style} aria-label={`${label}: ${display}`}>
      {body}
    </Link>
  ) : (
    <div className={cls} style={style}>
      {body}
    </div>
  );
}

/**
 * Joins KPI cards into one bordered strip with hairline dividers (the grid
 * gap shows the border colour through), so the dividers stay correct at
 * every column count.
 */
export function KpiStrip({ children, className, label = "Key metrics" }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <section
      aria-label={label}
      className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-card xl:grid-cols-4", className)}
    >
      {children}
    </section>
  );
}
