import { cn } from "@/lib/utils";

/** Base shimmer block. */
export function Shimmer({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden className={cn("animate-shimmer rounded-md bg-muted", className)} style={style} />;
}

export function PageHeaderSkeleton({ withActions = true }: { withActions?: boolean }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex items-start gap-3.5">
        <Shimmer className="size-9 rounded-lg" />
        <div className="space-y-2">
          <Shimmer className="h-6 w-48" />
          <Shimmer className="h-4 w-72 max-w-[60vw]" />
        </div>
      </div>
      {withActions ? (
        <div className="flex gap-2">
          <Shimmer className="h-9 w-24 rounded-lg" />
          <Shimmer className="h-9 w-32 rounded-lg" />
        </div>
      ) : null}
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="surface flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between">
        <Shimmer className="h-3.5 w-24" />
        <Shimmer className="size-8 rounded-lg" />
      </div>
      <Shimmer className="h-8 w-24" />
      <div className="flex items-end justify-between gap-4">
        <Shimmer className="h-4 w-28" />
        <Shimmer className="h-8 w-20" />
      </div>
    </div>
  );
}

export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("surface p-5", className)}>
      <div className="mb-5 flex items-center justify-between">
        <div className="space-y-2">
          <Shimmer className="h-4 w-40" />
          <Shimmer className="h-3 w-56" />
        </div>
        <Shimmer className="h-8 w-36 rounded-lg" />
      </div>
      <div className="flex h-56 items-end gap-2">
        {[40, 62, 55, 78, 70, 85, 74, 90, 68, 80, 72, 88].map((h, i) => (
          <Shimmer key={i} className="flex-1 rounded-t-md rounded-b-none" style={{ height: `${h}%` }} />
        ))}
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("surface space-y-1 p-3", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg p-2">
          <Shimmer className="size-9 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <Shimmer className="h-3.5 w-2/3" />
            <Shimmer className="h-3 w-1/3" />
          </div>
          <Shimmer className="h-5 w-14 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 8, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="surface overflow-hidden">
      <div className="flex items-center gap-2 border-b p-3">
        <Shimmer className="h-9 flex-1 rounded-lg sm:max-w-xs" />
        <Shimmer className="hidden h-9 w-32 rounded-lg sm:block" />
        <Shimmer className="hidden h-9 w-32 rounded-lg sm:block" />
      </div>
      <div className="flex gap-4 border-b bg-surface px-5 py-3">
        {Array.from({ length: columns }).map((_, i) => (
          <Shimmer key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-border/70 px-5 py-3.5 last:border-0">
          {Array.from({ length: columns }).map((_, c) => (
            <Shimmer key={c} className={cn("h-4 flex-1", c === 0 && "flex-[1.6]")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Generic page-level loading state used by route `loading.tsx` files. */
export function PageSkeleton({ variant = "table" }: { variant?: "table" | "cards" | "detail" }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div aria-hidden className="route-progress" />
      <PageHeaderSkeleton />
      {variant === "table" ? <TableSkeleton /> : null}
      {variant === "cards" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <StatCardSkeleton key={i} />
          ))}
        </div>
      ) : null}
      {variant === "detail" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <ListSkeleton rows={6} className="lg:col-span-2" />
          <ListSkeleton rows={4} />
        </div>
      ) : null}
    </div>
  );
}
