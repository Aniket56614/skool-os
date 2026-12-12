"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateStudentStatus } from "@/actions/students";
import { humanizeStatus } from "@/components/shared/status-badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

const STATUSES = ["ACTIVE", "INACTIVE", "TRANSFERRED", "GRADUATED", "LEFT"] as const;

export function StudentStatusControl({ studentId, currentStatus }: { studentId: string; currentStatus: string }) {
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function confirm() {
    if (!pendingStatus) return;
    startTransition(async () => {
      const result = await updateStudentStatus(studentId, { status: pendingStatus });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Status updated.");
      setPendingStatus(null);
    });
  }

  return (
    <>
      <Select value={currentStatus} onValueChange={(v) => v !== currentStatus && setPendingStatus(v)}>
        <SelectTrigger className="w-44">
          <SelectValue>{(v: string) => humanizeStatus(v)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <AlertDialog open={!!pendingStatus} onOpenChange={(open) => !open && setPendingStatus(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change status to {pendingStatus}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will update the student&apos;s record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm} disabled={isPending}>
              {isPending ? "Saving…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
