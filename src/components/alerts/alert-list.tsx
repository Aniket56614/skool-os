import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, CircleCheck } from "lucide-react";
import { formatDistance, formatDistanceToNow } from "date-fns";
import type { Alert, AlertType } from "@prisma/client";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { ResolveAlertButton } from "@/components/alerts/alert-buttons";

export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  LOW_ATTENDANCE: "Low attendance",
  REPEATED_ABSENCE: "Repeated absence",
  FEE_OVERDUE: "Fee overdue",
  TASK_OVERDUE: "Task overdue",
  SYLLABUS_BEHIND: "Syllabus behind",
  EXAM_DROP: "Exam drop",
  BEHAVIOUR_CONCERN: "Behaviour concern",
};

/**
 * One area of the alerts page (attendance, fees…): the rule that raises its
 * alerts, then its open alerts, critical first. Long lists collapse to the
 * first few with a "Show all" link so one noisy area can't bury the others.
 */
export function AlertSection({
  id,
  title,
  icon,
  rule,
  alerts,
  canManage,
  expanded,
  limit = 6,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  rule: string;
  alerts: Alert[];
  canManage: boolean;
  expanded: boolean;
  limit?: number;
}) {
  const critical = alerts.filter((a) => a.severity === "CRITICAL").length;
  const visible = expanded ? alerts : alerts.slice(0, limit);
  const hidden = alerts.length - visible.length;

  return (
    <div id={id} className="scroll-mt-24">
    <Panel
      title={title}
      description={rule}
      icon={icon}
      flush
      action={
        alerts.length === 0 ? null : (
          <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
            {critical > 0 ? <StatusBadge status="CRITICAL" label={`${critical} critical`} /> : null}
            <span className="max-sm:hidden">{alerts.length} open</span>
          </span>
        )
      }
    >
      {alerts.length === 0 ? (
        <p className="tone-emerald flex items-center gap-2 px-4 py-4 text-[0.8125rem] text-muted-foreground sm:px-5">
          <CircleCheck className="size-4 shrink-0 text-tone" strokeWidth={1.9} />
          Nothing open here — all clear.
        </p>
      ) : (
        <>
          <ul className="divide-y">
            {visible.map((a) => (
              <AlertRow key={a.id} alert={a} canManage={canManage} />
            ))}
          </ul>
          {alerts.length > limit ? (
            <div className="border-t px-4 py-2.5 sm:px-5">
              <Link
                href={expanded ? `/alerts#${id}` : `/alerts?expand=${id}#${id}`}
                scroll={false}
                className="text-xs font-medium text-primary hover:underline"
              >
                {expanded ? "Show fewer" : `Show all ${alerts.length} (${hidden} more)`}
              </Link>
            </div>
          ) : null}
        </>
      )}
    </Panel>
    </div>
  );
}

function AlertRow({ alert: a, canManage }: { alert: Alert; canManage: boolean }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-medium">{ALERT_TYPE_LABELS[a.type]}</p>
          <StatusBadge status={a.severity} />
        </div>
        <p className="mt-1 text-[0.8125rem] text-pretty text-muted-foreground">{a.message}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle-foreground">
          <span>Raised {formatDistanceToNow(a.createdAt, { addSuffix: true })}</span>
          {a.reminderCount > 0 ? (
            <span>
              {a.reminderCount} reminder{a.reminderCount === 1 ? "" : "s"} sent
            </span>
          ) : null}
          {a.href ? (
            <Link href={a.href} className="group inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
              Open
              <ArrowUpRight className="size-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          ) : null}
        </div>
      </div>
      {canManage ? (
        <div className="shrink-0">
          <ResolveAlertButton alertId={a.id} />
        </div>
      ) : null}
    </li>
  );
}

/** Recently resolved alerts, newest first — a quiet log, not a to-do list. */
export function ResolvedList({ alerts }: { alerts: Alert[] }) {
  if (alerts.length === 0) {
    return <p className="px-4 py-4 text-[0.8125rem] text-muted-foreground sm:px-5">Nothing resolved yet.</p>;
  }
  return (
    <ul className="divide-y">
      {alerts.map((a) => (
        <li key={a.id} className="tone-emerald flex items-start gap-3 px-4 py-3 sm:px-5">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-tone" strokeWidth={1.9} />
          <div className="min-w-0 flex-1">
            <p className="text-[0.8125rem] font-medium text-muted-foreground">{ALERT_TYPE_LABELS[a.type]}</p>
            <p className="mt-0.5 text-[0.8125rem] text-pretty text-subtle-foreground">{a.message}</p>
            {a.resolvedAt ? (
              <p className="mt-1 text-xs text-subtle-foreground">
                Resolved {formatDistanceToNow(a.resolvedAt, { addSuffix: true })} · open for{" "}
                {formatDistance(a.createdAt, a.resolvedAt)}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
