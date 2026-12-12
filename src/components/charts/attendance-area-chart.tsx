"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type AttendanceChartPoint = {
  label: string; // axis label, e.g. "12 Sep"
  fullLabel?: string; // tooltip heading, e.g. "Fri, 12 Sep" (falls back to label)
  pct: number | null; // null = no school day / not yet marked
  // Optional daily breakdown, shown in the tooltip when present.
  present?: number;
  absent?: number;
  late?: number;
};

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: AttendanceChartPoint }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const rows = [
    { label: "Present", value: p.present, cls: "bg-emerald" },
    { label: "Late", value: p.late, cls: "bg-amber" },
    { label: "Absent", value: p.absent, cls: "bg-rose" },
  ].filter((r) => r.value !== undefined);
  return (
    <div className="min-w-44 rounded-lg border bg-popover p-3 text-xs shadow-overlay">
      <p className="font-medium text-muted-foreground">{p.fullLabel ?? p.label}</p>
      {p.pct === null ? (
        <p className="mt-1 text-muted-foreground">No data</p>
      ) : (
        <p className="text-metric mt-1 text-lg text-foreground">{p.pct}%</p>
      )}
      {rows.length > 0 ? (
        <div className="mt-2 space-y-1 border-t pt-2">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className={`size-2 rounded-full ${r.cls}`} />
                {r.label}
              </span>
              <span className="font-medium text-foreground tabular-nums">{r.value}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Attendance % over time — smooth single-series area, crosshair tooltip. Lazy-loaded (Recharts). */
export default function AttendanceAreaChart({ data, height = 260 }: { data: AttendanceChartPoint[]; height?: number | `${number}%` }) {
  const min = Math.min(...data.flatMap((d) => (d.pct === null ? [] : [d.pct])));
  const floor = Math.max(0, Math.floor((min - 10) / 10) * 10);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="attArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.16} />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          minTickGap={24}
          tick={{ fontSize: 11, fill: "var(--subtle-foreground)" }}
        />
        <YAxis
          domain={[floor, 100]}
          tickCount={4}
          tickLine={false}
          axisLine={false}
          width={40}
          tick={{ fontSize: 11, fill: "var(--subtle-foreground)" }}
          tickFormatter={(v) => `${v}%`}
        />
        <Tooltip
          content={<ChartTooltip />}
          cursor={{ stroke: "var(--border-strong)", strokeWidth: 1, strokeDasharray: "4 4" }}
        />
        <Area
          type="monotone"
          dataKey="pct"
          stroke="var(--chart-1)"
          strokeWidth={1.75}
          fill="url(#attArea)"
          connectNulls
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)", fill: "var(--chart-1)" }}
          animationDuration={500}
          animationEasing="ease-out"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
