import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { academicYearRange, loadFilterOptions, MAX_ROWS_ON_SCREEN, optionsFor, runReport } from "@/lib/reports/run";
import { findReport } from "@/lib/reports/registry";
import { addDaysUtc, isoDay, todayUtc } from "@/lib/reports/helpers";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/fees/print-button";
import { ReportFilters, type DatePreset, type FilterChoice } from "@/components/reports/report-filters";
import { ReportTable } from "@/components/reports/report-table";
import { ReportCharts } from "@/components/reports/report-charts";
import { ReportInsights, ReportKpis } from "@/components/reports/report-summary";
import { CopyLinkButton } from "@/components/reports/report-actions";
import { reportIcon } from "@/components/reports/report-meta";
import { ChevronLeft, Download } from "lucide-react";

export const dynamic = "force-dynamic";

function datePresets(year: { from: string; to: string } | null): DatePreset[] {
  const today = todayUtc();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const lastMonthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const t = isoDay(today);
  const presets: DatePreset[] = [
    { label: "Last 7 days", from: isoDay(addDaysUtc(today, -6)), to: t },
    { label: "This month", from: isoDay(monthStart), to: t },
    { label: "Last month", from: isoDay(lastMonthStart), to: isoDay(addDaysUtc(monthStart, -1)) },
    { label: "Last 90 days", from: isoDay(addDaysUtc(today, -89)), to: t },
  ];
  if (year && year.from <= t) presets.push({ label: "This academic year", from: year.from, to: year.to < t ? year.to : t });
  return presets;
}

export default async function ReportPage({ params, searchParams }: PageProps<"/reports/[key]">) {
  const session = await requirePermission("reports.view");
  const { key } = await params;
  if (!findReport(key)) notFound();

  const sp = await searchParams;
  const raw: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") raw[k] = v;
  }

  const run = await runReport(key, session, raw);
  if (!run.ok) {
    if (run.status === 404) notFound();
    redirect("/reports");
  }

  const { report, result } = run;
  const hasRange = report.filters.some((f) => f.name === "from");
  const [options, school, year] = await Promise.all([
    loadFilterOptions(session.schoolId!, report.filters),
    prisma.school.findUnique({ where: { id: session.schoolId! }, select: { name: true } }),
    hasRange ? academicYearRange(session.schoolId!) : Promise.resolve(null),
  ]);
  const choices: Record<string, FilterChoice[]> = Object.fromEntries(report.filters.map((f) => [f.name, optionsFor(f, options)]));

  const exportQuery = new URLSearchParams(run.params).toString();
  const generated = new Date().toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const Icon = reportIcon(report.key);
  const empty = result.rows.length === 0 && !result.kpis?.length;

  return (
    <div className="space-y-4 md:space-y-5">
      <PageHeader
        className="mb-0 md:mb-0"
        eyebrow={
          <Link href="/reports" className="inline-flex items-center gap-0.5 hover:text-foreground print:hidden">
            <ChevronLeft className="size-3" aria-hidden /> Reports · {report.category}
          </Link>
        }
        title={report.title}
        description={report.description}
        icon={Icon}
        actions={
          <>
            <CopyLinkButton />
            <Button asChild variant="outline" size="sm">
              <a href={`/api/reports/${report.key}/export?${exportQuery}`}>
                <Download /> Excel
              </a>
            </Button>
            <PrintButton />
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle-foreground">
          <span className="hidden font-medium text-foreground print:inline">{school?.name} ·</span>
          {(result.scope ?? []).map((s, i) => (
            <span key={s} className="inline-flex items-center gap-2">
              {i > 0 ? <span aria-hidden>·</span> : null}
              <span className={i === 0 ? "font-medium text-muted-foreground" : undefined}>{s}</span>
            </span>
          ))}
          <span className="inline-flex items-center gap-2">
            {result.scope?.length ? <span aria-hidden>·</span> : null}
            Generated {generated}
          </span>
        </div>
      </PageHeader>

      <ReportFilters filters={report.filters} values={run.params} options={choices} presets={datePresets(year)} />

      {empty ? (
        <EmptyState icon={Icon} title="Nothing to report yet" description={result.note ?? "Nothing matches these filters. Try widening the date range."} />
      ) : (
        <>
          <ReportKpis kpis={result.kpis ?? []} />
          <ReportInsights insights={result.insights ?? []} />
          <ReportCharts charts={result.charts ?? []} />
          {result.columns.length ? (
            <ReportTable
              key={exportQuery}
              columns={result.columns}
              rows={result.rows.slice(0, MAX_ROWS_ON_SCREEN)}
              totals={result.totals}
              totalRows={result.rows.length}
              flagLabel={result.flagLabel}
              note={result.note}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
