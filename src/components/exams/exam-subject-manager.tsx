"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { addExamSubjects, upsertExamSubject, deleteExamSubject } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { Meter } from "@/components/shared/profile";
import { cn } from "@/lib/utils";
import { CalendarClock, Clock, DoorOpen, Lock, PenLine, Pencil, Plus, Trash2, UserRound } from "lucide-react";

type Option = { id: string; name: string };

export type ExamSubjectRow = {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  maxMarks: number;
  passingMarks: number;
  examDate: string | null; // yyyy-mm-dd
  startTime: string | null;
  endTime: string | null;
  /** Practical/internal share of maxMarks; null = one-part paper. */
  practicalMaxMarks?: number | null;
  roomId?: string | null;
  roomName?: string | null;
  invigilatorId?: string | null;
  invigilatorName?: string | null;
  /** Staff only: marks entered so far, out of the class's active students. */
  progress?: { entered: number; total: number };
  /** Set when the viewer may enter marks for this paper. */
  marksHref?: string;
  /** The viewer could mark it, but results are published and only exam admins can change them. */
  marksLocked?: boolean;
};

function dateParts(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return {
    day: String(d.getUTCDate()),
    month: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }),
    weekday: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
  };
}

function timeLabel(row: ExamSubjectRow) {
  if (!row.startTime) return null;
  return row.endTime ? `${row.startTime} – ${row.endTime}` : row.startTime;
}

/**
 * One class's date sheet: a paper per row with its date, time and marks, plus
 * (for staff) how many marks are in and a link to enter them.
 */
