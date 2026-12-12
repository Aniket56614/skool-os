import { Shimmer } from "@/components/shared/skeletons";

/** Headline, one line of description and a couple of chips: the top of every platform page. */
function HeroSkeleton() {
  return (
    <div className="mb-9 sm:mb-10">
      <Shimmer className="h-9 w-72 max-w-[80%] rounded-lg sm:h-11 sm:w-96" />
      <Shimmer className="mt-3 h-4 w-[34rem] max-w-full" />
      <div className="mt-4 flex gap-2">
        <Shimmer className="h-7 w-36 rounded-full" />
        <Shimmer className="h-7 w-28 rounded-full" />
      </div>
    </div>
  );
}

/** The flat row of four figures between hairlines. */
function FiguresSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`grid grid-cols-2 gap-y-6 border-y py-5 sm:grid-cols-4 ${className}`}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="space-y-2.5 sm:px-6 sm:first:pl-0">
          <Shimmer className="h-3.5 w-24" />
          <Shimmer className="h-7 w-16" />
          <Shimmer className="h-3 w-28" />
        </div>
      ))}
    </div>
  );
}

function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="surface divide-y overflow-hidden">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-4 sm:px-5">
          <div className="min-w-0 flex-1 space-y-2">
            <Shimmer className="h-4 w-56 max-w-[70%]" style={{ width: `${55 - (i % 3) * 8}%` }} />
            <Shimmer className="h-3 w-80 max-w-[85%]" />
          </div>
          <Shimmer className="hidden h-7 w-20 rounded-md sm:block" />
        </div>
      ))}
    </div>
  );
}

/** Loading state for platform list pages (Schools, Tickets, Billing, Security…). */
export function PlatformListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <HeroSkeleton />
      <FiguresSkeleton />
      <div className="mt-8 mb-4 flex flex-wrap gap-2">
        {[24, 20, 28, 22].map((w, i) => (
          <Shimmer key={i} className="h-8 rounded-full" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      <RowsSkeleton />
    </div>
  );
}

/** Loading state for a school's page: back row, name, badges, tabs, figures, two columns. */
export function SchoolDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="mb-3 flex items-center justify-between">
        <Shimmer className="h-8 w-28 rounded-lg" />
        <Shimmer className="h-8 w-36 rounded-lg" />
      </div>
      <Shimmer className="h-10 w-80 max-w-[85%] rounded-lg" />
      <Shimmer className="mt-3 h-4 w-96 max-w-full" />
      <div className="mt-4 flex gap-1.5">
        <Shimmer className="h-6 w-16 rounded-md" />
        <Shimmer className="h-6 w-32 rounded-md" />
        <Shimmer className="h-6 w-36 rounded-md" />
      </div>
      <div className="mt-6 mb-8 flex gap-6 border-b pb-3">
        {[18, 16, 26, 28, 30].map((w, i) => (
          <Shimmer key={i} className="h-4" style={{ width: `${w * 4}px` }} />
        ))}
      </div>
      <FiguresSkeleton className="border-t-0 pt-0" />
      <div className="mt-12 grid grid-cols-1 gap-10 lg:grid-cols-2">
        <div className="space-y-3">
          <Shimmer className="h-5 w-40" />
          <Shimmer className="h-1.5 w-full rounded-full" />
          {[0, 1, 2, 3].map((i) => (
            <Shimmer key={i} className="h-4 w-3/4" />
          ))}
        </div>
        <div className="space-y-4">
          <Shimmer className="h-5 w-28" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2">
              <Shimmer className="h-4 w-1/2" />
              <Shimmer className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Loading state for Platform Insights: figures, then four charts. */
export function InsightsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <HeroSkeleton />
      <FiguresSkeleton />
      <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-12 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3">
            <Shimmer className="h-5 w-40" />
            <Shimmer className="h-3.5 w-64 max-w-full" />
            <Shimmer className="h-[220px] w-full rounded-2xl" />
          </div>
        ))}
      </div>
    </div>
  );
}
