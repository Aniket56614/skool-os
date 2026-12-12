"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { upsertTimetableSlot, clearTimetableSlot } from "@/actions/timetable";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TeacherPicker, teachersFor, type StaffOption, type SubjectOption } from "@/components/timetable/teacher-picker";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Option = { id: string; label: string };
export type { StaffOption, SubjectOption };

export type SlotCell = {
  subjectId: string;
  subjectName: string;
  staffId: string;
  staffName: string;
  roomId: string | null;
  roomName: string | null;
};

export function TimetableSlotDialog({
  open,
  onOpenChange,
  sectionId,
  dayOfWeek,
  periodId,
  dayLabel,
  periodLabel,
  current,
  subjects,
  staff,
  rooms,
  plannedTeacher,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sectionId: string;
  dayOfWeek: number;
  periodId: string;
  dayLabel: string;
  periodLabel: string;
  current: SlotCell | null;
  subjects: SubjectOption[];
  staff: StaffOption[];
  rooms: Option[];
  /** Subject → teacher from the section's teaching plan, filled in when a subject is picked. */
  plannedTeacher?: Record<string, string>;
}) {
  const [isPending, startTransition] = useTransition();
  const [subjectId, setSubjectId] = useState(current?.subjectId ?? "");
  const [staffId, setStaffId] = useState(current?.staffId ?? "");
  const [roomId, setRoomId] = useState(current?.roomId ?? "");

  function handleSave() {
    if (!subjectId || !staffId) {
      toast.error("Select a subject and teacher.");
      return;
    }
    startTransition(async () => {
      const result = await upsertTimetableSlot({ sectionId, dayOfWeek, periodId, subjectId, staffId, roomId: roomId || undefined });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        onOpenChange(false);
      }
    });
  }

  function handleClear() {
    startTransition(async () => {
      const result = await clearTimetableSlot({ sectionId, dayOfWeek, periodId });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Cleared.");
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {dayLabel} · {periodLabel}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Subject</Label>
            <Select
              value={subjectId}
              onValueChange={(v) => {
                if (!v) return;
                setSubjectId(v);
                // The section's planned teacher for this subject, else keep a teacher who fits.
                const planned = plannedTeacher?.[v];
                if (planned) setStaffId(planned);
                else if (staffId && !teachersFor(v, staff).some((s) => s.id === staffId)) setStaffId("");
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select subject" />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="slot-teacher">Teacher</Label>
            <TeacherPicker id="slot-teacher" subjectId={subjectId || undefined} value={staffId} onChange={setStaffId} subjects={subjects} staff={staff} />
          </div>
          <div className="space-y-2">
            <Label>Room (optional)</Label>
            <Select value={roomId} onValueChange={(v) => setRoomId(v ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select room" />
              </SelectTrigger>
              <SelectContent>
                {rooms.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter className="sm:justify-between">
          {current ? (
            <Button type="button" variant="outline" disabled={isPending} onClick={handleClear}>
              Clear
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" disabled={isPending} onClick={handleSave}>
            {isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
