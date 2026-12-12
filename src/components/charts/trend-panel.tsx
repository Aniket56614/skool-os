"use client";

import dynamic from "next/dynamic";
import type { TrendPoint } from "./trend-chart";

const TrendChart = dynamic(() => import("./trend-chart"), {
  ssr: false,
  loading: () => <div className="h-[220px] animate-pulse rounded-lg bg-muted/40" />,
});

/** A trend chart plus the same numbers as a table (collapsed), so nothing depends on seeing the chart. */
export function TrendPanel({
  data,
  kind,
  format,
  noun,
}: {
  data: TrendPoint[];
  kind?: "bar" | "line";
  format?: "count" | "inr";
  noun: string;
}) {
  const fmt = (v: number) => (format === "inr" ? `₹${Math.round(v).toLocaleString("en-IN")}` : v.toLocaleString("en-IN"));
  return (
    <div>
      <TrendChart data={data} kind={kind} format={format} noun={noun} />
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Show as table</summary>
        <table className="mt-2 w-full text-left text-[0.8125rem]">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium capitalize">{noun}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.map((d) => (
              <tr key={d.fullLabel}>
                <td className="py-1">{d.fullLabel}</td>
                <td className="py-1 text-right tabular-nums">{fmt(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
