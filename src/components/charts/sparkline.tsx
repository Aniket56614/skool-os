import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Dependency-free SVG sparkline (area + line) that draws itself in on mount
 * via a stroke-dashoffset animation. Colored by the surrounding `tone-*`
 * class. Renders on the server; nulls are skipped (gaps are bridged).
 */
export function Sparkline({
  data,
  className,
  height = 36,
  width = 112,
  strokeWidth = 1.5,
  showEndDot = true,
}: {
  data: (number | null)[];
  className?: string;
  height?: number;
  width?: number;
  strokeWidth?: number;
  showEndDot?: boolean;
}) {
  const gradientId = useId().replace(/:/g, "");
  const points = data.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => p.v !== null);
  if (points.length < 2) {
    return (
      <svg aria-hidden viewBox={`0 0 ${width} ${height}`} width={width} height={height} className={cn("text-tone", className)}>
        <line x1="0" x2={width} y1={height - 2} y2={height - 2} stroke="currentColor" strokeOpacity="0.25" strokeDasharray="3 4" />
      </svg>
    );
  }

  const values = points.map((p) => p.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pad = strokeWidth + 1;
  const n = Math.max(1, data.length - 1);
  const x = (i: number) => (i / n) * (width - pad * 2) + pad;
  const y = (v: number) => height - pad - ((v - min) / range) * (height - pad * 2);

  // Smooth curve through points (Catmull-Rom → cubic Bézier).
  const coords = points.map((p) => [x(p.i), y(p.v)] as const);
  let d = `M ${coords[0][0]} ${coords[0][1]}`;
  for (let k = 0; k < coords.length - 1; k++) {
    const p0 = coords[k - 1] ?? coords[k];
    const p1 = coords[k];
    const p2 = coords[k + 1];
    const p3 = coords[k + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2[0]} ${p2[1]}`;
  }
  const last = coords[coords.length - 1];
  const area = `${d} L ${last[0]} ${height} L ${coords[0][0]} ${height} Z`;

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={cn("overflow-visible text-tone", className)}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.14" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} className="animate-[fade-in-up_600ms_var(--ease-snappy)_200ms_both]" />
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray={1}
        className="animate-[sparkline-draw_900ms_var(--ease-snappy)_both]"
      />
      {showEndDot ? (
        <>
          <circle cx={last[0]} cy={last[1]} r={2} fill="currentColor" />
        </>
      ) : null}
    </svg>
  );
}
