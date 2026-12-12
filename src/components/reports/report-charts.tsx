import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { Panel } from "@/components/shared/panel";
import { cn } from "@/lib/utils";
import type { CellScale, ReportChart } from "@/lib/reports/types";
import { formatValue, scaleSignal, SIGNAL_FILL } from "./report-meta";
import { ColumnPlot, TrendPlot } from "./report-plots";

function hasData(chart: ReportChart): boolean {
  switch (chart.kind) {
    case "trend":
      return chart.points.filter((p) => p.value !== null).length >= 2;
    case "columns":
      return chart.points.some((p) => (p.value ?? 0) > 0);
    case "ranked":
    case "segments":
      return chart.items.some((i) => i.value > 0);
  }
}

function ScaleKey({ scale, format }: { scale: CellScale; format: ReportChart["format"] }) {
  const hib = scale.higherIsBetter ?? true;
  const f = (v: number) => formatValue(v, format);
  const items = hib
    ? [
        { fill: SIGNAL_FILL.good, label: `${f(scale.good)}+` },
        { fill: SIGNAL_FILL.warn, label: `${f(scale.warn)}–${f(scale.good)}` },
        { fill: SIGNAL_FILL.bad, label: `below ${f(scale.warn)}` },
      ]
    : [
        { fill: SIGNAL_FILL.good, label: `${f(scale.good)} or less` },
        { fill: SIGNAL_FILL.warn, label: `up to ${f(scale.warn)}` },
        { fill: SIGNAL_FILL.bad, label: `over ${f(scale.warn)}` },
      ];
  return (
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-subtle-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("size-2 rounded-xs", i.fill)} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Horizontal bars with the value at the tip — readable without hovering. */
function RankedBars({ chart }: { chart: Extract<ReportChart, { kind: "ranked" }> }) {
  const max = chart.max ?? Math.max(...chart.items.map((i) => i.value), 1);
  return (
    <>
      <ul className="space-y-2.5">
        {chart.items.map((item) => {
          const fill = chart.scale ? SIGNAL_FILL[scaleSignal(item.value, chart.scale)] : "bg-primary";
          const label = (
            <span className="min-w-0 truncate">
              <span className="font-medium text-foreground">{item.label}</span>
              {item.sublabel ? <span className="ml-1.5 text-subtle-foreground">{item.sublabel}</span> : null}
            </span>
          );
          return (
            <li key={item.label} className="group space-y-1" title={`${item.label}: ${formatValue(item.value, chart.format)}`}>
              <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
                {item.href ? (
                  <Link href={item.href} className="min-w-0 truncate hover:underline">
                    {label}
                  </Link>
                ) : (
                  label
                )}
                <span className="shrink-0 font-medium text-muted-foreground tabular-nums">{formatValue(item.value, chart.format)}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("animate-grow-x h-full rounded-full transition-[filter] group-hover:brightness-110", fill)}
                  style={{ width: `${Math.max((item.value / max) * 100, item.value > 0 ? 2 : 0)}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {chart.scale ? <ScaleKey scale={chart.scale} format={chart.format} /> : null}
    </>
  );
}

/** Part-to-whole: one stacked bar (2px gaps) and a legend that carries every value. */
function SegmentBar({ chart }: { chart: Extract<ReportChart, { kind: "segments" }> }) {
  const total = chart.items.reduce((s, i) => s + i.value, 0);
  const shown = chart.items.filter((i) => i.value > 0);
  return (
    <div className="space-y-4">
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={shown.map((i) => `${i.label}: ${i.value}`).join(", ")}>
        {shown.map((i) => (
          <div key={i.label} className={cn("h-full first:rounded-l-full last:rounded-r-full", SIGNAL_FILL[i.signal])} style={{ width: `${(i.value / total) * 100}%` }} title={`${i.label}: ${formatValue(i.value, chart.format)}`} />
        ))}
      </div>
      <ul className="divide-y divide-border/60">
        {chart.items.map((i) => (
          <li key={i.label} className="flex items-center justify-between gap-3 py-2 text-[0.8125rem]">
            <span className="inline-flex min-w-0 items-center gap-2">
              <span aria-hidden className={cn("size-2.5 shrink-0 rounded-xs", SIGNAL_FILL[i.signal])} />
              <span className="truncate text-foreground">{i.label}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="font-medium text-foreground">{formatValue(i.value, chart.format)}</span>
              <span className="ml-2 inline-block w-11 text-right text-subtle-foreground">{total ? `${Math.round((i.value / total) * 100)}%` : "—"}</span>
            </span>
          </li>
        ))}
      </ul>
      {chart.unit ? (
        <p className="text-xs text-subtle-foreground">
          {formatValue(total, chart.format)} {chart.format === "money" ? "in total" : `${chart.unit}${total === 1 ? "" : "s"} in total`}
        </p>
      ) : null}
    </div>
  );
}

export function ReportCharts({ charts }: { charts: ReportChart[] }) {
  if (!charts.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
      {charts.map((chart) => (
        <Panel
          key={chart.id}
          title={chart.title}
          description={chart.description}
          className={cn("print:break-inside-avoid", chart.wide && "lg:col-span-2 print:col-span-2")}
        >
          {!hasData(chart) ? (
            <div className="flex h-40 flex-col items-center justify-center gap-1.5 text-center">
              <BarChart3 className="size-5 text-subtle-foreground" strokeWidth={1.75} aria-hidden />
              <p className="text-sm font-medium">Not enough data to chart</p>
              <p className="text-xs text-muted-foreground">Try a wider date range or fewer filters.</p>
            </div>
          ) : chart.kind === "trend" ? (
            <TrendPlot points={chart.points} format={chart.format} target={chart.target} />
          ) : chart.kind === "columns" ? (
            <ColumnPlot points={chart.points} format={chart.format} />
          ) : chart.kind === "ranked" ? (
            <RankedBars chart={chart} />
          ) : (
            <SegmentBar chart={chart} />
          )}
        </Panel>
      ))}
    </div>
  );
}
