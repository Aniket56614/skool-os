"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { PtmBookingStatus } from "@prisma/client";
import { markPtmAttendance } from "@/actions/ptm";
import { Button } from "@/components/ui/button";
import { Check, X } from "lucide-react";

/** Attended / didn't come toggles for one booking (tapping the active one undoes it). */
export function PtmAttendanceButtons({ bookingId, status, disabled }: { bookingId: string; status: PtmBookingStatus; disabled?: boolean }) {
  const [isPending, startTransition] = useTransition();
  function mark(next: PtmBookingStatus) {
    startTransition(async () => {
      const result = await markPtmAttendance(bookingId, status === next ? "BOOKED" : next);
      if (result.error) toast.error(result.error);
    });
  }
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <Button size="sm" variant={status === "ATTENDED" ? "default" : "outline"} disabled={disabled || isPending} onClick={() => mark("ATTENDED")} aria-pressed={status === "ATTENDED"}>
        <Check className="h-4 w-4" /> Came
      </Button>
      <Button
        size="sm"
        variant="outline"
        className={status === "NO_SHOW" ? "border-rose/60 bg-rose/10 text-rose" : undefined}
        disabled={disabled || isPending}
        onClick={() => mark("NO_SHOW")}
        aria-pressed={status === "NO_SHOW"}
      >
        <X className="h-4 w-4" /> Didn&apos;t come
      </Button>
    </div>
  );
}
