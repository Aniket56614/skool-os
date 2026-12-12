"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { markStudentAttendance } from "@/actions/attendance";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AttendanceRoster, type AttendanceStatus } from "./attendance-roster";

type Student = { id: string; name: string; rollNumber: string | null };

export function MarkStudentAttendanceForm({
  sectionId,
  date,
  students,
  existing,
  saved,
  canEdit,
}: {
  sectionId: string;
  date: string;
  students: Student[];
  existing: Record<string, AttendanceStatus>;
  /** The register for this class and date has already been saved. */
  saved: boolean;
  /** Whether the viewer may change a saved register (teachers lose this when the admin revokes edits). */
  canEdit: boolean;
}) {
  const savedStatuses = () => {
    const initial: Record<string, AttendanceStatus> = {};
    for (const s of students) initial[s.id] = existing[s.id] ?? "ABSENT";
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
    for (const s of students) next[s.id] = "PRESENT";
    setStatuses(next);
  }

  function handleSubmit() {
    startTransition(async () => {
      const result = await markStudentAttendance({
        sectionId,
        date: new Date(date),
        entries: students.map((s) => ({ studentId: s.id, status: statuses[s.id] })),
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Attendance saved.");
        setEditing(false);
      }
    });
  }

  if (students.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No students in this section.</p>;
  }

  return (
    <AttendanceRoster
      people={students.map((s) => ({ id: s.id, name: s.name, tag: s.rollNumber }))}
      statuses={statuses}
      onChange={(id, status) => setStatuses((prev) => ({ ...prev, [id]: status }))}
      onMarkAllPresent={markAllPresent}
      onSave={handleSubmit}
      isPending={isPending}
      noun="students"
      readOnly={!editing}
      readOnlyNote={
        canEdit ? "Saved" : "Saved · only your school admin can change it"
      }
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
