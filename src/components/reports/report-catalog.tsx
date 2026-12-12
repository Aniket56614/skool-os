"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Search, X } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { cn } from "@/lib/utils";
import { ICON_TILE } from "@/lib/tones";
import type { ReportCategory } from "@/lib/reports/types";
import { CATEGORY_BLURBS, CATEGORY_ORDER, ReportIcon } from "./report-meta";

export type CatalogEntry = {
  key: string;
  title: string;
  description: string;
  answers: string[];
  category: ReportCategory;
  filters: string[];
};

function ReportCard({ report }: { report: CatalogEntry }) {
  return (
    <article className="surface surface-interactive group relative flex min-w-0 flex-col p-4 transition-colors sm:p-5">
      <div className="flex items-start gap-3">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors group-hover:text-primary", ICON_TILE)}>
          <ReportIcon reportKey={report.key} className="size-4.5" strokeWidth={1.75} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-heading">
            <Link href={`/reports/${report.key}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
              {report.title}
            </Link>
          </h3>
          <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">{report.description}</p>
        </div>
      </div>

      {report.answers.length ? (
        <ul className="mt-3.5 space-y-1.5 border-t border-border/70 pt-3.5">
          {report.answers.map((q) => (
            <li key={q} className="flex gap-2 text-[0.8125rem] text-foreground/90">
              <span aria-hidden className="mt-[0.45rem] size-1 shrink-0 rounded-full bg-primary/70" />
              {q}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex items-end justify-between gap-2 pt-4">
        <div className="flex min-w-0 flex-wrap gap-1">
          {report.filters.map((f) => (
            <span key={f} className="rounded-md bg-muted/70 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
              {f}
            </span>
          ))}
        </div>
        <ArrowUpRight className="size-4 shrink-0 text-subtle-foreground transition-[color,translate] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" aria-hidden />
      </div>
    </article>
  );
}

export function ReportCatalog({ reports }: { reports: CatalogEntry[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ReportCategory | "All">("All");
  const categories = CATEGORY_ORDER.filter((c) => reports.some((r) => r.category === c));
  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      reports.filter(
        (r) =>
          (category === "All" || r.category === category) &&
          (!q || [r.title, r.description, r.category, ...r.answers].some((t) => t.toLowerCase().includes(q)))
      ),
    [reports, category, q]
  );

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <label className="relative block max-w-xl">
          <span className="sr-only">Search reports</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search reports or a question — “overdue”, “attendance”, “who owes”"
            className="h-11 w-full rounded-xl border border-input bg-card pr-9 pl-10 text-sm shadow-card outline-none placeholder:text-subtle-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute top-1/2 right-2.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent">
              <X className="size-3.5" />
            </button>
          ) : null}
        </label>

        {categories.length > 1 ? (
          <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
            {(["All", ...categories] as const).map((c) => {
              const count = c === "All" ? reports.length : reports.filter((r) => r.category === c).length;
              const active = category === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(c)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors pointer-coarse:h-10",
                    active ? "border-primary/40 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground"
                  )}
                >
                  {c}
                  <span className="text-xs text-subtle-foreground tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {matches.length === 0 ? (
        <EmptyState icon={Search} title="No reports match" description={`Nothing matches “${query}”. Try a broader word like “fees” or “attendance”.`} />
      ) : (
        <div className="space-y-8">
          {CATEGORY_ORDER.map((c) => {
            const inCategory = matches.filter((r) => r.category === c);
            if (!inCategory.length) return null;
            return (
              <section key={c} aria-labelledby={`cat-${c}`}>
                <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <h2 id={`cat-${c}`} className="text-heading">
                    {c}
                  </h2>
                  <p className="text-xs text-subtle-foreground">{CATEGORY_BLURBS[c]}</p>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {inCategory.map((r) => (
                    <ReportCard key={r.key} report={r} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
