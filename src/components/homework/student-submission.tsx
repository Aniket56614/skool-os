"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, MessageSquareText } from "lucide-react";
import { submitHomework } from "@/actions/homework";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/shared/status-badge";
import { AttachmentUploader, type AttachmentItem } from "@/components/shared/attachment-uploader";
import { PendingAttachmentsField } from "@/components/leave/pending-attachments-field";
import type { PendingAttachment } from "@/lib/validations/attachment";
import type { SubmissionStatus } from "@/lib/homework";

export type SubmissionView = {
  id: string | null;
  status: SubmissionStatus;
  submittedLabel: string | null;
  notes: string | null;
  attachments: AttachmentItem[];
  grade: string | null;
  feedback: string | null;
  reviewed: boolean;
};

/**
 * The student's side of a homework: hand in with an optional note and files,
 * then see the hand-in, add more files until it's reviewed, and read feedback.
 */
export function StudentSubmission({ homeworkId, submission }: { homeworkId: string; submission: SubmissionView }) {
  const [notes, setNotes] = useState(submission.notes ?? "");
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [isPending, startTransition] = useTransition();

  function handIn() {
    startTransition(async () => {
      const result = await submitHomework({ homeworkId, notes: notes.trim() || undefined, attachments: files });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Handed in.");
        setFiles([]);
      }
    });
  }

  if (submission.status === "PENDING") {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="hw-note">
            Note for your teacher <span className="font-normal text-subtle-foreground">(optional)</span>
          </Label>
          <Textarea id="hw-note" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything they should know?" />
        </div>
        <PendingAttachmentsField files={files} onChange={setFiles} />
        <Button onClick={handIn} loading={isPending} className="w-full">
          <CheckCircle2 /> Hand in
        </Button>
        <p className="text-xs text-subtle-foreground">Handed in on paper? You can still mark it here so it counts.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Handed in {submission.submittedLabel}</p>
        <StatusBadge
          status={submission.status}
          label={submission.status === "LATE" ? "Late" : "On time"}
          tone={submission.status === "LATE" ? "amber" : "emerald"}
        />
      </div>

      {submission.notes ? (
        <blockquote className="rounded-lg border-l-2 border-border-strong bg-muted/30 px-3 py-2 text-sm whitespace-pre-wrap text-muted-foreground">
          {submission.notes}
        </blockquote>
      ) : null}

      {submission.id && (submission.attachments.length > 0 || !submission.reviewed) ? (
        <div className="space-y-2">
          <p className="text-label">Your files</p>
          <AttachmentUploader
            ownerType="homeworkSubmission"
            ownerId={submission.id}
            canManage={!submission.reviewed}
            attachments={submission.attachments}
          />
        </div>
      ) : null}

      {submission.reviewed ? <Feedback grade={submission.grade} feedback={submission.feedback} /> : null}
    </div>
  );
}

export function Feedback({ grade, feedback }: { grade: string | null; feedback: string | null }) {
  return (
    <div className="tone-primary space-y-1.5 rounded-lg border border-tone/25 bg-tone/6 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <MessageSquareText aria-hidden className="size-3.5 text-tone" /> Teacher feedback
        </p>
        {grade ? <span className="text-metric text-base text-tone">{grade}</span> : null}
      </div>
      {feedback ? <p className="text-sm whitespace-pre-wrap text-muted-foreground">{feedback}</p> : null}
    </div>
  );
}
