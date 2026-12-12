import { cn } from "@/lib/utils";

/** The "S" stroke of the Skool OS mark, drawn in a 64×64 box. Shared with public/brand/skool-os-mark.svg. */
const S_PATH =
  "M43 23.5C43 18.8 38.4 16 32 16C25.4 16 21 19.4 21 24.4C21 29.8 25.8 31 32 32C38.2 33 43 34.4 43 39.8C43 45 38.4 48 32 48C25.8 48 21 45.4 21 40.6";

/** Carbon identity mark; the original S and status dot remain recognizable. */
export function SkoolMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("size-7 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect width="64" height="64" rx="10" fill="#1C1C1C" />
      <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="9.25" fill="none" stroke="#E65F49" strokeOpacity="0.7" strokeWidth="1.5" />
      <path d={S_PATH} fill="none" stroke="#F5F3EE" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49.5" cy="14.5" r="3.5" fill="#E65F49" />
    </svg>
  );
}

/** Mark + "skool os" wordmark. Size it with the text size on `className`. */
export function SkoolLogo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-heading font-bold tracking-[-0.03em]", className)}>
      <SkoolMark className={cn("size-[1.75em]", markClassName)} />
      <span>
        skool<span className="ml-[0.22em] text-primary">os</span>
      </span>
    </span>
  );
}
