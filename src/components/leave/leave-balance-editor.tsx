"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setLeaveBalance } from "@/actions/leave";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Option = { id: string; label: string };

export function LeaveBalanceEditor({ staff, leaveTypes }: { staff: Option[]; leaveTypes: Option[] }) {
  const [isPending, startTransition] = useTransition();
  const [staffId, setStaffId] = useState("");
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [allocated, setAllocated] = useState("0");

  function handleSave() {
    if (!staffId || !leaveTypeId) {
      toast.error("Select a staff member and leave type.");
      return;
    }
    startTransition(async () => {
      const result = await setLeaveBalance({ staffId, leaveTypeId, allocated: Number(allocated) });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Saved.");
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-2">
        <Label>Staff Member</Label>
        <Select value={staffId} onValueChange={(v) => v && setStaffId(v)}>
          <SelectTrigger>
            <SelectValue placeholder="Select staff" />
          </SelectTrigger>
          <SelectContent>
            {staff.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex-1 space-y-2">
        <Label>Leave Type</Label>
        <Select value={leaveTypeId} onValueChange={(v) => v && setLeaveTypeId(v)}>
          <SelectTrigger>
            <SelectValue placeholder="Select leave type" />
          </SelectTrigger>
          <SelectContent>
            {leaveTypes.map((lt) => (
              <SelectItem key={lt.id} value={lt.id}>
                {lt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="w-28 space-y-2">
        <Label>Allocated</Label>
        <Input type="number" min={0} value={allocated} onChange={(e) => setAllocated(e.target.value)} />
      </div>
      <Button onClick={handleSave} disabled={isPending}>
        {isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
