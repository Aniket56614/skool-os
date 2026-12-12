"use client";

import { Children, isValidElement, useCallback, useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** Reads/writes list filters in the URL so filtered views are shareable and survive refresh. */
export function useUrlFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const update = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (!value || value === "ALL") params.delete(key);
        else params.set(key, value);
      }
      params.delete("page");
      startTransition(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }));
    },
    [pathname, router, searchParams]
  );

  const get = (key: string, fallback = "ALL") => searchParams.get(key) ?? fallback;
  return { update, get, isPending, searchParams };
}

/** Search plus a FilterGroup — one row at every width (the group folds into a button on phones). */
export function FilterBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex items-center gap-2", className)}>{children}</div>;
}

/**
 * The selects of a FilterBar. Inline from sm up; on phones they fold behind a
 * single "Filters" button (showing how many are set) that opens a bottom
 * sheet, so the list itself stays on screen.
 */
export function FilterGroup({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const active = Children.toArray(children).filter(
    (c) => isValidElement<{ value?: unknown }>(c) && typeof c.props.value === "string" && c.props.value !== "ALL"
  ).length;

  return (
    <>
      <div className="hidden min-w-0 items-center gap-2 sm:flex sm:flex-wrap">{children}</div>
      <Button
        variant="outline"
        size="icon"
        className={cn("relative shrink-0 rounded-lg sm:hidden", active > 0 && "border-primary/40 bg-primary/5")}
        aria-label={active ? `Filters, ${active} applied` : "Filters"}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal className="size-4" strokeWidth={1.75} />
        {active > 0 ? (
          <span aria-hidden className="absolute -top-1.5 -right-1.5 flex size-4.5 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-primary-foreground ring-2 ring-card">
            {active}
          </span>
        ) : null}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="gap-0 p-0 sm:hidden">
          <SheetHeader className="px-4 py-4">
            <SheetTitle className="text-base">Filters</SheetTitle>
            <SheetDescription className="text-xs">Changes apply as you pick.</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-2.5 overflow-y-auto p-4 [&_[data-slot=select-trigger]]:h-11">{children}</div>
          <SheetFooter className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button size="lg" className="w-full" onClick={() => setOpen(false)}>
              Show results
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}

export function SearchField({
  placeholder,
  paramKey = "q",
  filters,
}: {
  placeholder: string;
  paramKey?: string;
  filters: ReturnType<typeof useUrlFilters>;
}) {
  const urlValue = filters.searchParams.get(paramKey) ?? "";
  const [value, setValue] = useState(urlValue);

  useEffect(() => {
    if (value === urlValue) return;
    const t = setTimeout(() => filters.update({ [paramKey]: value || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <label className="relative block min-w-0 flex-1 sm:max-w-sm sm:min-w-52">
      <span className="sr-only">{placeholder}</span>
      {filters.isPending ? (
        <Loader2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : (
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
      )}
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-input bg-card pr-8 pl-9 pointer-coarse:h-10 text-sm shadow-card outline-none transition-[border-color,box-shadow] placeholder:text-subtle-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => setValue("")}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </label>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  const active = value !== "ALL";
  return (
    <Select value={value} onValueChange={(v) => onChange(String(v))}>
      <SelectTrigger
        aria-label={label}
        className={cn("h-9 w-full shrink-0 sm:w-auto sm:min-w-36", active && "border-primary/40 bg-primary/5 text-foreground", className)}
      >
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ClearFilters({ filters, keys }: { filters: ReturnType<typeof useUrlFilters>; keys: string[] }) {
  const anyActive = keys.some((k) => filters.searchParams.get(k));
  if (!anyActive) return null;
  return (
    <button
      type="button"
      onClick={() => filters.update(Object.fromEntries(keys.map((k) => [k, null])))}
      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <X className="size-3.5" /> Clear
    </button>
  );
}
