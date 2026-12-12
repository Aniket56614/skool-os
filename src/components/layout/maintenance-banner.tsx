import { Wrench } from "lucide-react";
import { istDateTime } from "@/lib/ist";

/** Shown on every page while the school (or the whole platform) is read-only for maintenance. */
export function MaintenanceBanner({ until, message }: { until: string; message: string | null }) {
  return (
    <div role="status" className="tone-rose mb-4 flex items-start gap-2.5 rounded-lg border border-tone/30 bg-tone/5 px-3.5 py-2.5 text-sm print:hidden">
      <Wrench className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">Read-only for maintenance until {istDateTime(until)}</p>
        <p className="mt-0.5 text-muted-foreground">
          {message?.trim() || "You can look around, but changes can't be saved until maintenance ends."}
        </p>
      </div>
    </div>
  );
}
