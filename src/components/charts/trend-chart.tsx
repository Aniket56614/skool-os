"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type TrendPoint = { label: string; fullLabel: string; value: number };

type Format = "count" | "inr";

function formatValue(value: number, format: Format) {
  if (format === "count") return value.toLocaleString("en-IN");
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

/** Clean, compact tick labels: 0 / 5K / 1.2L. */
function formatTick(value: number, format: Format) {
  if (format === "count") return value.toLocaleString("en-IN");
  if (value >= 100_000) return `₹${(value / 100_000).toFixed(value >= 1_000_000 ? 0 : 1)}L`;
  if (value >= 1000) return `₹${Math.round(value / 1000)}K`;
  return `₹${value}`;
}

function ChartTooltip({ active, payload, format, noun }: { active?: boolean; payload?: { payload: TrendPoint }[]; format: Format; noun: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="min-w-36 rounded-lg border bg-popover p-3 text-xs shadow-overlay">
      <p className="font-medium text-muted-foreground">{p.fullLabel}</p>
      <p className="text-metric mt-1 text-lg text-foreground">{formatValue(p.value, format)}</p>
      <p className="text-muted-foreground">{noun}</p>
    </div>
  );
}

/**
 * One series over the last months: columns for counts and amounts per month,
 * a line for a running level (like monthly revenue). Hover shows the value;
 * the page renders the same numbers as a table for screen readers and print.
 */
export default function TrendChart({
  data,
  kind = "bar",
  format = "count",
  noun,
  height = 220,
}: {
  data: TrendPoint[];
  kind?: "bar" | "line";
  format?: Format;
  /** What the value counts, for the tooltip ("schools joined"). */
  noun: string;
  height?: number;
}) {
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} minTickGap={12} tick={{ fontSize: 11, fill: "var(--subtle-foreground)" }} />
      <YAxis
        allowDecimals={false}
        tickCount={4}
        tickLine={false}
        axisLine={false}
        width={format === "inr" ? 52 : 32}
        tick={{ fontSize: 11, fill: "var(--subtle-foreground)" }}
        tickFormatter={(v: number) => formatTick(v, format)}
      />
    </>
  );
  return (
    <div aria-hidden>
      <ResponsiveContainer width="100%" height={height}>
        {kind === "bar" ? (
          <BarChart data={data} margin={{ top: 10, right: 4, left: 0, bottom: 0 }} barCategoryGap="30%">
            {axes}
            <Tooltip content={<ChartTooltip format={format} noun={noun} />} cursor={{ fill: "var(--accent)", opacity: 0.4 }} />
            <Bar dataKey="value" fill="var(--chart-1)" maxBarSize={24} radius={[4, 4, 0, 0]} animationDuration={500} />
          </BarChart>
        ) : (
          <LineChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
            {axes}
            <Tooltip content={<ChartTooltip format={format} noun={noun} />} cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }} />
            <Line
              type="monotone"
              dataKey="value"
              stroke="var(--chart-1)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)", fill: "var(--chart-1)" }}
              animationDuration={500}
            />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
