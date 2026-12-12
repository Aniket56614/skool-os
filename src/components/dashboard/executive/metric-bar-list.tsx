import { EmptyState } from "@/components/shared/empty-state";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type MetricBarRow = { key: string; label: string; sublabel?: string; value: number };

const TONE_BAR: Record<string, string> = {
  default: "bg-primary",
  info: "bg-blue",
  success: "bg-emerald",
  warning: "bg-amber",
  danger: "bg-destructive",
};

export function MetricBarList({
  rows,
  max,
  formatValue,
  tone = "default",
  emptyIcon,
  emptyTitle,
  emptyDescription,
}: {
  rows: MetricBarRow[];
  /** Fixed max (e.g. 100 for percentages). Falls back to the largest row value. */
  max?: number;
  formatValue: (value: number) => string;
  tone?: "default" | "info" | "success" | "warning" | "danger";
  emptyIcon: LucideIcon;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (rows.length === 0) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />;
  }

  const scaleMax = max ?? Math.max(...rows.map((r) => r.value), 1);

  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.key} className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-medium">
              {row.label}
              {row.sublabel ? <span className="ml-1.5 font-normal text-muted-foreground">{row.sublabel}</span> : null}
            </span>
            <span className="shrink-0 text-muted-foreground">{formatValue(row.value)}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all duration-700 ease-out", TONE_BAR[tone])}
              style={{ width: `${Math.max((row.value / scaleMax) * 100, 4)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
