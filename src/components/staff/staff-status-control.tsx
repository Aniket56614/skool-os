"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateStaffStatus } from "@/actions/staff";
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

const STATUSES = ["ACTIVE", "RESIGNED", "TERMINATED"] as const;

export function StaffStatusControl({ staffId, currentStatus }: { staffId: string; currentStatus: string }) {
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function confirm() {
    if (!pendingStatus) return;
    startTransition(async () => {
      const result = await updateStaffStatus(staffId, { employmentStatus: pendingStatus });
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
              {s.replace("_", " ")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <AlertDialog open={!!pendingStatus} onOpenChange={(open) => !open && setPendingStatus(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change status to {pendingStatus?.replace("_", " ")}?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingStatus === "TERMINATED" || pendingStatus === "RESIGNED"
                ? "This will also deactivate their login access."
                : "This will update their employment record."}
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
