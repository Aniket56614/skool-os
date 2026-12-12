import { cn } from "@/lib/utils";

const TONES = ["tone-blue", "tone-violet", "tone-cyan", "tone-emerald", "tone-amber", "tone-rose"];

/** Initials avatar with a stable per-name tint (or the photo when there is one). */
export function PersonAvatar({ name, photoUrl, size = "md", className }: { name: string; photoUrl?: string | null; size?: "sm" | "md" | "lg"; className?: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const dims = size === "sm" ? "size-7 text-[0.625rem]" : size === "lg" ? "size-14 text-lg" : "size-8 text-[0.6875rem]";
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt="" loading="lazy" className={cn("shrink-0 rounded-full object-cover ring-1 ring-border", dims, className)} />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-tone/15 font-semibold text-tone ring-1 ring-tone/20 ring-inset",
        TONES[hash % TONES.length],
        dims,
        className
      )}
    >
      {initials || "?"}
    </span>
  );
}
