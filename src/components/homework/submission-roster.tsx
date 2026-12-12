"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckCheck, ChevronRight, FileText, MessageSquareText, Paperclip, RotateCcw, Users } from "lucide-react";
import { markAllSubmitted, reviewSubmission, setStudentSubmission } from "@/actions/homework";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import type { AttachmentItem } from "@/components/shared/attachment-uploader";
import type { SubmissionStatus } from "@/lib/homework";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

export type RosterRow = {
  studentId: string;
  name: string;
  rollNumber: string | null;
  status: SubmissionStatus;
  /** Pre-formatted submission time, or null when not submitted. */
  submittedLabel: string | null;
  notes: string | null;
  attachments: AttachmentItem[];
  grade: string | null;
  feedback: string | null;
  reviewed: boolean;
};

type Filter = "ALL" | SubmissionStatus | "TO_REVIEW";

const LABEL: Record<SubmissionStatus, string> = { PENDING: "Pending", SUBMITTED: "On time", LATE: "Late" };
const TONE: Record<SubmissionStatus, Tone> = { PENDING: "neutral", SUBMITTED: "emerald", LATE: "amber" };

function matches(row: RosterRow, filter: Filter) {
  if (filter === "ALL") return true;
  if (filter === "TO_REVIEW") return row.status !== "PENDING" && !row.reviewed;
  return row.status === filter;
}

/**
 * Staff view of a homework: `intro` (instructions and files) and the student
 * list on the left, a sticky progress card on the right whose rows double as
 * the list's filter. `canMark` lets staff hand in, undo and review on a
 * student's behalf — the teacher who assigned it, or school leadership.
 */
export function SubmissionWorkspace({
  homeworkId,
  sectionLabel,
  rows,
  canMark = false,
  intro,
}: {
  homeworkId: string;
  sectionLabel: string;
  rows: RosterRow[];
  canMark?: boolean;
  intro: React.ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const [reviewing, setReviewing] = useState<RosterRow | null>(null);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { ALL: rows.length, PENDING: 0, SUBMITTED: 0, LATE: 0, TO_REVIEW: 0 };
    for (const r of rows) {
      c[r.status]++;
      if (matches(r, "TO_REVIEW")) c.TO_REVIEW++;
    }
    return c;
  }, [rows]);
  const visible = rows.filter((r) => matches(r, filter));

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">{intro}</div>

      <div className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <ProgressCard homeworkId={homeworkId} counts={counts} filter={filter} onFilter={setFilter} canMark={canMark} />
      </div>

      <Panel
        icon={Users}
        title="Students"
        description={filter === "ALL" ? `${sectionLabel} · ${rows.length}` : `${FILTER_LABEL[filter]} · ${visible.length} of ${rows.length}`}
        action={
          filter !== "ALL" ? (
            <Button size="sm" variant="ghost" onClick={() => setFilter("ALL")}>
              Show all
            </Button>
          ) : undefined
        }
        flush
        className="lg:col-start-1 lg:row-start-2"
      >
        {rows.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground sm:p-5">No active students in this section.</p>
        ) : visible.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">No students in this group.</p>
        ) : (
          <ul className="divide-y">
            {visible.map((r) => (
              <RosterItem key={r.studentId} homeworkId={homeworkId} row={r} canMark={canMark} onOpen={() => setReviewing(r)} />
            ))}
          </ul>
        )}
      </Panel>

      <SubmissionDialog homeworkId={homeworkId} row={reviewing} canReview={canMark} onClose={() => setReviewing(null)} />
    </div>
  );
}

const FILTER_LABEL: Record<Filter, string> = { ALL: "Everyone", PENDING: "Pending", SUBMITTED: "On time", LATE: "Late", TO_REVIEW: "To review" };

