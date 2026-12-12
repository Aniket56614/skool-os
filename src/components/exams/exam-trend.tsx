"use client";

import { useState } from "react";
import { FitSwitch } from "@/components/shared/fit-switch";
import { cn } from "@/lib/utils";

export type TrendPoint = { examId: string; label: string; percentage: number; grade: string; passed: boolean };
export type TrendSubjectRow = { subject: string; values: (number | null)[] };

/**
 * A student's overall percentage across exams (oldest → newest) as a single
 * line, with the pass mark as a dashed reference, and a subject × exam table
 * underneath that doubles as the chart's table view.
 */
export function ExamTrend({ points, subjects, passPercent }: { points: TrendPoint[]; subjects: TrendSubjectRow[]; passPercent: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return null;

  const W = 560;
  const H = 160;
  const pad = { l: 34, r: 16, t: 14, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (points.length === 1 ? iw / 2 : (i * iw) / (points.length - 1));
  const y = (pct: number) => pad.t + ih - (Math.max(0, Math.min(100, pct)) / 100) * ih;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.percentage).toFixed(1)}`).join(" ");
  const last = points.length - 1;
  const change = points.length > 1 ? points[last].percentage - points[last - 1].percentage : null;
  const active = hover ?? last;

  return (
    <div className="space-y-4">
      <div className="px-4 pt-4 sm:px-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-metric text-2xl">{points[active].percentage.toFixed(1)}%</span>
          <span className="text-sm text-muted-foreground">
            {points[active].label} · {points[active].grade}
          </span>
          {hover === null && change !== null ? (
            <span className={cn("text-xs font-medium", change >= 0 ? "text-emerald" : "text-rose")}>
              {change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(1)} pts since last exam
            </span>
          ) : null}
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 h-auto w-full overflow-visible" role="img" aria-label={`Overall percentage by exam: ${points.map((p) => `${p.label} ${p.percentage.toFixed(1)}%`).join(", ")}`}>
          {[0, 50, 100].map((g) => (
            <g key={g}>
              <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} className="stroke-border" strokeWidth={1} />
              <text x={pad.l - 8} y={y(g)} dy="0.32em" textAnchor="end" className="fill-subtle-foreground text-[10px] tabular-nums">
                {g}%
              </text>
            </g>
          ))}
          <line x1={pad.l} x2={W - pad.r} y1={y(passPercent)} y2={y(passPercent)} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="4 4" />
          <text x={W - pad.r} y={y(passPercent) - 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
            pass {passPercent}%
          </text>

          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="stroke-border-strong" strokeWidth={1} /> : null}
          <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) => (
            <g key={p.examId}>
              <circle cx={x(i)} cy={y(p.percentage)} r={i === active ? 5 : 4} className={cn("stroke-card", p.passed ? "fill-primary" : "fill-rose")} strokeWidth={2} />
              <text x={x(i)} y={H - 6} textAnchor={points.length > 1 && i === 0 ? "start" : points.length > 1 && i === last ? "end" : "middle"} className="fill-muted-foreground text-[10px]">
                {p.label.length > 16 ? `${p.label.slice(0, 15)}…` : p.label}
              </text>
              {/* Generous hit area per exam, wider than the dot. */}
              <rect
                x={x(i) - iw / Math.max(points.length - 1, 1) / 2}
                y={pad.t}
                width={iw / Math.max(points.length - 1, 1)}
                height={ih}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`${p.label}: ${p.percentage.toFixed(1)}% (${p.grade}${p.passed ? "" : ", failed"})`}</title>
              </rect>
            </g>
          ))}
        </svg>
      </div>

      {subjects.length > 0 ? (
        <FitSwitch
          className="border-t"
          table={
          <table className="w-full min-w-max text-sm">
            <caption className="sr-only">Percentage by subject and exam</caption>
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-4 py-2 font-medium sm:px-5">Subject</th>
                {points.map((p, i) => (
                  <th key={p.examId} className={cn("px-3 py-2 text-right font-medium", i === active && "text-foreground")}>
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {subjects.map((s) => {
                const vals = s.values.filter((v): v is number => v !== null);
                const trend = vals.length > 1 ? vals[vals.length - 1] - vals[vals.length - 2] : 0;
                return (
                  <tr key={s.subject}>
                    <td className="px-4 py-2 sm:px-5">
                      {s.subject}
                      {Math.abs(trend) >= 10 ? (
                        <span className={cn("ml-1.5 text-xs", trend > 0 ? "text-emerald" : "text-rose")}>
                          {trend > 0 ? "▲" : "▼"}
                          {Math.abs(Math.round(trend))}
                        </span>
                      ) : null}
                    </td>
                    {s.values.map((v, i) => (
                      <td key={points[i].examId} className={cn("px-3 py-2 text-right tabular-nums", v === null ? "text-subtle-foreground" : v < passPercent && "text-rose")}>
                        {v === null ? "—" : `${Math.round(v)}%`}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          }
          cards={
            <ul className="divide-y">
              {subjects.map((s) => {
                const vals = s.values.filter((v): v is number => v !== null);
                const trend = vals.length > 1 ? vals[vals.length - 1] - vals[vals.length - 2] : 0;
                return (
                  <li key={s.subject} className="px-4 py-2.5 sm:px-5">
                    <p className="text-sm font-medium">
                      {s.subject}
                      {Math.abs(trend) >= 10 ? (
                        <span className={cn("ml-1.5 text-xs", trend > 0 ? "text-emerald" : "text-rose")}>
                          {trend > 0 ? "▲" : "▼"}
                          {Math.abs(Math.round(trend))}
                        </span>
                      ) : null}
                    </p>
                    <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">
                      {s.values.map((v, i) => (
                        <div key={points[i].examId} className="flex justify-between gap-2">
                          <dt className={cn("min-w-0 text-muted-foreground", i === active && "text-foreground")}>{points[i].label}</dt>
                          <dd className={cn("shrink-0 tabular-nums", v === null ? "text-subtle-foreground" : v < passPercent && "text-rose")}>
                            {v === null ? "—" : `${Math.round(v)}%`}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
          }
        />
      ) : null}
    </div>
  );
}
