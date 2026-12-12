"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, FileBarChart, Search, TriangleAlert, X } from "lucide-react";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { humanizeStatus, StatusBadge } from "@/components/shared/status-badge";
import { cn } from "@/lib/utils";
import { toneClass } from "@/lib/tones";
import type { Cell, ReportColumn } from "@/lib/reports/types";
import { badgeTone, scaleSignal, SIGNAL_FILL, SIGNAL_TONE } from "./report-meta";

const PAGE = 50;

function formatCell(value: Cell | undefined, format: ReportColumn["format"]): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") {
    if (format === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    }
    return value;
  }
  if (format === "money") return `₹${value.toLocaleString("en-IN")}`;
  if (format === "percent") return `${value}%`;
  return value.toLocaleString("en-IN");
}

function compare(a: Cell | undefined, b: Cell | undefined): number {
  const an = a === null || a === undefined || a === "";
  const bn = b === null || b === undefined || b === "";
  if (an || bn) return an && bn ? 0 : an ? 1 : -1; // blanks always last
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en-IN", { numeric: true });
}

function CellContent({ column, row }: { column: ReportColumn; row: Record<string, Cell> }) {
  const value = row[column.key];
  const text = formatCell(value, column.format);

  if (column.format === "badge" && typeof value === "string" && value && value !== "—") {
    // Enum values (PENDING) are humanised; report words (At risk) are shown as written.
    return <StatusBadge status={value} label={value === value.toUpperCase() ? humanizeStatus(value) : value} tone={badgeTone(value)} />;
  }

  const href = column.linkKey ? row[column.linkKey] : null;
  if (typeof href === "string" && href) {
    return (
      <Link href={href} className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">
        {text}
      </Link>
    );
  }

  if (column.scale && typeof value === "number") {
    const signal = scaleSignal(value, column.scale);
    if (column.meter) {
      const pct = Math.max(0, Math.min(100, value));
      return (
        <span className="inline-flex items-center justify-end gap-2.5">
          <span aria-hidden className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-muted sm:block print:block">
            <span className={cn("block h-full rounded-full", SIGNAL_FILL[signal])} style={{ width: `${pct}%` }} />
          </span>
          <span className="w-12 text-right font-medium tabular-nums">{text}</span>
        </span>
      );
    }
    return (
      <span className={cn("inline-flex items-center gap-1.5 tabular-nums", toneClass(SIGNAL_TONE[signal]))}>
        {signal !== "good" ? <span aria-hidden className="size-1.5 rounded-full bg-tone" /> : null}
        <span className={signal === "bad" ? "font-medium text-foreground" : undefined}>{text}</span>
      </span>
    );
  }
  return <>{text}</>;
}

