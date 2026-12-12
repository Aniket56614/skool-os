"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import type { LeaveRequestStatus } from "@prisma/client";
import { cancelLeaveRequest } from "@/actions/leave";
import { cancelStudentLeaveRequest } from "@/actions/student-leave";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { AttachmentUploader, type AttachmentItem } from "@/components/shared/attachment-uploader";
import { CalendarRange, ChevronDown, MessageSquareText, Paperclip } from "lucide-react";

export type LeaveRequestListItem = {
  id: string;
  /** Leave type for staff ("Casual Leave"), child's name for parents. */
  title: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveRequestStatus;
  reviewComment: string | null;
  attachments: AttachmentItem[];
};

const dayFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });
const shortFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const longFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function rangeLabel(start: string, end: string) {
  if (start === end) return longFmt.format(new Date(start));
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${(sameYear ? shortFmt : longFmt).format(new Date(start))} – ${longFmt.format(new Date(end))}`;
}

/**
 * Someone's own leave requests (staff for themselves, parents for their
 * children) as a stacked list: a calendar tile for the start date, the
 * request summary, and — while pending — a cancel action. Reason, reviewer
 * note and attachments sit behind a per-row disclosure.
 */
export function LeaveRequestList({
  kind,
  requests,
  emptyAction,
}: {
  kind: "staff" | "student";
  requests: LeaveRequestListItem[];
  /** Shown in the empty state — usually the apply dialog. */
  emptyAction?: ReactNode;
}) {
  const [isPending, startTransition] = useTransition();
  const [actingId, setActingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  function handleCancel(id: string) {
    setActingId(id);
    startTransition(async () => {
      const cancel = kind === "staff" ? cancelLeaveRequest : cancelStudentLeaveRequest;
      const result = await cancel({ id });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Cancelled.");
      setActingId(null);
    });
  }

  if (requests.length === 0) {
    return (
      <EmptyState
        icon={CalendarRange}
        bordered={false}
        title="No leave requests yet"
        description={kind === "staff" ? "Requests you apply for will show up here with their status." : "Requests you make for your children will show up here."}
        action={emptyAction}
      />
    );
  }

  return (
    <ul className="divide-y">
      {requests.map((r) => {
        const open = openId === r.id;
        const muted = r.status === "CANCELLED" || r.status === "REJECTED";
        const start = new Date(r.startDate);
        return (
          <li key={r.id} className="px-4 py-3.5 sm:px-5">
            <div className="flex items-start gap-3.5">
              <div
                aria-hidden
                className={cn(
                  "flex w-11 shrink-0 flex-col items-center overflow-hidden rounded-lg border bg-surface-raised text-center",
                  muted && "opacity-60"
                )}
              >
                <span className="w-full bg-muted/70 py-0.5 text-[0.625rem] font-medium tracking-wide text-muted-foreground uppercase">
                  {monthFmt.format(start)}
                </span>
                <span className="text-metric py-1.5 text-lg text-foreground">{dayFmt.format(start)}</span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={cn("font-medium", muted ? "text-muted-foreground" : "text-foreground")}>{r.title}</span>
                  <StatusBadge status={r.status} />
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {rangeLabel(r.startDate, r.endDate)}
                  <span className="text-subtle-foreground">
                    {" "}
                    · {r.days} day{r.days === 1 ? "" : "s"}
                  </span>
                </p>
                {!open ? <p className="mt-1 line-clamp-1 text-sm text-subtle-foreground">{r.reason}</p> : null}

                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : r.id)}
                  aria-expanded={open}
                  className="mt-1.5 inline-flex items-center gap-1 rounded text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {open ? "Hide details" : "Details"}
                  {r.attachments.length > 0 ? (
                    <span className="inline-flex items-center gap-0.5 text-subtle-foreground">
                      · <Paperclip className="size-3" /> {r.attachments.length}
                    </span>
                  ) : null}
                  {r.reviewComment ? <MessageSquareText className="size-3 text-subtle-foreground" /> : null}
                  <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} />
                </button>

                {open ? (
                  <div className="mt-3 space-y-3 rounded-lg border bg-muted/30 p-3">
                    <div>
                      <p className="text-label mb-1">Reason</p>
                      <p className="text-sm text-pretty whitespace-pre-line text-foreground">{r.reason}</p>
                    </div>
                    {r.reviewComment ? (
                      <div>
                        <p className="text-label mb-1">Reviewer note</p>
                        <p className="text-sm text-pretty text-muted-foreground">{r.reviewComment}</p>
                      </div>
                    ) : null}
                    <div>
                      <p className="text-label mb-1.5">Attachments</p>
                      <AttachmentUploader
                        ownerType={kind === "staff" ? "leaveRequest" : "studentLeaveRequest"}
                        ownerId={r.id}
                        attachments={r.attachments}
                        canManage={r.status === "PENDING"}
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              {r.status === "PENDING" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-muted-foreground hover:text-rose"
                  disabled={isPending && actingId === r.id}
                  onClick={() => handleCancel(r.id)}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
