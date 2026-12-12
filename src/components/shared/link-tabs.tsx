import Link from "next/link";
import { cn } from "@/lib/utils";

/** Server-rendered tab strip: each option is a link, so the view lives in the URL. */
export function LinkTabs<T extends string>({
  label,
  value,
  options,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; href: string }[];
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("inline-grid min-h-9 max-w-full grid-flow-col auto-cols-[minmax(0,1fr)] rounded-lg border bg-muted/40 p-0.5", className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Link
            key={o.value}
            href={o.href}
            aria-current={selected ? "page" : undefined}
            className={cn(
              "flex min-w-0 items-center justify-center rounded-md px-2 py-1 text-center text-xs leading-tight font-medium transition-colors sm:px-3 duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              selected
                ? "bg-surface-raised text-foreground shadow-card ring-1 ring-border-strong ring-inset"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
