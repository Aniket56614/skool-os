import type { ReactNode } from "react";
import { CalendarClock } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatTargetDate } from "./syllabus-utils";
import { DelayedBadge } from "./delayed-badge";

/** Thin completion bar: accent while in progress, green once the unit is done. */
export function SyllabusBar({ percent, className }: { percent: number; className?: string }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-snappy", percent >= 100 ? "tone-emerald bg-tone" : "bg-primary")}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

/** One unit's name, status, due date and completion — shared by the admin, teacher and parent views. */
export function UnitProgressRow({
  name,
  percent,
  targetDate,
  delayed,
  meta,
  right,
}: {
  name: string;
  percent: number;
  targetDate?: Date | null;
  delayed: boolean;
  /** Extra text after the due date, e.g. "3 of 4 topics". */
  meta?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="min-w-0 flex-1 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-foreground">{name}</span>
            {delayed ? <DelayedBadge /> : null}
          </div>
          {targetDate || meta ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-subtle-foreground">
              {targetDate ? (
                <span className={cn("inline-flex items-center gap-1", delayed && "tone-amber text-tone")}>
                  <CalendarClock className="size-3" />
                  Due {formatTargetDate(targetDate)}
                </span>
              ) : null}
              {targetDate && meta ? <span aria-hidden>·</span> : null}
              {meta}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="text-metric text-sm tabular-nums text-foreground">{percent}%</span>
          {right}
        </div>
      </div>
      <SyllabusBar percent={percent} />
    </div>
  );
}
