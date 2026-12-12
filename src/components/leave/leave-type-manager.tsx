"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { upsertLeaveTypeSchema, type UpsertLeaveTypeFormInput, type UpsertLeaveTypeInput } from "@/lib/validations/leave";
import { upsertLeaveType } from "@/actions/leave";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Pencil } from "lucide-react";

export type LeaveTypeRow = {
  id: string;
  name: string;
  defaultAnnualQuota: number;
  isActive: boolean;
  isPaid: boolean;
};

function LeaveTypeFormDialog({ leaveType, trigger }: { leaveType?: LeaveTypeRow; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<UpsertLeaveTypeFormInput, unknown, UpsertLeaveTypeInput>({
    resolver: zodResolver(upsertLeaveTypeSchema),
    defaultValues: leaveType
      ? { id: leaveType.id, name: leaveType.name, defaultAnnualQuota: leaveType.defaultAnnualQuota, isActive: leaveType.isActive, isPaid: leaveType.isPaid }
      : { isActive: true, isPaid: true, defaultAnnualQuota: 0 },
  });

  function onSubmit(data: UpsertLeaveTypeInput) {
    startTransition(async () => {
      const result = await upsertLeaveType(data);
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        setOpen(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{leaveType ? "Edit Leave Type" : "New Leave Type"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input {...register("name")} />
            {errors.name ? <p className="text-sm text-destructive">{errors.name.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Default Annual Quota (days)</Label>
            <Input type="number" min={0} {...register("defaultAnnualQuota")} />
          </div>
          <div className="flex items-center gap-2">
            <Switch checked={watch("isActive")} onCheckedChange={(v) => setValue("isActive", v)} />
            <Label>Active</Label>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Switch checked={watch("isPaid")} onCheckedChange={(v) => setValue("isPaid", v)} />
              <Label>Paid leave</Label>
            </div>
            <p className="text-xs text-muted-foreground">Turn off for Leave Without Pay: approved days are then deducted from salary in Payroll.</p>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeaveTypeManager({ leaveTypes }: { leaveTypes: LeaveTypeRow[] }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <LeaveTypeFormDialog
          trigger={
            <Button size="sm">
              <Plus className="h-4 w-4" /> New Leave Type
            </Button>
          }
        />
      </div>
      <div className="surface overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Default Quota</TableHead>
              <TableHead>Pay</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Edit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {leaveTypes.map((lt) => (
              <TableRow key={lt.id}>
                <TableCell className="font-medium">{lt.name}</TableCell>
                <TableCell>{lt.defaultAnnualQuota} days</TableCell>
                <TableCell className={lt.isPaid ? "text-muted-foreground" : "font-medium text-amber"}>{lt.isPaid ? "Paid" : "Unpaid"}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={lt.isActive ? "border-transparent bg-emerald/10 text-emerald" : ""}>
                    {lt.isActive ? "Active" : "Inactive"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <LeaveTypeFormDialog
                    leaveType={lt}
                    trigger={
                      <Button size="icon-sm" variant="ghost">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    }
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
