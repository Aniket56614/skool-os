"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { deleteExam, updateExamStatus } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { examStatusValues, type ExamStatusValue } from "@/lib/validations/exam";
import { cn } from "@/lib/utils";
import { ArrowRight, Check, Pencil, Trash2 } from "lucide-react";

const STAGE: Record<ExamStatusValue, { label: string; hint: string }> = {
  DRAFT: { label: "Draft", hint: "Build the date sheet. Only staff can see it." },
  SCHEDULED: { label: "Scheduled", hint: "Families can see the date sheet." },
  ONGOING: { label: "Ongoing", hint: "Papers are being written and marked." },
  COMPLETED: { label: "Results out", hint: "Report cards are visible to families." },
};

const NEXT: Partial<Record<ExamStatusValue, { action: string; confirm: string }>> = {
  DRAFT: {
    action: "Publish date sheet",
    confirm: "Guardians of every student in each class on the date sheet are notified of their papers. The exam then shows as Scheduled.",
  },
  SCHEDULED: { action: "Start exam", confirm: "Marks the exam as under way." },
  ONGOING: {
    action: "Publish results",
    confirm: "Report cards become visible to students and parents. The date sheet is locked and teachers can no longer change marks — only exam admins can.",
  },
};

/** Four-step track of the exam's stage, with the one action that moves it on. */
export function ExamStatusControl({
  examId,
  currentStatus,
  canManage,
  missingMarks = 0,
}: {
  examId: string;
  currentStatus: ExamStatusValue;
  canManage: boolean;
  /** Marks still to enter across the exam — warned about before publishing results. */
  missingMarks?: number;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const currentIndex = examStatusValues.indexOf(currentStatus);
  const nextStatus: ExamStatusValue | undefined = examStatusValues[currentIndex + 1];
  const next = NEXT[currentStatus];

  function confirm() {
    if (!nextStatus) return;
    startTransition(async () => {
      const result = await updateExamStatus(examId, { status: nextStatus });
      if (result.error) toast.error(result.error);
      else toast.success(`${STAGE[nextStatus].label}.`);
      setConfirmOpen(false);
    });
  }

  return (
    <section className="surface flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center">
      <ol className="grid flex-1 grid-cols-4 gap-1.5" aria-label="Exam stage">
        {examStatusValues.map((s, i) => {
          const done = i < currentIndex;
          const current = i === currentIndex;
          return (
            <li key={s} aria-current={current ? "step" : undefined} className="min-w-0">
              <div className={cn("h-1 rounded-full", done || current ? "bg-primary" : "bg-muted")} />
              <p className={cn("mt-2 flex items-center gap-1 truncate text-[0.6875rem] sm:text-xs", current ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {done ? <Check aria-hidden className="size-3 shrink-0 text-primary max-sm:hidden" /> : null}
                {STAGE[s].label}
              </p>
              {current ? <p className="mt-0.5 hidden text-xs text-subtle-foreground sm:block">{STAGE[s].hint}</p> : null}
            </li>
          );
        })}
      </ol>

      {canManage && next ? (
        <Button onClick={() => setConfirmOpen(true)} className="shrink-0 max-lg:w-full">
          {next.action} <ArrowRight />
        </Button>
      ) : null}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{next?.action}?</AlertDialogTitle>
            <AlertDialogDescription>
              {next?.confirm}
              {nextStatus === "COMPLETED" && missingMarks > 0 ? (
                <span className="mt-2 block font-medium text-amber">
                  {missingMarks} mark{missingMarks === 1 ? " is" : "s are"} still not entered — those students will show as failed.
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm} disabled={isPending}>
              {isPending ? "Saving…" : next?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** Edit and delete for the exam itself. Delete is only offered while no marks exist. */
export function ExamHeaderActions({ examId, examName, canDelete }: { examId: string; examName: string; canDelete: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function remove() {
    startTransition(async () => {
      const result = await deleteExam(examId);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Exam deleted.");
      router.push("/exams");
      router.refresh();
    });
  }

  return (
    <div className="flex gap-2">
      <Button asChild size="sm" variant="outline">
        <Link href={`/exams/${examId}/edit`}>
          <Pencil /> Edit
        </Link>
      </Button>
      {canDelete ? (
        <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => setOpen(true)}>
          <Trash2 /> Delete
        </Button>
      ) : null}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {examName}?</AlertDialogTitle>
            <AlertDialogDescription>The exam and its whole date sheet are removed. No marks have been entered yet, so no results are lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} disabled={isPending}>
              {isPending ? "Deleting…" : "Delete exam"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
