import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { growthTrends, lastMonths, moduleAdoption, revenueTrends, type Series } from "@/lib/platform-trends";
import { compactInr } from "@/components/platform/platform-ui";
import { FlatStats, Heading, PlatformHero } from "@/components/platform/page-hero";
import { TrendPanel } from "@/components/charts/trend-panel";
import { cn } from "@/lib/utils";

const total = (s: Series) => s.reduce((sum, m) => sum + m.value, 0);

/** A chart set straight on the page; a series with nothing in it says so instead of drawing a flat line. */
function Trend({
  title,
  description,
  series,
  summary,
  empty,
  ...chart
}: {
  title: string;
  description: string;
  series: Series;
  summary: string;
  empty: string;
  kind?: "bar" | "line";
  format?: "count" | "inr";
  noun: string;
}) {
  const hasData = series.some((m) => m.value > 0);
  return (
    <section className="min-w-0">
      <Heading description={description} action={hasData ? <span className="text-[0.8125rem] font-medium text-foreground tabular-nums">{summary}</span> : null}>
        {title}
      </Heading>
      {hasData ? (
        <TrendPanel data={series} {...chart} />
      ) : (
        <div className="flex h-[140px] items-center justify-center sm:h-[220px] rounded-2xl border border-dashed px-6 text-center text-sm text-muted-foreground">{empty}</div>
      )}
    </section>
  );
}

/**
 * Trends over the last twelve months. Today's numbers (open tickets, plans
 * ending, MRR right now) live on the dashboard; this page is for reviewing
 * direction, so nothing here repeats it.
 */
export default async function PlatformInsightsPage() {
  const session = await requirePermission("platform.manageSchools");
  const canBilling = roleCan(session, "platform.billing");
  const months = lastMonths(12);

  // One after another: each runs its own queries, and the pooler is small.
  const growth = await growthTrends(months);
  const revenue = canBilling ? await revenueTrends(months) : null;
  const adoption = await moduleAdoption();

  const { joined, left, trialsStarted, converted, reactivated } = growth.totals;
  const net = joined - left;
  const conversion = trialsStarted ? Math.round((converted / trialsStarted) * 100) : null;
  const earned = revenue ? total(revenue.earned) : 0;
  const headline =
    net > 0 ? `Up ${net} school${net === 1 ? "" : "s"} this year.` : net < 0 ? `Down ${-net} school${net === -1 ? "" : "s"} this year.` : joined ? "Holding steady this year." : "A quiet year so far.";

  // Most worth a conversation first: modules schools have but don't use.
  const unusedBy = (m: (typeof adoption.modules)[number]) => (m.using === null ? -1 : m.enabled - m.using);
  const modules = adoption.modules.filter((m) => m.using !== null).sort((a, b) => unusedBy(b) - unusedBy(a) || b.enabled - a.enabled);
  // Modules whose use leaves no records behind: listed once, not as rows of dashes.
  const untracked = adoption.modules.filter((m) => m.using === null);

  return (
    <div>
      <PlatformHero
        title={headline}
        description={`Growth, ${canBilling ? "revenue " : ""}and module adoption over the last twelve months, ${months[0].fullLabel} to ${months.at(-1)!.fullLabel}.`}
      />

      <FlatStats
        label="Last twelve months"
        stats={[
          { label: "Schools joined", value: joined.toLocaleString("en-IN"), note: "including trials" },
          { label: "Schools left", value: left.toLocaleString("en-IN"), note: reactivated ? `${reactivated} came back` : "deactivated", tone: left ? "rose" : undefined },
          {
            label: "Trial conversion",
            value: conversion === null ? "—" : `${conversion}%`,
            note: trialsStarted ? `${converted} of ${trialsStarted} trial${trialsStarted === 1 ? "" : "s"} paid` : "no trials started",
          },
          ...(revenue ? [{ label: "Revenue earned", value: compactInr(earned), note: "before GST" }] : []),
        ]}
      />

      <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-12 lg:grid-cols-2">
        {revenue ? (
          <>
            <Trend
              title="Revenue earned"
              description="Paid invoices spread over the months they cover."
              series={revenue.earned}
              summary={compactInr(earned)}
              empty="No paid invoices cover the last twelve months yet."
              kind="line"
              format="inr"
              noun="earned"
            />
            <Trend
              title="Payments collected"
              description="Invoices marked paid, by the month the money came in."
              series={revenue.collected}
              summary={compactInr(total(revenue.collected))}
              empty="No payments recorded in the last twelve months."
              format="inr"
              noun="collected"
            />
          </>
        ) : null}
        <Trend
          title="Schools joined"
          description="Counted when they start, trials included."
          series={growth.joined}
          summary={`${joined} total`}
          empty="No new schools in the last twelve months."
          noun="schools joined"
        />
        <Trend
          title="Schools deactivated"
          description="Switched off, whether or not they were later deleted."
          series={growth.left}
          summary={`${left} total`}
          empty="No school has left in the last twelve months."
          noun="schools deactivated"
        />
      </div>

      <section className="mt-12">
        <Heading
          count={`${adoption.schoolCount} active school${adoption.schoolCount === 1 ? "" : "s"}`}
          description="Which paid modules schools have switched on, and whether they use them. Unused add-ons come first: they're the next renewal conversation."
        >
          Module adoption
        </Heading>
        <div className="surface overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_5rem_5rem_minmax(0,1.6fr)] gap-4 border-b px-5 py-2.5 text-xs font-medium text-subtle-foreground sm:grid">
            <span>Module</span>
            <span className="text-right">Switched on</span>
            <span className="text-right">Using it</span>
            <span>Use among schools that have it</span>
          </div>
          <ul className="divide-y divide-border">
            {modules.map((m) => {
              const pct = m.using !== null && m.enabled ? Math.round((m.using / m.enabled) * 100) : null;
              const unused = m.using !== null ? m.enabled - m.using : 0;
              return (
                <li key={m.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1.4fr)_5rem_5rem_minmax(0,1.6fr)] sm:px-5">
                  <span className="font-medium">{m.label}</span>
                  <span className="text-right text-muted-foreground tabular-nums sm:text-foreground">
                    <span className="sm:hidden">On in </span>
                    {m.enabled}
                  </span>
                  <span className="hidden text-right tabular-nums sm:block">{m.using ?? "—"}</span>
                  <div className="col-span-2 flex items-center gap-3 sm:col-span-1">
                    {pct === null ? (
                      <span className="text-xs text-subtle-foreground">Not switched on anywhere</span>
                    ) : (
                      <>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                        </div>
                        <span className={cn("w-28 shrink-0 text-xs tabular-nums", unused ? "text-amber" : "text-muted-foreground")}>
                          {pct}%{unused ? ` · ${unused} unused` : ""}
                        </span>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {untracked.length ? (
            <p className="border-t px-4 py-3 text-[0.8125rem] text-muted-foreground sm:px-5">
              <span className="text-foreground">Use isn&apos;t tracked</span> for{" "}
              {untracked.map((m, i) => (
                <span key={m.key}>
                  {i ? ", " : ""}
                  {m.label} <span className="tabular-nums text-subtle-foreground">({m.enabled} on)</span>
                </span>
              ))}
              .
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