function ProgressCard({
  homeworkId,
  counts,
  filter,
  onFilter,
  canMark,
}: {
  homeworkId: string;
  counts: Record<Filter, number>;
  filter: Filter;
  onFilter: (f: Filter) => void;
  canMark: boolean;
}) {
  const [isMarkingAll, startMarkAll] = useTransition();
  const handedIn = counts.SUBMITTED + counts.LATE;
  const pct = counts.ALL ? Math.round((handedIn / counts.ALL) * 100) : 0;

  function handleMarkAll() {
    startMarkAll(async () => {
      const result = await markAllSubmitted(homeworkId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Updated.");
    });
  }

  const segments = [
    { key: "SUBMITTED" as const, tone: "emerald" as Tone },
    { key: "LATE" as const, tone: "amber" as Tone },
  ];
  const filters: { key: Filter; tone?: Tone }[] = [
    { key: "ALL" },
    { key: "SUBMITTED", tone: "emerald" },
    { key: "LATE", tone: "amber" },
    { key: "PENDING", tone: "neutral" },
    ...(canMark ? [{ key: "TO_REVIEW" as Filter, tone: "primary" as Tone }] : []),
  ];

  return (
    <section className="surface p-4 sm:p-5">
      <p className="text-label">Handed in</p>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className="text-metric text-3xl">{handedIn}</span>
        <span className="text-sm text-muted-foreground">/ {counts.ALL}</span>
        <span className="text-metric ml-auto text-sm text-subtle-foreground">{pct}%</span>
      </div>

      <div
        role="img"
        aria-label={`${counts.SUBMITTED} on time, ${counts.LATE} late, ${counts.PENDING} pending`}
        className="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
      >
        {segments
          .filter((s) => counts[s.key] > 0)
          .map((s) => (
            <span key={s.key} className={cn("h-full bg-tone first:rounded-l-full last:rounded-r-full", toneClass(s.tone))} style={{ width: `${(counts[s.key] / (counts.ALL || 1)) * 100}%` }} />
          ))}
      </div>

      <ul className="-mx-2 mt-4 space-y-0.5" aria-label="Filter students">
        {filters.map((f) => {
          const active = filter === f.key;
          return (
            <li key={f.key}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onFilter(f.key)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none",
                  active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  f.tone && toneClass(f.tone)
                )}
              >
                <span className={cn("size-2 shrink-0 rounded-full", f.tone ? "bg-tone" : "bg-transparent ring-1 ring-border-strong")} />
                {FILTER_LABEL[f.key]}
                <span className="text-metric ml-auto text-foreground tabular-nums">{counts[f.key]}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {canMark && counts.PENDING > 0 ? (
        <Button variant="outline" onClick={handleMarkAll} loading={isMarkingAll} className="mt-4 w-full">
          <CheckCheck /> Mark all {counts.PENDING} pending in
        </Button>
      ) : null}
    </section>
  );
}

function RosterItem({ homeworkId, row, canMark, onOpen }: { homeworkId: string; row: RosterRow; canMark: boolean; onOpen: () => void }) {
  const submitted = row.status !== "PENDING";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap sm:px-5">
      <StudentCell row={row} onOpen={submitted ? onOpen : undefined}>
        <span className="flex items-center gap-1.5 truncate text-xs text-subtle-foreground">
          <span className="truncate">
            {row.rollNumber ? `Roll ${row.rollNumber}` : "No roll no."}
            {row.submittedLabel ? ` · ${row.submittedLabel}` : null}
          </span>
          {row.attachments.length > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground">
              <Paperclip aria-hidden className="size-3" />
              {row.attachments.length}
            </span>
          ) : null}
          {row.notes ? <MessageSquareText aria-label="Has a note" className="size-3 shrink-0 text-muted-foreground" /> : null}
        </span>
      </StudentCell>

      <div className="flex shrink-0 items-center justify-end gap-2 sm:w-28">
        {row.grade ? <span className="text-metric max-w-12 truncate text-sm text-primary">{row.grade}</span> : null}
        <StatusBadge status={row.status} label={LABEL[row.status]} tone={TONE[row.status]} />
      </div>

      {canMark ? (
        <div className="ml-11 flex basis-full items-center gap-1.5 sm:ml-0 sm:w-[8.5rem] sm:basis-auto sm:justify-end">
          {submitted ? (
            <>
              <Button size="sm" variant={row.reviewed ? "ghost" : "outline"} onClick={onOpen} className="flex-1 sm:flex-none">
                {row.reviewed ? "Feedback" : "Review"}
              </Button>
              <MarkButton homeworkId={homeworkId} row={row} />
            </>
          ) : (
            <MarkButton homeworkId={homeworkId} row={row} />
          )}
        </div>
      ) : null}
    </li>
  );
}

function MarkButton({ homeworkId, row }: { homeworkId: string; row: RosterRow }) {
  const [isPending, startTransition] = useTransition();
  const submitted = row.status !== "PENDING";

  function handleClick() {
    startTransition(async () => {
      const result = await setStudentSubmission({ homeworkId, studentId: row.studentId, submitted: !submitted });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Updated.");
    });
  }

  if (submitted) {
    return (
      <Button size="icon-sm" variant="ghost" onClick={handleClick} loading={isPending} aria-label={`Undo hand-in for ${row.name}`} title="Undo hand-in" className="shrink-0">
        <RotateCcw />
      </Button>
    );
  }
  return (
    <Button size="sm" variant="outline" onClick={handleClick} loading={isPending} aria-label={`Mark ${row.name} as handed in`} className="flex-1 sm:w-full sm:flex-none">
      Mark in
    </Button>
  );
}

/** Name + meta; a button that opens the student's work once there is some to see. */
function StudentCell({ row, onOpen, children }: { row: RosterRow; onOpen?: () => void; children: React.ReactNode }) {
  const body = (
    <>
      <PersonAvatar name={row.name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{row.name}</span>
        {children}
      </span>
    </>
  );
  if (!onOpen) return <div className="flex min-w-0 flex-1 items-center gap-3">{body}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${row.name}'s submission`}
      className="group -my-1 -ml-1.5 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 pl-1.5 text-left transition-colors hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      {body}
      <ChevronRight aria-hidden className="mr-1 size-4 shrink-0 text-subtle-foreground opacity-0 transition-opacity group-hover:opacity-100 max-sm:hidden" />
    </button>
  );
}

function SubmissionDialog({ homeworkId, row, canReview, onClose }: { homeworkId: string; row: RosterRow | null; canReview: boolean; onClose: () => void }) {
  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {row ? <SubmissionDetail key={row.studentId} homeworkId={homeworkId} row={row} canReview={canReview} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

/** What the student handed in: their note, image previews, then other files. */
function SubmittedWork({ row }: { row: RosterRow }) {
  const images = row.attachments.filter((a) => IMAGE_EXT.test(a.fileName));
  const others = row.attachments.filter((a) => !IMAGE_EXT.test(a.fileName));

  if (!row.notes && row.attachments.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
        Handed in without a note or files.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {row.notes ? (
        <div className="space-y-1.5">
          <p className="text-label">Their note</p>
          <blockquote className="rounded-lg border-l-2 border-border-strong bg-muted/30 px-3 py-2 text-sm whitespace-pre-wrap text-muted-foreground">
            {row.notes}
          </blockquote>
        </div>
      ) : null}
      {row.attachments.length > 0 ? (
        <div className="space-y-2">
          <p className="text-label">Their files · {row.attachments.length}</p>
          {images.length > 0 ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {images.map((a) => (
                <li key={a.id}>
                  <a href={a.fileUrl} target="_blank" rel="noreferrer" title={a.fileName} className="group block overflow-hidden rounded-lg border bg-muted/30">
                    {/* eslint-disable-next-line @next/next/no-img-element -- user uploads served from the upload CDN */}
                    <img src={a.fileUrl} alt={a.fileName} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {others.length > 0 ? (
            <ul className="space-y-1.5">
              {others.map((a) => (
                <li key={a.id}>
                  <a
                    href={a.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 items-center gap-2 rounded-md border px-3 py-2 text-sm text-primary transition-colors hover:bg-accent/40"
                  >
                    <FileText className="size-3.5 shrink-0" />
                    <span className="truncate">{a.fileName}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SubmissionDetail({ homeworkId, row, canReview, onDone }: { homeworkId: string; row: RosterRow; canReview: boolean; onDone: () => void }) {
  const [grade, setGrade] = useState(row.grade ?? "");
  const [feedback, setFeedback] = useState(row.feedback ?? "");
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    startTransition(async () => {
      const result = await reviewSubmission({ homeworkId, studentId: row.studentId, grade, feedback });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Feedback saved.");
      onDone();
    });
  }

  return (
    <>
      <DialogHeader>
        <div className="flex items-center gap-3 pr-6">
          <PersonAvatar name={row.name} />
          <div className="min-w-0">
            <DialogTitle className="truncate">{row.name}</DialogTitle>
            <DialogDescription>
              {row.rollNumber ? `Roll ${row.rollNumber} · ` : ""}Handed in {row.submittedLabel}
            </DialogDescription>
          </div>
          <StatusBadge status={row.status} label={LABEL[row.status]} tone={TONE[row.status]} className="ml-auto shrink-0" />
        </div>
      </DialogHeader>

      <SubmittedWork row={row} />

      {canReview ? (
        <div className="space-y-4 border-t pt-4">
          <div className="space-y-2">
            <Label htmlFor="review-grade">
              Mark <span className="font-normal text-subtle-foreground">(optional — e.g. 8/10, A, ✓)</span>
            </Label>
            <Input id="review-grade" value={grade} maxLength={20} onChange={(e) => setGrade(e.target.value)} className="sm:w-40" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="review-feedback">Comment</Label>
            <Textarea id="review-feedback" rows={4} maxLength={1000} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What went well, what to work on" />
            {row.reviewed ? null : <p className="text-xs text-subtle-foreground">The student and their guardians are notified when you save.</p>}
          </div>
        </div>
      ) : row.reviewed ? (
        <div className="space-y-1.5 border-t pt-4">
          <p className="text-label">
            Feedback{row.grade ? <span className="text-metric ml-2 text-primary normal-case">{row.grade}</span> : null}
          </p>
          {row.feedback ? <p className="text-sm whitespace-pre-wrap text-muted-foreground">{row.feedback}</p> : null}
        </div>
      ) : null}

      <DialogFooter>
        <Button variant="ghost" onClick={onDone}>
          {canReview ? "Cancel" : "Close"}
        </Button>
        {canReview ? (
          <Button onClick={handleSave} loading={isPending} disabled={!grade.trim() && !feedback.trim()}>
            Save feedback
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );
}
