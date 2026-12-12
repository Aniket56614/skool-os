"use client";

import { useState } from "react";
import { CalendarRange, Loader2, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FilterSelect, useUrlFilters } from "@/components/tables/table-filters";
import { cn } from "@/lib/utils";
import type { FilterDef } from "@/lib/reports/types";

export type FilterChoice = { value: string; label: string };
export type DatePreset = { label: string; from: string; to: string };

const INPUT =
  "h-9 w-full rounded-lg border border-input bg-card px-3 text-sm shadow-card outline-none transition-[border-color,box-shadow] [color-scheme:dark] placeholder:text-subtle-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 pointer-coarse:h-10";

/** Text and number filters apply on Enter or when the field loses focus. */
function DeferredInput({ id, filter, value, onCommit }: { id: string; filter: FilterDef; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const commit = () => draft.trim() !== value && onCommit(draft.trim());
  return (
    <input
      id={id}
      type={filter.type === "number" ? "number" : "text"}
      inputMode={filter.type === "number" ? "numeric" : undefined}
      min={filter.type === "number" ? 0 : undefined}
      value={draft}
      placeholder={filter.placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className={INPUT}
    />
  );
}

export function ReportFilters({
  filters,
  values,
  options,
  presets,
}: {
  filters: FilterDef[];
  /** Effective values, defaults included. */
  values: Record<string, string>;
  options: Record<string, FilterChoice[]>;
  presets: DatePreset[];
}) {
  const url = useUrlFilters();
  const [sheetOpen, setSheetOpen] = useState(false);
  if (filters.length === 0) return null;

  const hasRange = filters.some((f) => f.name === "from") && filters.some((f) => f.name === "to");
  const activePreset = hasRange ? presets.find((p) => p.from === values.from && p.to === values.to) : undefined;
  const set = (name: string, value: string) => url.update({ [name]: value || null });

  // Chips for what the user explicitly chose (dates are summarised by the presets row).
  const chips = filters
    .filter((f) => f.type !== "date" && f.type !== "month" && url.searchParams.get(f.name))
    .map((f) => {
      const raw = url.searchParams.get(f.name)!;
      const label = f.type === "select" ? (options[f.name]?.find((o) => o.value === raw)?.label ?? raw) : f.type === "number" ? `₹${Number(raw).toLocaleString("en-IN")}+` : raw;
      return { name: f.name, text: `${f.label}: ${label}` };
    });
  const touched = filters.some((f) => url.searchParams.get(f.name));
  const moreCount = filters.filter((f) => f.type !== "date" && url.searchParams.get(f.name)).length;

  const controls = (inSheet: boolean) =>
    filters.map((f) => {
      const value = values[f.name] ?? "";
      const id = `${inSheet ? "fs" : "f"}-${f.name}`;
      return (
        <div key={f.name} className={cn("min-w-0 space-y-1.5", !inSheet && (f.type === "select" ? "sm:w-44" : "sm:w-40"))}>
          <label htmlFor={id} className="text-label block">
            {f.label}
          </label>
          {f.type === "select" ? (
            <FilterSelect
              label={f.label}
              value={value || "ALL"}
              onChange={(v) => set(f.name, v === "ALL" ? "" : v)}
              options={[{ value: "ALL", label: f.placeholder ?? "All" }, ...(options[f.name] ?? [])]}
              className={cn("w-full sm:w-full", inSheet && "h-11")}
            />
          ) : f.type === "text" || f.type === "number" ? (
            <DeferredInput key={value} id={id} filter={f} value={value} onCommit={(v) => set(f.name, v)} />
          ) : (
            <input id={id} type={f.type} value={value} onChange={(e) => e.target.value && set(f.name, e.target.value)} className={cn(INPUT, inSheet && "h-11")} />
          )}
        </div>
      );
    });

  return (
    <section aria-label="Report filters" className="surface space-y-3 p-3.5 sm:p-4 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        {hasRange && presets.length ? (
          <div role="group" aria-label="Date range" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <CalendarRange aria-hidden className="mr-0.5 hidden size-4 text-subtle-foreground sm:block" strokeWidth={1.75} />
            {presets.map((p) => {
              const active = activePreset?.label === p.label;
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => url.update({ from: p.from, to: p.to })}
                  className={cn(
                    "h-7 rounded-full border px-2.5 text-xs font-medium transition-colors pointer-coarse:h-9 pointer-coarse:px-3",
                    active ? "border-primary/40 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground"
                  )}
                >
                  {p.label}
                </button>
              );
            })}
            {!activePreset ? <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">Custom range</span> : null}
          </div>
        ) : (
          <p className="flex-1 text-xs text-subtle-foreground">Filters apply as you choose them.</p>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {url.isPending ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
              <Loader2 className="size-3.5 animate-spin" /> Updating
            </span>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className={cn("sm:hidden", moreCount > 0 && "border-primary/40 bg-primary/5")}
            onClick={() => setSheetOpen(true)}
            aria-label={moreCount ? `Filters, ${moreCount} applied` : "Filters"}
          >
            <SlidersHorizontal /> Filters{moreCount ? ` · ${moreCount}` : ""}
          </Button>
        </div>
      </div>

      <div className="hidden flex-wrap items-end gap-3 sm:flex">{controls(false)}</div>

      {chips.length || touched ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
          {chips.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => set(c.name, "")}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-primary/10 pr-2 pl-2.5 text-xs font-medium text-foreground ring-1 ring-primary/25 ring-inset hover:bg-primary/15 pointer-coarse:h-9"
              aria-label={`Remove ${c.text}`}
            >
              {c.text}
              <X className="size-3 text-muted-foreground" aria-hidden />
            </button>
          ))}
          <button
            type="button"
            onClick={() => url.update(Object.fromEntries(filters.map((f) => [f.name, null])))}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:h-9"
          >
            <RotateCcw className="size-3" aria-hidden /> Reset all
          </button>
        </div>
      ) : null}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="gap-0 p-0 sm:hidden">
          <SheetHeader className="px-4 py-4">
            <SheetTitle className="text-base">Filters</SheetTitle>
            <SheetDescription className="text-xs">Changes apply as you pick.</SheetDescription>
          </SheetHeader>
          <div className="flex max-h-[60vh] flex-col gap-3.5 overflow-y-auto px-4 pb-4">{controls(true)}</div>
          <SheetFooter className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button size="lg" className="w-full" onClick={() => setSheetOpen(false)}>
              Show report
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  );
}
