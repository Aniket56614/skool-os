"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { submitLeaveRequestSchema, type SubmitLeaveRequestFormInput, type SubmitLeaveRequestInput } from "@/lib/validations/leave";
import { submitLeaveRequest } from "@/actions/leave";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { PendingAttachmentsField } from "./pending-attachments-field";
import type { PendingAttachment } from "@/lib/validations/attachment";

type LeaveTypeOption = { id: string; name: string };

export function LeaveRequestDialog({ leaveTypes }: { leaveTypes: LeaveTypeOption[] }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<SubmitLeaveRequestFormInput, unknown, SubmitLeaveRequestInput>({
    resolver: zodResolver(submitLeaveRequestSchema),
  });

  function onSubmit(data: SubmitLeaveRequestInput) {
    startTransition(async () => {
      const result = await submitLeaveRequest({ ...data, attachments: files });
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
        <Button size="sm">
          <Plus className="h-4 w-4" /> Apply for Leave
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Apply for Leave</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label>Leave Type</Label>
            <Select onValueChange={(v) => v && setValue("leaveTypeId", v)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select leave type" />
              </SelectTrigger>
              <SelectContent>
                {leaveTypes.map((lt) => (
                  <SelectItem key={lt.id} value={lt.id}>
                    {lt.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.leaveTypeId ? <p className="text-sm text-destructive">{errors.leaveTypeId.message}</p> : null}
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