export function ExamSubjectManager({
  examId,
  editable,
  subjectRows,
  classes,
  subjects,
  rooms = [],
  staff = [],
  currentClassId,
}: {
  examId: string;
  editable: boolean;
  subjectRows: ExamSubjectRow[];
  classes: Option[];
  subjects: Option[];
  rooms?: Option[];
  staff?: Option[];
  currentClassId?: string;
}) {
  const [editing, setEditing] = useState<ExamSubjectRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<ExamSubjectRow | null>(null);

  return (
    <div>
      {subjectRows.length === 0 ? (
        <div className="px-4 py-10 text-center sm:px-5">
          <CalendarClock aria-hidden className="mx-auto size-6 text-subtle-foreground" />
          <p className="mt-2 text-sm font-medium">No papers for this class yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {editable ? "Add the subjects this class sits, then set each paper's date and time." : "The date sheet will appear here once it's published."}
          </p>
        </div>
      ) : (
        <ul className="divide-y">
          {subjectRows.map((row) => {
            const parts = row.examDate ? dateParts(row.examDate) : null;
            const time = timeLabel(row);
            const pct = row.progress && row.progress.total > 0 ? (row.progress.entered / row.progress.total) * 100 : 0;
            return (
              <li key={row.id} className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 px-4 py-3.5 sm:flex sm:gap-x-4 sm:px-5">
                <div aria-hidden className={cn("flex w-12 shrink-0 flex-col items-center rounded-lg border py-1.5", parts ? "bg-muted/40" : "border-dashed")}>
                  {parts ? (
                    <>
                      <span className="text-[0.625rem] font-medium tracking-wide text-subtle-foreground uppercase">{parts.month}</span>
                      <span className="text-base leading-tight font-semibold tabular-nums">{parts.day}</span>
                      <span className="text-[0.625rem] text-subtle-foreground">{parts.weekday}</span>
                    </>
                  ) : (
                    <span className="py-2 text-[0.625rem] text-subtle-foreground">TBA</span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.subjectName}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock aria-hidden className="size-3" />
                      {time ?? "Time not set"}
                    </span>
                    <span>
                      Max <span className="text-foreground tabular-nums">{row.maxMarks}</span>
                      {row.practicalMaxMarks ? (
                        <span className="text-subtle-foreground">
                          {" "}
                          ({row.maxMarks - row.practicalMaxMarks} + {row.practicalMaxMarks} practical)
                        </span>
                      ) : null}{" "}
                      · Pass <span className="text-foreground tabular-nums">{row.passingMarks}</span>
                    </span>
                    {row.roomName ? (
                      <span className="inline-flex items-center gap-1">
                        <DoorOpen aria-hidden className="size-3" />
                        {row.roomName}
                      </span>
                    ) : null}
                    {row.invigilatorName ? (
                      <span className="inline-flex items-center gap-1">
                        <UserRound aria-hidden className="size-3" />
                        {row.invigilatorName}
                      </span>
                    ) : null}
                  </p>
                </div>

                {row.progress ? (
                  <div className="order-last col-span-2 flex items-center gap-2.5 sm:order-none sm:w-40">
                    <Meter label={`${row.subjectName} marks entered`} value={pct} tone={pct >= 100 ? "emerald" : "primary"} />
                    <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                      {row.progress.entered}/{row.progress.total}
                    </span>
                  </div>
                ) : null}

                <div className="col-span-2 flex shrink-0 items-center justify-end gap-1 sm:ml-auto">
                  {row.marksHref ? (
                    <Button asChild size="sm" variant={pct >= 100 ? "ghost" : "outline"}>
                      <Link href={row.marksHref}>
                        <PenLine /> {pct >= 100 ? "Edit marks" : "Enter marks"}
                      </Link>
                    </Button>
                  ) : row.marksLocked ? (
                    <span className="inline-flex items-center gap-1 text-xs text-subtle-foreground" title="Results are published — ask an exam admin to correct marks">
                      <Lock aria-hidden className="size-3" /> Published
                    </span>
                  ) : null}
                  {editable ? (
                    <>
                      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${row.subjectName}`} onClick={() => setEditing(row)}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove ${row.subjectName}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setDeleting(row)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editable ? (
        <div className="flex flex-wrap gap-2 border-t px-4 py-3 sm:px-5">
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            <Plus /> Add one paper
          </Button>
        </div>
      ) : null}

      <ExamSubjectFormDialog
        key={editing === "new" ? "new" : (editing?.id ?? "closed")}
        examId={examId}
        row={editing && editing !== "new" ? editing : undefined}
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        classes={classes}
        subjects={subjects}
        rooms={rooms}
        staff={staff}
        defaultClassId={currentClassId}
      />
      <DeleteExamSubjectDialog row={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

const NONE = "__none";

function OptionSelect({ label, value, onChange, options, none }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; none: string }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger className="w-full">
          <SelectValue>{(v: string) => (v === NONE ? none : (options.find((o) => o.id === v)?.name ?? none))}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{none}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ExamSubjectFormDialog({
  examId,
  row,
  open,
  onOpenChange,
  classes,
  subjects,
  rooms,
  staff,
  defaultClassId,
}: {
  examId: string;
  row?: ExamSubjectRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classes: Option[];
  subjects: Option[];
  rooms: Option[];
  staff: Option[];
  defaultClassId?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [classId, setClassId] = useState(row?.classId ?? defaultClassId ?? "");
  const [subjectId, setSubjectId] = useState(row?.subjectId ?? "");
  const [maxMarks, setMaxMarks] = useState(row ? String(row.maxMarks) : "100");
  const [passingMarks, setPassingMarks] = useState(row ? String(row.passingMarks) : "33");
  const [examDate, setExamDate] = useState(row?.examDate ?? "");
  const [startTime, setStartTime] = useState(row?.startTime ?? "");
  const [endTime, setEndTime] = useState(row?.endTime ?? "");
  const [practical, setPractical] = useState(row?.practicalMaxMarks ? String(row.practicalMaxMarks) : "");
  const [roomId, setRoomId] = useState(row?.roomId ?? NONE);
  const [invigilatorId, setInvigilatorId] = useState(row?.invigilatorId ?? NONE);

  function handleSave() {
    if (!classId || !subjectId) {
      toast.error("Select a class and a subject.");
      return;
    }
    startTransition(async () => {
      const result = await upsertExamSubject(examId, {
        id: row?.id,
        classId,
        subjectId,
        maxMarks: Number(maxMarks),
        passingMarks: Number(passingMarks),
        examDate: examDate ? new Date(examDate) : undefined,
        startTime: startTime || undefined,
        endTime: endTime || undefined,
        practicalMaxMarks: practical ? Number(practical) : undefined,
        roomId: roomId === NONE ? undefined : roomId,
        invigilatorId: invigilatorId === NONE ? undefined : invigilatorId,
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{row ? `Edit ${row.subjectName}` : "Add a paper"}</DialogTitle>
          <DialogDescription>{row ? row.className : "One subject for one class, with its date and time."}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Class</Label>
              <Select value={classId} onValueChange={(v) => v && setClassId(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select class">{(v: string) => classes.find((c) => c.id === v)?.name ?? "Select class"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Subject</Label>
              <Select value={subjectId} onValueChange={(v) => v && setSubjectId(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select subject">{(v: string) => subjects.find((s) => s.id === v)?.name ?? "Select subject"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="es-max">Max marks</Label>
              <Input id="es-max" type="number" min={0} step="0.5" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="es-pass">Pass marks</Label>
              <Input id="es-pass" type="number" min={0} step="0.5" value={passingMarks} onChange={(e) => setPassingMarks(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="es-practical">
                Practical <span className="font-normal text-subtle-foreground">(of max)</span>
              </Label>
              <Input id="es-practical" type="number" min={0} step="0.5" placeholder="None" value={practical} onChange={(e) => setPractical(e.target.value)} />
            </div>
          </div>
          {practical && Number(practical) > 0 && Number(practical) < Number(maxMarks) ? (
            <p className="-mt-2 text-xs text-subtle-foreground">
              Theory {Number(maxMarks) - Number(practical)} + practical {Number(practical)} — teachers enter both, the total counts.
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="es-date">Date</Label>
              <Input id="es-date" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="es-start">Starts</Label>
              <Input id="es-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="es-end">Ends</Label>
              <Input id="es-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <OptionSelect label="Room" value={roomId} onChange={setRoomId} options={rooms} none="No room" />
            <OptionSelect label="Invigilator" value={invigilatorId} onChange={setInvigilatorId} options={staff} none="Not assigned" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button loading={isPending} onClick={handleSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteExamSubjectDialog({ row, onClose }: { row: ExamSubjectRow | null; onClose: () => void }) {
  const [isPending, startTransition] = useTransition();

  function confirm() {
    if (!row) return;
    startTransition(async () => {
      const result = await deleteExamSubject(row.id);
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Removed.");
        onClose();
      }
    });
  }

  return (
    <AlertDialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Remove {row?.subjectName} for {row?.className}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {row?.progress?.entered
              ? `${row.progress.entered} mark${row.progress.entered === 1 ? " has" : "s have"} already been entered for this paper and will be deleted too.`
              : "This removes the paper from the date sheet."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={confirm} disabled={isPending}>
            {isPending ? "Removing…" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Add several subjects to several classes at once — the usual way to build a date sheet. */
export function BulkAddPapersButton({
  examId,
  classes,
  subjects,
  defaultClassIds,
  label = "Add subjects",
  variant = "default",
}: {
  examId: string;
  classes: Option[];
  subjects: Option[];
  defaultClassIds: string[];
  label?: string;
  variant?: "default" | "outline";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)}>
        <Plus /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {open ? <BulkAddForm examId={examId} classes={classes} subjects={subjects} defaultClassIds={defaultClassIds} onDone={() => setOpen(false)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function BulkAddForm({
  examId,
  classes,
  subjects,
  defaultClassIds,
  onDone,
}: {
  examId: string;
  classes: Option[];
  subjects: Option[];
  defaultClassIds: string[];
  onDone: () => void;
}) {
  const [classIds, setClassIds] = useState<string[]>(defaultClassIds);
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [maxMarks, setMaxMarks] = useState("100");
  const [passingMarks, setPassingMarks] = useState("33");
  const [isPending, startTransition] = useTransition();
  const papers = classIds.length * subjectIds.length;

  function save() {
    startTransition(async () => {
      const result = await addExamSubjects(examId, { classIds, subjectIds, maxMarks: Number(maxMarks), passingMarks: Number(passingMarks) });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Added.");
        onDone();
      }
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add subjects to the date sheet</DialogTitle>
        <DialogDescription>Every subject you tick is added for every class you tick. Set dates and times per paper afterwards.</DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        <CheckGrid label="Classes" options={classes} value={classIds} onChange={setClassIds} />
        <CheckGrid label="Subjects" options={subjects} value={subjectIds} onChange={setSubjectIds} />
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="bulk-max">Max marks</Label>
            <Input id="bulk-max" type="number" min={0} step="0.5" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bulk-pass">Passing marks</Label>
            <Input id="bulk-pass" type="number" min={0} step="0.5" value={passingMarks} onChange={(e) => setPassingMarks(e.target.value)} />
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button onClick={save} loading={isPending} disabled={papers === 0}>
          {papers === 0 ? "Add papers" : `Add ${papers} paper${papers === 1 ? "" : "s"}`}
        </Button>
      </DialogFooter>
    </>
  );
}

function CheckGrid({ label, options, value, onChange }: { label: string; options: Option[]; value: string[]; onChange: (v: string[]) => void }) {
  const all = options.length > 0 && value.length === options.length;
  return (
    <fieldset className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <legend className="text-sm font-medium">{label}</legend>
        <button type="button" className="text-xs text-primary hover:underline" onClick={() => onChange(all ? [] : options.map((o) => o.id))}>
          {all ? "Clear" : "Select all"}
        </button>
      </div>
      <div className="grid max-h-48 grid-cols-2 gap-1 overflow-y-auto rounded-lg border bg-muted/20 p-1.5 sm:grid-cols-3">
        {options.map((o) => {
          const checked = value.includes(o.id);
          return (
            <label
              key={o.id}
              className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-accent/50", checked && "bg-primary/8")}
            >
              <Checkbox checked={checked} onCheckedChange={(on) => onChange(on ? [...value, o.id] : value.filter((v) => v !== o.id))} />
              <span className="truncate">{o.name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
