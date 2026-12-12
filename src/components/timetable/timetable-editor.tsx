"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { ClipboardList, Copy, Eraser, MousePointer2, Sparkles, Trash2, ChevronDown, Pencil } from "lucide-react";
import { clearTimetableSlot, upsertTimetableSlot } from "@/actions/timetable";
import { autoFill, clearSection, copyDay, copySection, type ToolResult } from "@/actions/timetable-tools";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TimetableSlotDialog, type SlotCell } from "@/components/timetable/timetable-slot-dialog";
import { PlanDialog, type PlanRow } from "@/components/timetable/plan-dialog";
import type { StaffOption, SubjectOption } from "@/components/timetable/teacher-picker";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

type Option = { id: string; label: string };
type Period = { id: string; name: string; startTime: string; endTime: string; isBreak: boolean };
type Day = { value: number; label: string };

/** A paint brush: one plan row (subject + teacher), or the eraser. */
type Tool = { kind: "pick" } | { kind: "erase" } | { kind: "paint"; subjectId: string; staffId: string };

type Report = { title: string; lines: string[] };

const cellKey = (day: number, periodId: string) => `${day}-${periodId}`;

// Steady colour per plan row, so a subject reads the same in the palette and the grid.
// Amber stays out: it means "warning" in this app.
const TONES: Tone[] = ["blue", "violet", "emerald", "cyan", "rose", "neutral"];
const chipClass = (tone: Tone) => cn(toneClass(tone), "border-tone/40 bg-tone/12 text-foreground");

