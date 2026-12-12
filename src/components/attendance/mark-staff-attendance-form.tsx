"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { markStaffAttendance } from "@/actions/attendance";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AttendanceRoster, type AttendanceStatus } from "./attendance-roster";

type StaffMember = { id: string; name: string; designation: string };

export function MarkStaffAttendanceForm({
  date,
  staff,
  existing,
  saved,
  canEdit,
}: {
  date: string;
  staff: StaffMember[];
  existing: Record<string, AttendanceStatus>;
  /** The staff register for this date has already been saved. */
  saved: boolean;
  /** Whether the viewer may change a saved register (school admin only). */
  canEdit: boolean;
}) {
  const savedStatuses = () => {
    const initial: Record<string, AttendanceStatus> = {};
    for (const s of staff) initial[s.id] = existing[s.id] ?? "ABSENT";
    return initial;
  };
  const [statuses, setStatuses] = useState<Record<string, AttendanceStatus>>(savedStatuses);
  const [editing, setEditing] = useState(!saved);
  const [isPending, startTransition] = useTransition();

  function cancelEdit() {
    setStatuses(savedStatuses());
    setEditing(false);
  }

  function markAllPresent() {
    const next: Record<string, AttendanceStatus> = {};
    for (const s of staff) next[s.id] = "PRESENT";
    setStatuses(next);
  }

  function handleSubmit() {
    startTransition(async () => {
      const result = await markStaffAttendance({
        date: new Date(date),
        entries: staff.map((s) => ({ staffId: s.id, status: statuses[s.id] })),
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Attendance saved.");
        setEditing(false);
      }
    });
  }

  if (staff.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No active staff members.</p>;
  }

  return (
    <AttendanceRoster
      people={staff.map((s) => ({ id: s.id, name: s.name, meta: s.designation }))}
      statuses={statuses}
      onChange={(id, status) => setStatuses((prev) => ({ ...prev, [id]: status }))}
      onMarkAllPresent={markAllPresent}
      onSave={handleSubmit}
      isPending={isPending}
      noun="staff"
      readOnly={!editing}
      readOnlyNote={canEdit ? "Saved" : "Saved · only the school admin can change it"}
      readOnlyAction={
        canEdit ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
        ) : null
      }
      onCancel={saved ? cancelEdit : undefined}
    />
  );
}
