import { Badge } from "@/components/ui/badge";

/** Past its target date and not yet complete — a warning, so amber rather than red. */
export function DelayedBadge() {
  return (
    <Badge variant="tone" className="tone-amber">
      Behind
    </Badge>
  );
}
