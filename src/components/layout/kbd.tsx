import { cn } from "@/lib/utils";

/** Keyboard hint, e.g. <Kbd keys={["Ctrl", "K"]} />. */
export function Kbd({
  keys,
  className,
  inverted = false,
}: {
  keys: string[];
  className?: string;
  /** For use on inverted surfaces such as tooltips. */
  inverted?: boolean;
}) {
  return (
    <span data-slot="kbd" className={cn("inline-flex items-center gap-0.5", className)}>
      {keys.map((k) => (
        <kbd
          key={k}
          className={cn(
            "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] px-1 font-mono text-[0.625rem] leading-none font-medium",
            inverted
              ? "bg-background/15 text-background/80"
              : "border border-border-strong bg-muted/60 text-subtle-foreground shadow-[0_1px_0_var(--border-strong)]"
          )}
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}
