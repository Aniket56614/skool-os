import { CalendarClock } from "lucide-react";
import { cn } from "@/lib/utils";

/** Slim notice for school leadership when the school's plan is about to lapse, or has lapsed to Basic. */
export function PlanNotice({ planLabel, isTrial, daysLeft }: { planLabel: string; isTrial: boolean; daysLeft: number }) {
  const lapsed = daysLeft <= 0;
  const what = isTrial ? `${planLabel} trial` : `${planLabel} plan`;
  const message = lapsed
    ? `Your ${what} has ended, so the school is on Basic features for now. Contact the platform administrator to renew.`
    : `Your ${what} ends ${daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`}. After that the school drops to Basic features until it is renewed.`;

  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex items-start gap-2.5 rounded-lg border bg-tone/5 px-3.5 py-2.5 text-sm print:hidden",
        lapsed ? "tone-rose" : "tone-blue"
      )}
    >
      <CalendarClock className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
      <p>{message}</p>
    </div>
  );
}
