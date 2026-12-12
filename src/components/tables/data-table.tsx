"use client";

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3, Download, X, FileDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SortMenu, type SortOption } from "@/components/shared/sort-menu";
import { cn } from "@/lib/utils";

export type DataColumn<T> = {
  id: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** Server sort key; makes the header a sort link (?sort=field:dir). */
  sortField?: string;
  /** Visible by default? (default true) */
  defaultVisible?: boolean;
  /** Can the user hide it? (default true; set false for the identity column) */
  hideable?: boolean;
  className?: string;
  headerClassName?: string;
};

/** Builds an export URL from the filter query, optionally limited to some row ids. */
export function exportHref(path: string, query: string, ids?: string[]) {
  const params = new URLSearchParams(query);
  if (ids) params.set("ids", ids.join(","));
  return `${path}?${params.toString()}`;
}

// Column visibility persists per table per browser.
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
function readKey(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeKey(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  rowHref,
  storageKey,
  exportHref,
  toolbar,
  mobileCard,
  empty,
  defaultSort,
  sortOptions,
  selectable = true,
  pending = false,
}: {
  rows: T[];
  columns: DataColumn<T>[];
  getRowId: (row: T) => string;
  rowHref?: (row: T) => string;
  storageKey: string;
  /**
   * Excel export URL in the import template's columns: no ids = every row matching the
   * filters; with ids = just those rows (this page or the selection). Omit to hide Export.
   */
  exportHref?: (ids?: string[]) => string;
  /** Search + filters rendered in the table header bar. */
  toolbar?: React.ReactNode;
  /** Compact card used instead of the table below the md breakpoint. */
  mobileCard?: (row: T) => React.ReactNode;
  empty?: React.ReactNode;
  defaultSort?: string;
  /** Sort picker in the toolbar — the only way to sort when mobile cards replace the headers. */
  sortOptions?: SortOption[];
  selectable?: boolean;
  pending?: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentSort = searchParams.get("sort") ?? defaultSort ?? "";
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const visKey = `school-os:table-columns:${storageKey}`;
  const rawVis = useSyncExternalStore(subscribe, () => readKey(visKey), () => null);
  const hiddenIds = useMemo<string[]>(() => {
    if (rawVis) {
      try {
        return JSON.parse(rawVis);
      } catch {
        /* fall through */
      }
    }
    return columns.filter((c) => c.defaultVisible === false).map((c) => c.id);
  }, [rawVis, columns]);
  const visibleColumns = columns.filter((c) => !hiddenIds.includes(c.id));

  // Selection only ever refers to rows on the current page.
  const rowIds = rows.map(getRowId);
  const selectedRows = rows.filter((r) => selected.has(getRowId(r)));
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selected.has(id));
  const someSelected = selectedRows.length > 0 && !allSelected;

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(rowIds));
  }
  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function sortHref(field: string) {
    const [f, dir] = currentSort.split(":");
    const next = f === field && dir === "asc" ? "desc" : "asc";
    const params = new URLSearchParams(searchParams.toString());
    params.set("sort", `${field}:${next}`);
    params.delete("page");
    return `${pathname}?${params.toString()}`;
  }

  const selectedIds = selectedRows.map(getRowId);

  // With a mobileCard, show cards whenever the table's columns don't fit —
  // not just below md (a tablet beside the sidebar is often too narrow too).
  // null = not measured yet, so the md breakpoint decides (server render).
  const rootRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const naturalWidth = useRef(0);
  const [compact, setCompact] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!mobileCard || !root) return;
    const check = () => {
      const table = tableRef.current;
      const available = root.clientWidth;
      if (table && table.offsetParent !== null) {
        // Visible: measure directly. A fitting table just fills the width.
        const overflows = table.offsetWidth > available + 1;
        naturalWidth.current = overflows ? table.offsetWidth : 0;
        setCompact(overflows);
      } else if (naturalWidth.current) {
        // Hidden behind the cards: compare against its last measured width.
        setCompact(naturalWidth.current > available + 1);
      }
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(root);
    return () => ro.disconnect();
  }, [mobileCard, rows, visibleColumns.length]);

  return (
    <div ref={rootRef} className="surface relative overflow-hidden">
      {/* Toolbar */}
      {/* Phones: one row (search · filters · sort · export). Tablets stack the
          filters above the buttons; desktops put everything on one line. */}
      <div className="flex items-center gap-2 border-b p-3 sm:flex-col sm:items-stretch lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">{toolbar}</div>
        <div className="flex shrink-0 items-center gap-2">
          {sortOptions ? <SortMenu options={sortOptions} defaultValue={defaultSort ?? ""} /> : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="sm" aria-label="Choose columns" className="max-md:hidden">
                  <Columns3 /> <span className="hidden sm:inline">Columns</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
                {columns.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={!hiddenIds.includes(c.id)}
                    disabled={c.hideable === false}
                    closeOnClick={false}
                    onCheckedChange={(on) =>
                      writeKey(visKey, JSON.stringify(on ? hiddenIds.filter((h) => h !== c.id) : [...hiddenIds, c.id]))
                    }
                  >
                    {c.header}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {exportHref ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm">
                    <Download /> <span className="max-sm:sr-only">Export</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Export to Excel</DropdownMenuLabel>
                  <DropdownMenuItem render={<a href={exportHref()} />}>
                    <FileDown /> All matching records
                  </DropdownMenuItem>
                  {rows.length > 0 ? (
                    <DropdownMenuItem render={<a href={exportHref(rowIds)} />}>
                      <FileDown /> This page ({rows.length})
                    </DropdownMenuItem>
                  ) : null}
                  {selectedRows.length > 0 ? (
                    <DropdownMenuItem render={<a href={exportHref(selectedIds)} />}>
                      <FileDown /> Selected ({selectedRows.length})
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>

      {/* Progress hairline while the server re-queries */}
      <div aria-hidden className={cn("h-0.5 overflow-hidden bg-transparent", pending && "bg-primary/10")}>
        {pending ? <div className="h-full w-1/3 animate-[shimmer_1s_linear_infinite] bg-primary" /> : null}
      </div>

      {rows.length === 0 ? (
        <div className="p-4">{empty}</div>
      ) : (
        <>
          {/* Desktop table */}
          <div
            className={cn(
              "relative w-full overflow-x-auto transition-opacity",
              mobileCard && (compact === null ? "hidden md:block" : compact && "hidden"),
              pending && "opacity-60"
            )}
          >
            <table ref={tableRef} className="w-full caption-bottom text-sm">
              <thead className="bg-surface">
                <tr className="border-b">
                  {selectable ? (
                    <th className="w-10 pl-5">
                      <Checkbox
                        checked={allSelected}
                        indeterminate={someSelected}
                        onCheckedChange={toggleAll}
                        aria-label="Select all rows on this page"
                      />
                    </th>
                  ) : null}
                  {visibleColumns.map((c) => {
                    const [f, dir] = currentSort.split(":");
                    const active = c.sortField && f === c.sortField;
                    const Icon = active ? (dir === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
                    return (
                      <th
                        key={c.id}
                        aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                        className={cn(
                          "h-10 px-4 text-left align-middle text-[0.6875rem] font-semibold tracking-wider whitespace-nowrap text-subtle-foreground uppercase first:pl-5 last:pr-5",
                          c.headerClassName
                        )}
                      >
                        {c.sortField ? (
                          <Link
                            href={sortHref(c.sortField)}
                            scroll={false}
                            className={cn(
                              "group/sort -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors hover:bg-accent hover:text-foreground",
                              active && "text-foreground"
                            )}
                          >
                            {c.header}
                            <Icon className={cn("size-3.5", active ? "opacity-100" : "opacity-35 group-hover/sort:opacity-70")} />
                          </Link>
                        ) : (
                          c.header
                        )}
                      </th>
                    );
                  })}
                  {rowHref ? <th className="w-10" aria-hidden /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const id = getRowId(row);
                  const isSelected = selected.has(id);
                  return (
                    <tr
                      key={id}
                      data-state={isSelected ? "selected" : undefined}
                      className="group/row row-fx border-b border-border/70 last:border-0 hover:bg-accent/45 data-[state=selected]:bg-primary/[0.06]"
                    >
                      {selectable ? (
                        <td className="w-10 pl-5">
                          <Checkbox checked={isSelected} onCheckedChange={() => toggle(id)} aria-label="Select row" />
                        </td>
                      ) : null}
                      {visibleColumns.map((c) => (
                        <td key={c.id} className={cn("px-4 py-3 align-middle whitespace-nowrap first:pl-5 last:pr-5", c.className)}>
                          {c.cell(row)}
                        </td>
                      ))}
                      {rowHref ? (
                        <td className="w-10 pr-4 text-right">
                          <Link
                            href={rowHref(row)}
                            aria-label="Open"
                            className="inline-flex size-7 items-center justify-center rounded-md text-subtle-foreground opacity-0 transition-all duration-300 ease-snappy -translate-x-1.5 group-hover/row:translate-x-0 group-hover/row:opacity-100 focus-visible:translate-x-0 hover:bg-accent hover:text-foreground focus-visible:opacity-100"
                          >
                            <ChevronRight className="size-4" />
                          </Link>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          {mobileCard ? (
            <ul className={cn("divide-y", compact === null ? "md:hidden" : !compact && "hidden", pending && "opacity-60")}>
              {rows.map((row) => {
                const id = getRowId(row);
                return (
                  <li key={id} className="flex items-center gap-3 px-4 py-3">
                    {selectable ? (
                      <Checkbox checked={selected.has(id)} onCheckedChange={() => toggle(id)} aria-label="Select" className="max-md:hidden" />
                    ) : null}
                    {rowHref ? (
                      <Link href={rowHref(row)} className="flex min-w-0 flex-1 items-center gap-3 active:opacity-70">
                        <div className="min-w-0 flex-1">{mobileCard(row)}</div>
                        <ChevronRight className="size-4 shrink-0 text-subtle-foreground" />
                      </Link>
                    ) : (
                      <div className="min-w-0 flex-1">{mobileCard(row)}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      )}

      {/* Bulk action bar */}
      {selectedRows.length > 0 ? (
        <div className="sticky bottom-[calc(var(--mobile-nav-h)+1rem)] z-10 flex justify-center px-3 pb-3">
          <div
            role="toolbar"
            aria-label="Bulk actions"
            className="animate-fade-in-up flex items-center gap-2 rounded-xl border bg-popover py-1.5 pr-1.5 pl-3.5 shadow-overlay"
          >
            <span className="text-[0.8125rem] font-medium tabular-nums">{selectedRows.length} selected</span>
            <span className="h-4 w-px bg-border" aria-hidden />
            {exportHref ? (
              <Button asChild size="sm" variant="ghost">
                <a href={exportHref(selectedIds)}>
                  <Download /> Export
                </a>
              </Button>
            ) : null}
            <Button size="icon-sm" variant="ghost" onClick={() => setSelected(new Set())} aria-label="Clear selection">
              <X />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
