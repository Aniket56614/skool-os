import Link from "next/link";
import {
  ArrowUpRight,
  CalendarDays,
  FileText,
  AlertTriangle,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Wallet,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { AdminDashboardData, ExamItem, Insight } from "@/lib/dashboard/admin";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { Sparkline } from "@/components/charts/sparkline";
import { cn } from "@/lib/utils";
import { semanticToneClass } from "@/lib/tones";

export function WidgetLink({ href, children = "View all" }: { href: string; children?: React.ReactNode }) {
  return (
    <Button asChild variant="ghost" size="xs" className="text-muted-foreground">
      <Link href={href}>
        {children} <ArrowUpRight />
      </Link>
    </Button>
  );
}

function dateParts(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return {
    day: d.toLocaleDateString("en-IN", { day: "2-digit", timeZone: "UTC" }),
    month: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }).toUpperCase(),
    weekday: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
  };
}

function relativeDay(iso: string) {
  const today = new Date();
  const t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const diff = Math.round((new Date(`${iso}T00:00:00Z`).getTime() - t) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return `In ${diff} days`;
}

// ---------------------------------------------------------------------------
export function UpcomingExams({ exams, canCreate }: { exams: ExamItem[]; canCreate: boolean }) {
  if (exams.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        tone="blue"
        compact
        bordered={false}
        title="No exams scheduled"
        description="Scheduled exam papers with dates will be listed here."
        action={
          canCreate ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/exams/new">Create exam</Link>
            </Button>
          ) : undefined
        }
      />
    );
  }
  const groups = groupExams(exams).slice(0, 5);
  return (
    <ul className="-mx-2 space-y-0.5">
      {groups.map((g) => {
        const d = dateParts(g.date);
        return (
          <li key={g.key}>
            <Link href={g.href} className="flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-accent/40">
              <span className="flex w-10 shrink-0 flex-col items-center rounded-md bg-muted py-1 leading-none">
                <span className="text-[0.625rem] font-medium text-subtle-foreground">{d.month}</span>
                <span className="mt-0.5 text-sm font-semibold tabular-nums">{d.day}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.8125rem] font-medium">
                  {g.subject} <span className="font-normal text-subtle-foreground">· {g.examName}</span>
                </p>
                <p className="truncate text-[0.6875rem] text-subtle-foreground">{g.classes}</p>
              </div>
              <div className="shrink-0 text-right text-[0.6875rem] leading-snug">
                <p className="font-medium text-foreground">{relativeDay(g.date)}</p>
                {g.time ? <p className="text-subtle-foreground tabular-nums">{g.time}</p> : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** One row per paper: the same subject, exam, date and time across classes collapses together. */
function groupExams(exams: ExamItem[]) {
  const map = new Map<string, ExamItem[]>();
  for (const x of exams) {
    const key = [x.examName, x.subject, x.date, x.time].join("|");
    map.set(key, [...(map.get(key) ?? []), x]);
  }
  return [...map.entries()].map(([key, items]) => {
    const names = items.map((x) => x.className).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const classes = names.every((n) => n.startsWith("Class "))
      ? `${names.length > 1 ? "Classes" : "Class"} ${names.map((n) => n.slice(6)).join(", ")}`
      : names.join(", ");
    return { key, ...items[0], classes };
  });
}

// ---------------------------------------------------------------------------
function inr(n: number) {
  return `₹${n.toLocaleString("en-IN")}`;
}

export function FeeOverview({ fees }: { fees: NonNullable<AdminDashboardData["fees"]> }) {
  const total = fees.collectedThisMonth + fees.pending + fees.overdue;
  const seg = (n: number) => (total > 0 ? (n / total) * 100 : 0);
  const rows = [
    { label: "Collected this month", value: fees.collectedThisMonth, tone: "tone-emerald" },
    { label: "Pending", value: fees.pending, tone: "tone-amber" },
    { label: "Overdue", value: fees.overdue, tone: "tone-rose" },
  ];
  return (
    <div className="space-y-4">
      <div className="tone-emerald flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">Collected this month</p>
          <p className="text-metric mt-1 text-[1.75rem]">{inr(fees.collectedThisMonth)}</p>
        </div>
        <Sparkline data={fees.collectionSpark} width={84} height={32} />
      </div>
      {total > 0 ? (
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Share of collected, pending and overdue fees">
          {rows.map((r) =>
            r.value > 0 ? <div key={r.label} className={cn("animate-grow-x h-full bg-tone first:rounded-l-full last:rounded-r-full", r.tone)} style={{ width: `${seg(r.value)}%` }} /> : null
          )}
        </div>
      ) : null}
      <dl className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className={cn("flex items-center justify-between gap-2 text-[0.8125rem]", r.tone)}>
            <dt className="flex items-center gap-2 text-muted-foreground">
              <span className="size-2 rounded-full bg-tone" /> {r.label}
            </dt>
            <dd className="font-medium tabular-nums">{inr(r.value)}</dd>
          </div>
        ))}
      </dl>
      {fees.overdueCount > 0 ? (
        <p className="rounded-md border border-rose/20 bg-rose/6 px-3 py-2 text-xs text-rose">
          {fees.overdueCount} overdue instalment{fees.overdueCount === 1 ? "" : "s"} need follow-up.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
export const INSIGHT_ICON: Record<Insight["icon"], LucideIcon> = {
  "trend-up": TrendingUp,
  "trend-down": TrendingDown,
  alert: AlertTriangle,
  wallet: Wallet,
  users: Users,
  calendar: CalendarDays,
};

export function InsightsWidget({ insights, canUseAi }: { insights: Insight[]; canUseAi: boolean }) {
  return (
    <div className="flex h-full flex-col">
      {insights.length === 0 ? (
        <p className="py-6 text-center text-[0.8125rem] text-muted-foreground">
          Nothing unusual yet — insights appear as attendance, fee and admission data builds up.
        </p>
      ) : (
        <ul className="flex-1 space-y-2">
          {insights.map((ins, i) => {
            const Icon = INSIGHT_ICON[ins.icon];
            const body = (
              <>
                <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-tone/10 text-tone", semanticToneClass(ins.tone))}>
                  <Icon className="size-3.5" strokeWidth={2} />
                </span>
                <p className="text-[0.8125rem] leading-relaxed text-foreground/90">{ins.text}</p>
              </>
            );
            return (
              <li key={ins.id} className="animate-fade-in-up" style={{ "--stagger-delay": `${150 + i * 80}ms` } as React.CSSProperties}>
                {ins.href ? (
                  <Link href={ins.href} className="flex gap-2.5 rounded-md p-2 transition-colors hover:bg-accent/40">
                    {body}
                  </Link>
                ) : (
                  <div className="flex gap-2.5 p-2">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canUseAi ? (
        <Link
          href="/assistant"
          className="group mt-3 flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:bg-accent/40 hover:text-foreground"
        >
          <Sparkles className="size-3.5" /> Ask the assistant a follow-up
          <ArrowUpRight className="ml-auto size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
      ) : null}
    </div>
  );
}
