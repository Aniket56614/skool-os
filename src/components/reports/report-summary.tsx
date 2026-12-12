import Link from "next/link";
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, Info, Lightbulb, Minus, OctagonAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Panel } from "@/components/shared/panel";
import { cn } from "@/lib/utils";
import { toneClass } from "@/lib/tones";
import type { ReportInsight, ReportKpi, Signal } from "@/lib/reports/types";
import { SIGNAL_TONE } from "./report-meta";

const SIGNAL_LABEL: Record<Signal, string> = { good: "Good", warn: "Needs attention", bad: "Problem", info: "Note", neutral: "Note" };

/** Headline figures: a hairline-divided strip, status shown by a dot + word, never colour alone. */
export function ReportKpis({ kpis }: { kpis: ReportKpi[] }) {
  if (!kpis.length) return null;
  return (
    <section
      aria-label="Key figures"
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-card print:shadow-none",
        kpis.length >= 4 ? "lg:grid-cols-4" : kpis.length === 3 ? "lg:grid-cols-3" : ""
      )}
    >
      {kpis.map((k, i) => {
        const TrendIcon = k.delta?.direction === "up" ? ArrowUpRight : k.delta?.direction === "down" ? ArrowDownRight : Minus;
        return (
          <div key={k.label} className="animate-fade-in-up flex min-w-0 flex-col gap-2 bg-card p-4 sm:p-5" style={{ "--stagger-delay": `${i * 40}ms` } as React.CSSProperties}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[0.8125rem] font-medium text-muted-foreground">{k.label}</p>
              {k.signal && k.signal !== "neutral" ? (
                <span className={cn("inline-flex shrink-0 items-center gap-1 text-[0.6875rem] font-medium text-muted-foreground", toneClass(SIGNAL_TONE[k.signal]))}>
                  <span aria-hidden className="size-1.5 rounded-full bg-tone" />
                  <span className="max-sm:sr-only">{SIGNAL_LABEL[k.signal]}</span>
                </span>
              ) : null}
            </div>
            <p className="text-metric truncate text-[1.625rem] text-foreground sm:text-[1.75rem]" title={k.value}>
              {k.value}
            </p>
            <div className="flex min-h-5 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              {k.delta ? (
                <>
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 rounded-full py-0.5 pr-2 pl-1.5 font-medium tabular-nums",
                      k.delta.good === true && "bg-emerald/12 text-emerald",
                      k.delta.good === false && "bg-rose/12 text-rose",
                      k.delta.good === null && "bg-muted text-muted-foreground"
                    )}
                  >
                    <TrendIcon className="size-3.5" strokeWidth={2} aria-hidden />
                    {k.delta.label}
                  </span>
                  <span className="text-subtle-foreground">{k.delta.comparison}</span>
                </>
              ) : k.hint ? (
                <span className="line-clamp-2 text-subtle-foreground">{k.hint}</span>
              ) : null}
            </div>
            {k.delta && k.hint ? <p className="-mt-1 truncate text-xs text-subtle-foreground">{k.hint}</p> : null}
          </div>
        );
      })}
    </section>
  );
}

const SIGNAL_ICON: Record<Signal, LucideIcon> = {
  good: CheckCircle2,
  warn: AlertTriangle,
  bad: OctagonAlert,
  info: Info,
  neutral: Info,
};

/** Problems first, then attention, then notes, then good news. */
const ORDER: Record<Signal, number> = { bad: 0, warn: 1, info: 2, neutral: 3, good: 4 };

export function ReportInsights({ insights }: { insights: ReportInsight[] }) {
  if (!insights.length) return null;
  const sorted = [...insights].sort((a, b) => ORDER[a.signal] - ORDER[b.signal]);
  const problems = sorted.filter((i) => i.signal === "bad" || i.signal === "warn").length;

  return (
    <Panel
      title="Key findings"
      description={problems ? `${problems} ${problems === 1 ? "thing needs" : "things need"} attention` : "Nothing needs urgent attention"}
      icon={Lightbulb}
      className="print:break-inside-avoid"
    >
      <ul className="grid gap-x-6 gap-y-1 md:grid-cols-2">
        {sorted.map((ins, i) => {
          const Icon = SIGNAL_ICON[ins.signal];
          return (
            <li key={i} className={cn("flex gap-3 border-b border-border/60 py-3 last:border-0 md:[&:nth-last-child(2):nth-child(odd)]:border-0", toneClass(SIGNAL_TONE[ins.signal]))}>
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-tone/12 text-tone ring-1 ring-tone/15 ring-inset">
                <Icon className="size-3.5" strokeWidth={2} aria-hidden />
                <span className="sr-only">{SIGNAL_LABEL[ins.signal]}:</span>
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium text-pretty text-foreground">{ins.title}</p>
                {ins.detail ? <p className="text-[0.8125rem] text-pretty text-muted-foreground">{ins.detail}</p> : null}
                {ins.action ? (
                  <Link href={ins.action.href} className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-primary hover:underline print:hidden">
                    {ins.action.label} <ArrowRight className="size-3" aria-hidden />
                  </Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
