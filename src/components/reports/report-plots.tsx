"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartPoint } from "@/lib/reports/types";
import { formatValue } from "./report-meta";

type Format = "money" | "percent" | "number" | undefined;

const AXIS_TICK = { fontSize: 11, fill: "var(--subtle-foreground)" };
const HEIGHT = 220;

function PlotTooltip({ active, payload, format }: { active?: boolean; payload?: { value: number | null; payload: ChartPoint }[]; format: Format }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-overlay">
      <p className="font-medium text-popover-foreground">{p.label}</p>
      <p className="text-muted-foreground tabular-nums">{p.value === null ? "No data" : formatValue(p.value, format)}</p>
      {p.hint ? <p className="text-subtle-foreground">{p.hint}</p> : null}
    </div>
  );
}

/** Single-series line over time, with an optional goal line. */
export function TrendPlot({ points, format, target }: { points: ChartPoint[]; format: Format; target?: { value: number; label: string } }) {
  const values = points.map((p) => p.value).filter((v): v is number => v !== null);
  let domain: [number, number] | undefined;
  if (format === "percent" && values.length) {
    const lo = Math.min(...values, target?.value ?? 100);
    domain = [Math.max(0, Math.floor((lo - 5) / 10) * 10), 100];
  }
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <AreaChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS_TICK} minTickGap={24} interval="preserveStartEnd" />
        <YAxis
          width={48}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          domain={domain ?? ["auto", "auto"]}
          tickFormatter={(v: number) => formatValue(v, format, true)}
        />
        {target ? (
          <ReferenceLine
            y={target.value}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.5}
            label={{ value: target.label, position: "insideTopRight", fontSize: 11, fill: "var(--subtle-foreground)" }}
          />
        ) : null}
        <Tooltip content={<PlotTooltip format={format} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
        <Area
          type="monotone"
          dataKey="value"
          stroke="var(--chart-1)"
          strokeWidth={2}
          fill="var(--chart-1)"
          fillOpacity={0.1}
          connectNulls
          dot={points.length <= 12 ? { r: 3, fill: "var(--chart-1)", stroke: "var(--card)", strokeWidth: 2 } : false}
          activeDot={{ r: 4.5, fill: "var(--chart-1)", stroke: "var(--card)", strokeWidth: 2 }}
          animationDuration={700}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Single-series columns — counts or amounts per bucket. */
export function ColumnPlot({ points, format }: { points: ChartPoint[]; format: Format }) {
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <BarChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS_TICK} minTickGap={16} interval="preserveStartEnd" />
        <YAxis width={48} tickLine={false} axisLine={false} tick={AXIS_TICK} allowDecimals={false} tickFormatter={(v: number) => formatValue(v, format, true)} />
        <Tooltip content={<PlotTooltip format={format} />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
        <Bar dataKey="value" fill="var(--chart-1)" maxBarSize={24} radius={[4, 4, 0, 0]} animationDuration={700} />
      </BarChart>
    </ResponsiveContainer>
  );
}