export function TimetableEditor({
  sectionId,
  sectionLabel,
  sections,
  days,
  periods,
  cells,
  subjects,
  staff,
  rooms,
  plan,
  busy,
}: {
  sectionId: string;
  sectionLabel: string;
  /** Other sections, for "copy from". */
  sections: Option[];
  days: Day[];
  periods: Period[];
  cells: Record<string, SlotCell>;
  subjects: SubjectOption[];
  staff: StaffOption[];
  rooms: Option[];
  plan: PlanRow[];
  /** `${staffId}|${day}|${periodId}` → the section that teacher is with (other sections only). */
  busy: Record<string, string>;
}) {
  const [isPending, startTransition] = useTransition();
  const [tool, setTool] = useState<Tool>({ kind: "pick" });
  const [editing, setEditing] = useState<{ day: number; periodId: string } | null>(null);
  const [dialog, setDialog] = useState<"plan" | "copyDay" | "copySection" | "autoFill" | "clearWeek" | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  const [view, applyChange] = useOptimistic(cells, (state, change: { key: string; cell: SlotCell | null }) => {
    const next = { ...state };
    if (change.cell) next[change.key] = change.cell;
    else delete next[change.key];
    return next;
  });

  const subjectName = useMemo(() => new Map(subjects.map((s) => [s.id, s.label])), [subjects]);
  const staffName = useMemo(() => new Map(staff.map((s) => [s.id, s.label])), [staff]);
  const toneOf = (subjectId: string) => {
    const i = plan.findIndex((p) => p.subjectId === subjectId);
    return TONES[Math.max(0, i >= 0 ? i : subjects.findIndex((s) => s.id === subjectId)) % TONES.length];
  };

  const teachingPeriods = periods.filter((p) => !p.isBreak);
  const capacity = teachingPeriods.length * days.length;
  const placedCount = (subjectId: string) => Object.values(view).filter((c) => c.subjectId === subjectId).length;
  const plannedTeacher = Object.fromEntries(plan.filter((p) => p.staffId).map((p) => [p.subjectId, p.staffId!]));

  function showResult(title: string, result: ToolResult) {
    if (result.error) {
      toast.error(result.error);
      return false;
    }
    if (result.skipped && result.skipped.length > 0) setReport({ title: result.success ?? title, lines: result.skipped });
    else toast.success(result.success ?? title);
    return true;
  }

  function onCell(day: number, periodId: string) {
    const key = cellKey(day, periodId);
    const current = view[key];
    if (tool.kind === "pick") {
      setEditing({ day, periodId });
      return;
    }
    if (tool.kind === "erase") {
      if (!current) return;
      startTransition(async () => {
        applyChange({ key, cell: null });
        const res = await clearTimetableSlot({ sectionId, dayOfWeek: day, periodId });
        if (res.error) toast.error(res.error);
      });
      return;
    }
    if (current && current.subjectId === tool.subjectId && current.staffId === tool.staffId) return;
    const clash = busy[`${tool.staffId}|${day}|${periodId}`];
    if (clash) {
      toast.error(`${staffName.get(tool.staffId)} is with ${clash} then.`);
      return;
    }
    startTransition(async () => {
      applyChange({
        key,
        cell: { subjectId: tool.subjectId, subjectName: subjectName.get(tool.subjectId) ?? "", staffId: tool.staffId, staffName: staffName.get(tool.staffId) ?? "", roomId: null, roomName: null },
      });
      const res = await upsertTimetableSlot({ sectionId, dayOfWeek: day, periodId, subjectId: tool.subjectId, staffId: tool.staffId });
      if (res.error) toast.error(res.error);
    });
  }

  function renderCell(day: number, period: Period, layout: "table" | "list") {
    const key = cellKey(day, period.id);
    const cell = view[key];
    const clash = tool.kind === "paint" ? busy[`${tool.staffId}|${day}|${period.id}`] : undefined;
    const isTarget = tool.kind === "paint" && !clash && !(cell && cell.subjectId === tool.subjectId);
    return (
      <button
        type="button"
        onClick={() => onCell(day, period.id)}
        disabled={!!clash}
        aria-label={`${days.find((d) => d.value === day)?.label} ${period.name}: ${cell ? `${cell.subjectName} with ${cell.staffName}` : "empty"}`}
        className={cn(
          "group/cell flex w-full gap-2 rounded-md border border-transparent text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          layout === "table" ? "min-h-14 flex-col justify-center p-2" : "items-center px-3 py-2",
          cell ? chipClass(toneOf(cell.subjectId)) : "hover:bg-accent",
          isTarget && !cell && "border-dashed border-border-strong",
          tool.kind === "erase" && cell && "hover:opacity-60",
          clash && "cursor-not-allowed bg-muted/40 opacity-60"
        )}
      >
        {layout === "list" ? (
          <span className="w-16 shrink-0">
            <span className="block text-xs font-medium text-foreground">{period.name}</span>
            <span className="block text-[0.6875rem] text-muted-foreground tabular-nums">{period.startTime}</span>
          </span>
        ) : null}
        {cell ? (
          <span className="min-w-0 space-y-0.5">
            <span className="block truncate text-sm font-medium">{cell.subjectName}</span>
            <span className="block truncate text-xs text-muted-foreground">{cell.staffName}</span>
            {cell.roomName ? <span className="block truncate text-xs text-subtle-foreground">{cell.roomName}</span> : null}
          </span>
        ) : clash ? (
          <span className="text-xs text-muted-foreground">Busy · {clash}</span>
        ) : (
          <span className="text-xs text-muted-foreground">{tool.kind === "paint" ? "Place here" : tool.kind === "erase" ? "" : "+ Add"}</span>
        )}
      </button>
    );
  }

  const toolLabel =
    tool.kind === "paint" ? `Click periods to place ${subjectName.get(tool.subjectId)} · ${staffName.get(tool.staffId)}` : tool.kind === "erase" ? "Click periods to clear them" : "Click a period to edit it";

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setDialog("plan")}>
          <ClipboardList /> {plan.length > 0 ? "Edit plan" : "Set up plan"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="sm" variant="outline">
                <Copy /> Copy <ChevronDown className="opacity-60" />
              </Button>
            }
          />
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setDialog("copyDay")}>Copy a day to other days…</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDialog("copySection")}>Copy another section&apos;s timetable…</DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Clear</DropdownMenuLabel>
              {days.map((d) => (
                <DropdownMenuItem
                  key={d.value}
                  onClick={() =>
                    startTransition(async () => {
                      showResult(`${d.label} cleared.`, await clearSection({ sectionId, day: d.value }));
                    })
                  }
                >
                  <Trash2 /> Clear {d.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem variant="destructive" onClick={() => setDialog("clearWeek")}>
                <Trash2 /> Clear whole week…
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="sm" onClick={() => setDialog("autoFill")}>
          <Sparkles /> Auto-fill
        </Button>
        {isPending ? <span className="text-xs text-muted-foreground">Saving…</span> : null}
      </div>

      {/* Plan + palette */}
      <section aria-label="Teaching plan" className="surface space-y-3 p-3 sm:p-4">
        {plan.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Set up this section&apos;s teaching plan (subject, teacher, periods a week) to place periods with one click
              and auto-fill the week.
            </p>
            <Button size="sm" onClick={() => setDialog("plan")}>
              <ClipboardList /> Set up plan
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <ToolChip active={tool.kind === "pick"} onClick={() => setTool({ kind: "pick" })}>
                <MousePointer2 className="size-3.5" /> Edit
              </ToolChip>
              <ToolChip active={tool.kind === "erase"} onClick={() => setTool({ kind: "erase" })}>
                <Eraser className="size-3.5" /> Eraser
              </ToolChip>
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              {plan.map((p) => {
                const placed = placedCount(p.subjectId);
                const done = placed >= p.periodsPerWeek;
                const active = tool.kind === "paint" && tool.subjectId === p.subjectId;
                return (
                  <button
                    key={p.subjectId}
                    type="button"
                    disabled={!p.staffId}
                    title={p.staffId ? undefined : "Pick a teacher for this subject in the plan first"}
                    onClick={() => p.staffId && setTool(active ? { kind: "pick" } : { kind: "paint", subjectId: p.subjectId, staffId: p.staffId })}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
                      chipClass(toneOf(p.subjectId)),
                      active ? "ring-2 ring-primary" : "hover:brightness-125",
                      done && !active && "opacity-60"
                    )}
                  >
                    <span>
                      <span className="block font-medium">{subjectName.get(p.subjectId)}</span>
                      <span className="block text-muted-foreground">{p.staffId ? staffName.get(p.staffId) : "No teacher"}</span>
                    </span>
                    <span className={cn("rounded-md bg-tone/20 px-1.5 py-0.5 font-medium tabular-nums", placed > p.periodsPerWeek && "text-destructive")}>
                      {placed}/{p.periodsPerWeek}
                    </span>
                  </button>
                );
              })}
              <Button size="sm" variant="ghost" onClick={() => setDialog("plan")} aria-label="Edit plan">
                <Pencil />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{toolLabel}</p>
          </>
        )}
      </section>

      {/* Grid: day cards below xl, full week table above. */}
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:hidden">
        {days.map((d) => (
          <section key={d.value} aria-label={d.label} className="overflow-hidden rounded-lg border bg-card">
            <h3 className="border-b bg-surface px-4 py-2.5 text-sm font-semibold">{d.label}</h3>
            <ul className="space-y-1 p-1.5">
              {periods.map((period) =>
                period.isBreak ? (
                  <li key={period.id} className="rounded-md bg-muted/40 px-3 py-1.5 text-center text-xs font-medium text-muted-foreground">
                    {period.name} ({period.startTime}–{period.endTime})
                  </li>
                ) : (
                  <li key={period.id}>{renderCell(d.value, period, "list")}</li>
                )
              )}
            </ul>
          </section>
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded-lg border bg-card xl:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b">
              <th className="w-28 px-3 py-2 text-left text-xs font-medium text-muted-foreground">Period</th>
              {days.map((d) => (
                <th key={d.value} className="min-w-32 px-1.5 py-2 text-left text-xs font-medium text-muted-foreground">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((period) =>
              period.isBreak ? (
                <tr key={period.id} className="border-b last:border-0">
                  <td colSpan={days.length + 1} className="bg-muted/40 py-1.5 text-center text-xs font-medium text-muted-foreground">
                    {period.name} ({period.startTime}–{period.endTime})
                  </td>
                </tr>
              ) : (
                <tr key={period.id} className="border-b last:border-0">
                  <td className="px-3 py-1.5 align-middle">
                    <p className="font-medium">{period.name}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {period.startTime}–{period.endTime}
                    </p>
                  </td>
                  {days.map((d) => (
                    <td key={d.value} className="p-1 align-top">
                      {renderCell(d.value, period, "table")}
                    </td>
                  ))}
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>

      {/* Dialogs */}
      {editing ? (
        <TimetableSlotDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          sectionId={sectionId}
          dayOfWeek={editing.day}
          periodId={editing.periodId}
          dayLabel={days.find((d) => d.value === editing.day)?.label ?? ""}
          periodLabel={periods.find((p) => p.id === editing.periodId)?.name ?? ""}
          current={view[cellKey(editing.day, editing.periodId)] ?? null}
          subjects={subjects}
          staff={staff}
          rooms={rooms}
          plannedTeacher={plannedTeacher}
        />
      ) : null}

      {dialog === "plan" ? (
        <PlanDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          sectionId={sectionId}
          sectionLabel={sectionLabel}
          plan={plan}
          subjects={subjects}
          staff={staff}
          capacity={capacity}
        />
      ) : null}

      {dialog === "copyDay" ? (
        <CopyDayDialog
          days={days}
          onClose={() => setDialog(null)}
          onCopy={(fromDay, toDays) =>
            startTransition(async () => {
              if (showResult("Copied.", await copyDay({ sectionId, fromDay, toDays }))) setDialog(null);
            })
          }
          pending={isPending}
        />
      ) : null}

      {dialog === "copySection" ? (
        <CopySectionDialog
          sections={sections}
          sectionLabel={sectionLabel}
          onClose={() => setDialog(null)}
          onCopy={(fromSectionId) =>
            startTransition(async () => {
              if (showResult("Copied.", await copySection({ fromSectionId, toSectionId: sectionId }))) setDialog(null);
            })
          }
          pending={isPending}
        />
      ) : null}

      {dialog === "autoFill" ? (
        <AutoFillDialog
          sectionLabel={sectionLabel}
          hasPlan={plan.length > 0}
          onClose={() => setDialog(null)}
          onRun={(scope, mode) =>
            startTransition(async () => {
              if (showResult("Auto-filled.", await autoFill({ sectionIds: scope === "section" ? [sectionId] : [], mode }))) setDialog(null);
            })
          }
          pending={isPending}
        />
      ) : null}

      {dialog === "clearWeek" ? (
        <Dialog open onOpenChange={(open) => !open && setDialog(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Clear the whole week?</DialogTitle>
              <DialogDescription>Every period of {sectionLabel} is removed. The teaching plan stays.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={isPending}
                onClick={() =>
                  startTransition(async () => {
                    if (showResult("Week cleared.", await clearSection({ sectionId }))) setDialog(null);
                  })
                }
              >
                Clear week
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {report ? (
        <Dialog open onOpenChange={(open) => !open && setReport(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{report.title}</DialogTitle>
              <DialogDescription>These couldn&apos;t be placed. Fix them by hand or adjust the plan.</DialogDescription>
            </DialogHeader>
            <ul className="max-h-72 space-y-1 overflow-y-auto text-sm text-muted-foreground">
              {report.lines.map((line, i) => (
                <li key={i}>• {line}</li>
              ))}
            </ul>
            <DialogFooter>
              <Button onClick={() => setReport(null)}>OK</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

function ToolChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        active ? "border-primary bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function CopyDayDialog({ days, onClose, onCopy, pending }: { days: Day[]; onClose: () => void; onCopy: (from: number, to: number[]) => void; pending: boolean }) {
  const [from, setFrom] = useState(String(days[0]?.value ?? 1));
  const [to, setTo] = useState<number[]>(days.slice(1).map((d) => d.value));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Copy a day</DialogTitle>
          <DialogDescription>The chosen days are replaced with a copy. Periods whose teacher is busy elsewhere are skipped.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Copy from</Label>
            <Select value={from} onValueChange={(v) => v && setFrom(v)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {days.map((d) => (
                  <SelectItem key={d.value} value={String(d.value)}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">To</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {days
                .filter((d) => String(d.value) !== from)
                .map((d) => (
                  <label key={d.value} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={to.includes(d.value)}
                      onCheckedChange={(checked) => setTo((t) => (checked ? [...t, d.value] : t.filter((x) => x !== d.value)))}
                    />
                    {d.label}
                  </label>
                ))}
            </div>
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={pending || to.filter((d) => String(d) !== from).length === 0}
            onClick={() => onCopy(Number(from), to.filter((d) => String(d) !== from))}
          >
            {pending ? "Copying…" : "Copy"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CopySectionDialog({
  sections,
  sectionLabel,
  onClose,
  onCopy,
  pending,
}: {
  sections: Option[];
  sectionLabel: string;
  onClose: () => void;
  onCopy: (fromSectionId: string) => void;
  pending: boolean;
}) {
  const [from, setFrom] = useState("");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Copy another section&apos;s timetable</DialogTitle>
          <DialogDescription>
            {sectionLabel}&apos;s week is replaced with the same layout. Each subject gets {sectionLabel}&apos;s own teacher from its
            plan; periods where that teacher is busy are skipped.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Copy from</Label>
          <Select value={from} onValueChange={(v) => v && setFrom(v)}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select section" />
            </SelectTrigger>
            <SelectContent>
              {sections.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending || !from} onClick={() => onCopy(from)}>
            {pending ? "Copying…" : "Copy"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AutoFillDialog({
  sectionLabel,
  hasPlan,
  onClose,
  onRun,
  pending,
}: {
  sectionLabel: string;
  hasPlan: boolean;
  onClose: () => void;
  onRun: (scope: "section" | "all", mode: "fill" | "replace") => void;
  pending: boolean;
}) {
  const [scope, setScope] = useState<"section" | "all">(hasPlan ? "section" : "all");
  const [mode, setMode] = useState<"fill" | "replace">("fill");
  const option = (checked: boolean, onSelect: () => void, title: string, hint: string, disabled = false) => (
    <label className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", checked && "border-primary bg-primary/8", disabled && "cursor-not-allowed opacity-50")}>
      <input type="radio" className="mt-1 accent-primary" checked={checked} onChange={onSelect} disabled={disabled} />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Auto-fill the timetable</DialogTitle>
          <DialogDescription>
            Places each planned subject across the week: no teacher in two places, subjects spread over the days, no
            back-to-back repeats where avoidable.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Which sections</legend>
            {option(scope === "section", () => setScope("section"), `Only ${sectionLabel}`, hasPlan ? "Uses this section's plan." : "This section has no plan yet.", !hasPlan)}
            {option(scope === "all", () => setScope("all"), "Every section with a plan", "Best for a new year: teachers are shared fairly across sections.")}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Existing periods</legend>
            {option(mode === "fill", () => setMode("fill"), "Keep them, fill the gaps", "Anything already placed stays and counts towards the plan.")}
            {option(mode === "replace", () => setMode("replace"), "Start over", "Clears the chosen sections first, then fills them from the plan.")}
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={() => onRun(scope, mode)}>
            <Sparkles /> {pending ? "Filling…" : "Auto-fill"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
