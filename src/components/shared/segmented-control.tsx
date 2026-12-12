import { cn } from "@/lib/utils";

/**
 * Compact single-choice toggle (date ranges, view modes). Renders as a
 * radiogroup so it reads correctly to assistive tech. Options share equal
 * widths so a single thumb can slide between them.
 */
export function SegmentedControl<T extends string | number>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
  /** Accessible name for the group. */
  label: string;
  className?: string;
}) {
  const index = options.findIndex((o) => o.value === value);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "relative inline-grid min-h-8 max-w-full min-w-0 grid-flow-col auto-cols-[minmax(0,1fr)] items-stretch rounded-lg border bg-muted/40 p-0.5",
        className
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0.5 left-0.5 rounded-md bg-surface-raised shadow-card ring-1 ring-border-strong ring-inset transition-transform duration-300 ease-snappy"
        style={{
          width: `calc((100% - 0.25rem) / ${options.length})`,
          transform: `translateX(${Math.max(index, 0) * 100}%)`,
          opacity: index < 0 ? 0 : 1,
        }}
      />
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative h-full min-w-0 rounded-md px-1 py-1 text-xs leading-tight break-words min-[400px]:px-2 sm:px-2.5 font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/40",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
