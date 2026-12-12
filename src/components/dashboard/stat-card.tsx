import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ICON_TILE, isSemanticTone, toneClass, TONE_CHIP, type Tone } from "@/lib/tones";

/**
 * Compact metric tile for module pages (fees, academics, parent views…).
 * The icon only takes a colour when the tone carries status meaning; phones
 * drop it so the figure always fits on one line.
 */
export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = "default",
  className,
}: {
  label: string;
  value: string;
  subtext?: string;
  icon: LucideIcon;
  tone?: Tone;
  className?: string;
}) {
  return (
    <div className={cn("group/stat surface surface-lift relative flex min-w-0 items-start justify-between gap-3 overflow-hidden p-3.5 sm:p-4.5", toneClass(tone), className)}>
      <div className="min-w-0 space-y-1.5">
        <p className="text-[0.8125rem] leading-snug font-medium text-muted-foreground">{label}</p>
        <p className="text-metric text-[1.375rem] [overflow-wrap:anywhere] text-foreground sm:text-2xl">{value}</p>
        {subtext ? <p className="line-clamp-2 text-[0.8125rem] text-subtle-foreground sm:truncate sm:text-xs">{subtext}</p> : null}
      </div>
      <div className={cn("flex size-8 shrink-0 items-center max-sm:hidden justify-center rounded-lg", isSemanticTone(tone) ? TONE_CHIP : ICON_TILE)}>
        <Icon className="size-4" strokeWidth={1.9} />
      </div>
    </div>
  );
}
