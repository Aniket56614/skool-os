import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

export type ProgressFigure = { label: string; value: string; caption?: string; tone?: Tone; highlight?: boolean };

/** A tight row of headline numbers (same recipe as the homework summary); stays 3-up even on phones. */
export function ProgressFigures({ figures }: { figures: ProgressFigure[] }) {
  return (
    <dl className={cn("mb-4 grid gap-2 sm:gap-3", figures.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      {figures.map((f) => (
        <div key={f.label} className={cn("surface min-w-0 px-3 py-3 sm:px-4", f.tone && f.highlight && toneClass(f.tone))}>
          <dt className="truncate text-xs text-muted-foreground">{f.label}</dt>
          <dd className={cn("text-metric mt-1.5 text-xl sm:text-2xl", f.tone && f.highlight && "text-tone")}>{f.value}</dd>
          {f.caption ? <dd className="mt-0.5 truncate text-[0.6875rem] text-subtle-foreground">{f.caption}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
