"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUpRight, CalendarCheck } from "lucide-react";
import type { DailyAttendance } from "@/lib/dashboard/admin";
import type { AttendanceChartPoint } from "@/components/charts/attendance-area-chart";
import { Shimmer } from "@/components/shared/skeletons";
import { EmptyState } from "@/components/shared/empty-state";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Recharts is the heaviest dependency on the page — load it on demand.
const AttendanceAreaChart = dynamic(() => import("@/components/charts/attendance-area-chart"), {
  ssr: false,
  loading: () => <Shimmer className="h-[220px] w-full rounded-lg" />,
});

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];
const RANGE_OPTIONS = RANGES.map((r) => ({ value: r, label: `${r}D` }));

function summarize(rows: DailyAttendance[]) {
  const marked = rows.reduce((s, d) => s + d.marked, 0);
  const present = rows.reduce((s, d) => s + d.present, 0);
  const late = rows.reduce((s, d) => s + d.late, 0);
  const absent = rows.reduce((s, d) => s + d.absent, 0);
  return { marked, present, late, absent, pct: marked > 0 ? ((present + late) / marked) * 100 : null };
}

/** `fill` lets the chart grow to the height of its container (it never drops below 220px). */
export function AttendanceOverview({ daily, canMark, fill = false }: { daily: DailyAttendance[]; canMark: boolean; fill?: boolean }) {
  const [range, setRange] = useState<Range>(30);

  const { current, previous, points } = useMemo(() => {
    const cur = daily.slice(-range);
    const prev = range < 90 ? daily.slice(-range * 2, -range) : [];
    const pts: AttendanceChartPoint[] = cur
      .filter((d) => d.marked > 0)
      .map((d) => {
        const date = new Date(`${d.date}T00:00:00Z`);
        return {
          label: date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
          fullLabel: date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }),
          pct: Math.round(((d.present + d.late) / d.marked) * 100),
          present: d.present,
          absent: d.absent,
          late: d.late,
        };
      });
    return { current: summarize(cur), previous: summarize(prev), points: pts };
  }, [daily, range]);

  const delta = current.pct !== null && previous.pct !== null ? current.pct - previous.pct : null;

  const stats = [
    { label: "Present", value: current.present, tone: "tone-emerald" },
    { label: "Late", value: current.late, tone: "tone-amber" },
    { label: "Absent", value: current.absent, tone: "tone-rose" },
  ];

  return (
    <div className="flex h-full flex-1 flex-col">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[0.8125rem] text-muted-foreground">Average attendance</p>
          <div className="mt-1 flex items-baseline gap-2.5">
            <p className="text-metric text-[1.75rem]">{current.pct === null ? "—" : `${current.pct.toFixed(1)}%`}</p>
            {delta !== null && Math.abs(delta) >= 0.1 ? (
              <span
                className={cn("text-xs font-medium tabular-nums", delta >= 0 ? "text-emerald" : "text-rose")}
              >
                {delta >= 0 ? "+" : ""}
                {delta.toFixed(1)} pts
              </span>
            ) : null}
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {stats.map((s) => (
              <span key={s.label} className={cn("inline-flex items-center gap-1.5", s.tone)}>
                <span aria-hidden className="size-1.5 rounded-full bg-tone" />
                {s.label} <span className="text-foreground tabular-nums">{s.value.toLocaleString("en-IN")}</span>
              </span>
            ))}
          </p>
        </div>

        <SegmentedControl label="Date range" value={range} onChange={setRange} options={RANGE_OPTIONS} className="self-start" />
      </div>

      <div className={cn("mt-4 min-h-[220px] flex-1", fill && "relative")}>
        {points.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            tone="emerald"
            compact
            title="No attendance in this period"
            description="Once attendance is marked, the daily trend will appear here."
            action={
              canMark ? (
                <Button asChild size="sm">
                  <Link href="/attendance/students">
                    Mark attendance <ArrowUpRight />
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : fill ? (
          <div className="absolute inset-0">
            <AttendanceAreaChart data={points} height="100%" />
          </div>
        ) : (
          <AttendanceAreaChart data={points} height={220} />
        )}
      </div>
    </div>
  );
}
