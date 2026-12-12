"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { LeaveRequestStatus } from "@prisma/client";
import { reviewLeaveRequest } from "@/actions/leave";
import { reviewStudentLeaveRequest } from "@/actions/student-leave";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/shared/empty-state";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import type { AttachmentItem } from "@/components/shared/attachment-uploader";
import { CheckCircle2, XCircle, Inbox, Paperclip } from "lucide-react";

export type ReceivedLeaveItem = {
  id: string;
  personName: string;
  photoUrl: string | null;
  /** Login role for staff ("Teacher"), class-section for students ("5-A"). */
  tag: string;
  /** Designation + leave type for staff, guardian who applied for students. */
  subline: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveRequestStatus;
  reviewComment: string | null;
  reviewedAt: string | null;
  attachments: AttachmentItem[];
};

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (iso: string) => dateFmt.format(new Date(iso));

/**
 * Leave requests sent to the reviewer, as one card per request. Cards stack
 * cleanly on phones (no table, no sideways scroll); pending ones carry the
 * note + approve/reject controls, decided ones show the outcome.
 */
export function ReceivedLeaveList({
  kind,
  requests,
  emptyTitle,
}: {
  kind: "staff" | "student";
  requests: ReceivedLeaveItem[];
  emptyTitle: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [comments, setComments] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);

  function decide(id: string, decision: "APPROVED" | "REJECTED") {
    setActingId(id);
    startTransition(async () => {
      const review = kind === "staff" ? reviewLeaveRequest : reviewStudentLeaveRequest;
      const result = await review({ id, decision, reviewComment: comments[id] });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Updated.");
      setActingId(null);
    });
  }

  if (requests.length === 0) {
    return <EmptyState icon={Inbox} title={emptyTitle} description="Nothing here right now." />;
  }

  return (
    <ul className="divide-y">
      {requests.map((r) => {
        const busy = isPending && actingId === r.id;
        return (
          <li key={r.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:gap-6">
            <div className="flex min-w-0 flex-1 gap-3">
              <PersonAvatar name={r.personName} photoUrl={r.photoUrl} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-foreground">{r.personName}</span>
                  <Badge variant="secondary" className="font-normal">
                    {r.tag}
                  </Badge>
                  {r.status !== "PENDING" ? <StatusBadge status={r.status} /> : null}
                </div>
                <p className="text-xs text-subtle-foreground">{r.subline}</p>
                <p className="text-sm text-foreground">
                  {r.startDate === r.endDate ? fmt(r.startDate) : `${fmt(r.startDate)} – ${fmt(r.endDate)}`}
                  <span className="text-muted-foreground">
                    {" "}
                    · {r.days} day{r.days === 1 ? "" : "s"}
                  </span>
                </p>
                <p className="text-sm text-pretty text-muted-foreground">{r.reason}</p>
                {r.attachments.length > 0 ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                    {r.attachments.map((a) => (
                      <a
                        key={a.id}
                        href={a.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-w-0 items-center gap-1.5 text-xs text-primary hover:underline"
                      >
                        <Paperclip className="h-3 w-3 shrink-0" />
                        <span className="truncate">{a.fileName}</span>
                      </a>
                    ))}
                  </div>
                ) : null}
                {r.status !== "PENDING" && (r.reviewComment || r.reviewedAt) ? (
                  <p className="text-xs text-subtle-foreground">
                    {r.reviewedAt ? `Decided ${fmt(r.reviewedAt)}` : null}
                    {r.reviewComment ? `${r.reviewedAt ? " · " : ""}“${r.reviewComment}”` : null}
                  </p>
                ) : null}
              </div>
            </div>

            {r.status === "PENDING" ? (
              <div className="flex flex-col gap-2 lg:w-72 lg:shrink-0">
                <Textarea
                  rows={1}
                  placeholder="Optional note"
                  className="min-h-9 text-sm"
                  value={comments[r.id] ?? ""}
                  onChange={(e) => setComments((c) => ({ ...c, [r.id]: e.target.value }))}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-rose hover:text-rose"
                    disabled={busy}
                    onClick={() => decide(r.id, "REJECTED")}
                  >
                    <XCircle className="h-4 w-4" /> Reject
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => decide(r.id, "APPROVED")}>
                    <CheckCircle2 className="h-4 w-4" /> Approve
                  </Button>
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
