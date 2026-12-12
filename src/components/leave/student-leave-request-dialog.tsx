"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  submitStudentLeaveRequestSchema,
  type SubmitStudentLeaveRequestFormInput,
  type SubmitStudentLeaveRequestInput,
} from "@/lib/validations/leave";
import { submitStudentLeaveRequest } from "@/actions/student-leave";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { PendingAttachmentsField } from "./pending-attachments-field";
import type { PendingAttachment } from "@/lib/validations/attachment";

type ChildOption = { id: string; name: string };

export function StudentLeaveRequestDialog({ students }: { students: ChildOption[] }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const defaultStudentId = students.length === 1 ? students[0].id : undefined;
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<SubmitStudentLeaveRequestFormInput, unknown, SubmitStudentLeaveRequestInput>({
    resolver: zodResolver(submitStudentLeaveRequestSchema),
    defaultValues: { studentId: defaultStudentId },
  });

  function onSubmit(data: SubmitStudentLeaveRequestInput) {
    startTransition(async () => {
      const result = await submitStudentLeaveRequest({ ...data, attachments: files });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Leave request submitted.");
        reset();
        setFiles([]);
        setOpen(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={students.length === 0}>
          <Plus className="h-4 w-4" /> Apply for Leave
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Apply for Leave</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label>Child</Label>
            <Select defaultValue={defaultStudentId} onValueChange={(v) => v && setValue("studentId", v)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select child" />
              </SelectTrigger>
              <SelectContent>
                {students.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.studentId ? <p className="text-sm text-destructive">{errors.studentId.message}</p> : null}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Start Date</Label>
              <Input type="date" {...register("startDate")} />
              {errors.startDate ? <p className="text-sm text-destructive">{errors.startDate.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>End Date</Label>
              <Input type="date" {...register("endDate")} />
              {errors.endDate ? <p className="text-sm text-destructive">{errors.endDate.message}</p> : null}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Reason</Label>
            <Textarea rows={3} {...register("reason")} />
            {errors.reason ? <p className="text-sm text-destructive">{errors.reason.message}</p> : null}
          </div>
          <PendingAttachmentsField files={files} onChange={setFiles} />
          <DialogFooter>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Submitting…" : "Submit Request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
