"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteSchool } from "@/actions/platform";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Trash2 } from "lucide-react";

export function DeleteSchoolButton({ schoolId, schoolName }: { schoolId: string; schoolName: string }) {
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) setConfirmName("");
  }

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteSchool(schoolId, confirmName);
      if (result.error) return void toast.error(result.error);
      if (result.pending) toast.success(result.pending);
      else toast.success(`${schoolName} will be permanently deleted in 30 days. You can cancel until then.`);
      setOpen(false);
      setConfirmName("");
    });
  }

  return (
    <>
      <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" /> Delete
      </Button>

      <AlertDialog open={open} onOpenChange={handleOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {schoolName}?</AlertDialogTitle>
            <AlertDialogDescription>
              The school and all of its data — users, staff, students, guardians, attendance, fees, exams, timetable,
              transport, messages and audit history — will be permanently deleted in 30 days. Until then you can
              export its data or cancel the deletion from the school&apos;s page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`confirm-${schoolId}`}>
              Type <span className="font-semibold">{schoolName}</span> to confirm
            </Label>
            <Input
              id={`confirm-${schoolId}`}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              autoComplete="off"
              disabled={isPending}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isPending || confirmName.trim() !== schoolName}
            >
              {isPending ? "Scheduling…" : "Schedule deletion"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
