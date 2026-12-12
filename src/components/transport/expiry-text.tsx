import { cn } from "@/lib/utils";
import { expiryState } from "./fields";

export function ExpiryText({ date }: { date: Date | null }) {
  const s = expiryState(date);
  return (
    <span
      className={cn(
        s.tone === "expired" && "font-medium text-destructive",
        s.tone === "soon" && "font-medium text-amber",
        s.tone === "none" && "text-muted-foreground"
      )}
    >
      {s.label}
    </span>
  );
}
