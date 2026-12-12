import { ChartSkeleton, ListSkeleton, Shimmer } from "@/components/shared/skeletons";

/** Mirrors the dashboard layout: greeting, summary line, ask bar, stat row, chart + side column. */
export function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading dashboard…</span>
      <div className="mb-10 sm:mb-12">
        <Shimmer className="h-4 w-36" />
        <Shimmer className="mt-3 h-10 w-80 max-w-[85%]" />
        <Shimmer className="mt-4 h-5 w-[36rem] max-w-full" />
        <Shimmer className="mt-7 h-14 w-full rounded-2xl" />
        <div className="mt-3 flex flex-wrap gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Shimmer key={i} className="h-8 w-36 rounded-full" />
          ))}
        </div>
      </div>

      <div className="space-y-10">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-3 bg-card p-4 sm:p-5">
              <Shimmer className="h-3.5 w-24" />
              <Shimmer className="h-8 w-16" />
            </div>
          ))}
        </div>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <ChartSkeleton />
          <ListSkeleton rows={4} />
        </div>
      </div>
    </div>
  );
}