export function ReportTable({
  columns,
  rows,
  totals,
  flagLabel,
  totalRows,
  note,
}: {
  columns: ReportColumn[];
  rows: Record<string, Cell>[];
  totals?: Record<string, Cell>;
  flagLabel?: string;
  /** Rows the report produced before the on-screen cap. */
  totalRows: number;
  note?: string;
}) {
  const [query, setQuery] = useState("");
  const [flagOnly, setFlagOnly] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const hasSecondary = columns.some((c) => c.secondary);
  const [allColumns, setAllColumns] = useState(false);

  const visible = allColumns ? columns : columns.filter((c) => !c.secondary);
  const flagged = useMemo(() => rows.filter((r) => r._flag).length, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = flagOnly ? rows.filter((r) => r._flag) : rows;
    if (q) {
      out = out.filter((r) => columns.some((c) => formatCell(r[c.key], c.format).toLowerCase().includes(q)));
    }
    if (sort) {
      out = [...out].sort((a, b) => {
        const d = compare(a[sort.key], b[sort.key]);
        return sort.dir === "asc" ? d : -d;
      });
    }
    return out;
  }, [rows, columns, query, flagOnly, sort]);

  const shown = filtered.slice(0, limit);

  // A printout should carry every row, not just the first page.
  useEffect(() => {
    const expand = () => setLimit(Number.MAX_SAFE_INTEGER);
    window.addEventListener("beforeprint", expand);
    return () => window.removeEventListener("beforeprint", expand);
  }, []);

  function toggleSort(key: string) {
    setSort((s) => (s?.key !== key ? { key, dir: "desc" } : s.dir === "desc" ? { key, dir: "asc" } : null));
  }

  return (
    <section className="surface min-w-0 print:border-none print:shadow-none" aria-label="Detailed results">
      <div className="flex flex-col gap-3 border-b px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 print:hidden">
        <div className="min-w-0">
          <h2 className="text-heading">Detailed results</h2>
          <p className="text-xs text-subtle-foreground">
            {filtered.length === rows.length ? `${rows.length.toLocaleString("en-IN")} rows` : `${filtered.length.toLocaleString("en-IN")} of ${rows.length.toLocaleString("en-IN")} rows`}
            {sort ? ` · sorted by ${columns.find((c) => c.key === sort.key)?.label.toLowerCase()}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block min-w-0 flex-1 sm:w-56 sm:flex-none">
            <span className="sr-only">Search these results</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE);
              }}
              placeholder="Search results"
              className="h-8 w-full rounded-lg border border-input bg-card pr-7 pl-8 text-[0.8125rem] outline-none placeholder:text-subtle-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 pointer-coarse:h-10 [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent">
                <X className="size-3" />
              </button>
            ) : null}
          </label>
          {flagLabel && flagged > 0 ? (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={flagOnly}
              onClick={() => {
                setFlagOnly((v) => !v);
                setLimit(PAGE);
              }}
              className={cn(flagOnly && "border-amber/40 bg-amber/10 text-foreground hover:bg-amber/15")}
            >
              <TriangleAlert className="text-amber" /> {flagLabel}
              <span className="rounded-full bg-muted px-1.5 text-[0.6875rem] font-semibold tabular-nums">{flagged}</span>
            </Button>
          ) : null}
          {hasSecondary ? (
            <Button variant="ghost" size="sm" aria-pressed={allColumns} onClick={() => setAllColumns((v) => !v)}>
              <Columns3 /> {allColumns ? "Key columns" : "All columns"}
            </Button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={FileBarChart}
          bordered={false}
          compact
          title="No rows match"
          description={query ? `Nothing in these results matches “${query}”.` : "Turn off the toggle to see every row."}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {visible.map((c) => {
                const active = sort?.key === c.key;
                const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <TableHead
                    key={c.key}
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(c.align === "right" && "text-right")}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={cn(
                        "group/sort inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 print:pointer-events-none",
                        c.align === "right" && "flex-row-reverse",
                        active && "text-foreground"
                      )}
                    >
                      {c.label}
                      <Icon aria-hidden className={cn("size-3 shrink-0 print:hidden", !active && "opacity-0 group-hover/sort:opacity-60")} />
                    </button>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row, i) => (
              <TableRow key={i} className={cn(row._flag ? "bg-amber/[0.035]" : undefined)}>
                {visible.map((c) => (
                  <TableCell key={c.key} className={cn(c.align === "right" && "text-right tabular-nums", c.key === "reason" || c.key === "detail" || c.key === "notes" ? "max-w-72 truncate" : undefined)}>
                    <CellContent column={c} row={row} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          {totals && !query && !flagOnly ? (
            <TableFooter>
              <TableRow className="hover:bg-transparent">
                {visible.map((c, idx) => (
                  <TableCell key={c.key} className={cn("font-semibold", c.align === "right" && "text-right tabular-nums")}>
                    {idx === 0 && totals[c.key] === undefined ? "Total" : totals[c.key] === undefined ? "" : formatCell(totals[c.key], c.format)}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
      )}

      {filtered.length > shown.length ? (
        <div className="flex flex-col items-center gap-2 border-t px-4 py-3 sm:flex-row sm:justify-between print:hidden">
          <p className="text-xs text-subtle-foreground">
            Showing {shown.length.toLocaleString("en-IN")} of {filtered.length.toLocaleString("en-IN")}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
              Show {Math.min(PAGE, filtered.length - shown.length)} more
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setLimit(filtered.length)}>
              Show all
            </Button>
          </div>
        </div>
      ) : null}

      {totalRows > rows.length || note ? (
        <div className="space-y-1 border-t px-4 py-3 text-xs text-subtle-foreground sm:px-5">
          {totalRows > rows.length ? (
            <p className="print:hidden">
              Showing the first {rows.length.toLocaleString("en-IN")} of {totalRows.toLocaleString("en-IN")} rows on screen. Export to Excel for every row.
            </p>
          ) : null}
          {note ? <p>{note}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
