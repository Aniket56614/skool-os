import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

/**
 * One semantic badge for every status enum in the app. Colors follow meaning,
 * not module: green = healthy/done, amber = needs attention, red = problem,
 * blue/violet = in progress/informational, neutral = inactive/archived.
 */
const STATUS_TONES: Record<string, Tone> = {
  // generic lifecycle
  ACTIVE: "emerald",
  INACTIVE: "neutral",
  PENDING: "amber",
  IN_PROGRESS: "blue",
  SUBMITTED: "violet",
  REVIEWED: "cyan",
  APPROVED: "emerald",
  REJECTED: "rose",
  CANCELLED: "neutral",
  DONE: "emerald",
  COMPLETED: "emerald",
  OPEN: "amber",
  RESOLVED: "emerald",
  DRAFT: "neutral",
  SCHEDULED: "blue",
  ONGOING: "violet",
  // students / staff
  TRANSFERRED: "amber",
  GRADUATED: "blue",
  LEFT: "rose",
  RESIGNED: "neutral",
  TERMINATED: "rose",
  // attendance
  PRESENT: "emerald",
  ABSENT: "rose",
  LATE: "amber",
  HALF_DAY: "cyan",
  LEAVE: "violet",
  // fees
  PAID: "emerald",
  PARTIAL: "blue",
  OVERDUE: "rose",
  WAIVED: "neutral",
  SUCCESS: "emerald",
  PARTIALLY_REFUNDED: "amber",
  REFUNDED: "neutral",
  FAILED: "rose",
  // priorities / severities
  LOW: "neutral",
  MEDIUM: "blue",
  NORMAL: "blue",
  HIGH: "amber",
  URGENT: "rose",
  INFO: "cyan",
  WARNING: "amber",
  CRITICAL: "rose",
  // vehicles
  MAINTENANCE: "amber",
  RETIRED: "neutral",
  // lesson plans
  CHANGES_REQUESTED: "amber",
  // parent-teacher meetings
  BOOKED: "blue",
  ATTENDED: "emerald",
  NO_SHOW: "rose",
  // year-end promotion
  PROMOTED: "emerald",
  DETAINED: "amber",
  // conduct
  CONCERN: "amber",
  MERIT: "emerald",
};

export function statusTone(status: string): Tone {
  return STATUS_TONES[status.toUpperCase()] ?? "neutral";
}

export function humanizeStatus(status: string) {
  const s = status.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function StatusBadge({
  status,
  label,
  tone,
  dot = true,
  className,
}: {
  status: string;
  /** Overrides the auto-humanized label. */
  label?: string;
  /** Overrides the status→tone mapping. */
  tone?: Tone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <Badge variant="tone" className={cn(toneClass(tone ?? statusTone(status)), className)}>
      {dot ? <span aria-hidden className="size-1.5 rounded-full bg-tone" /> : null}
      {label ?? humanizeStatus(status)}
    </Badge>
  );
}
