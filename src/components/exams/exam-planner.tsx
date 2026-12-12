"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { scheduleExamPapers } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FitSwitch } from "@/components/shared/fit-switch";
import { cn } from "@/lib/utils";
import { AlertTriangle, RotateCcw, Sparkles, X } from "lucide-react";

export type PlannerPaper = {
  id: string;
  classId: string;
  subjectName: string;
  examDate: string | null;
  startTime: string | null;
  endTime: string | null;
};

type Slot = { examDate: string | null; startTime: string | null; endTime: string | null };

const DAY_MS = 86_400_000;

function addDays(iso: string, n: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The whole exam on one grid: classes down the side, exam days across. Click
 * a paper, then a day in its class's row to place it there. Flags two papers
 * on one day for a class, papers on holidays or non-working days, and papers
 * outside the exam window. Nothing is saved until "Save date sheet".
 */
export function ExamPlanner({
  examId,
  startDate,
  endDate,
  workingDays,
  holidays,
  classes,
  papers,
}: {
  examId: string;
  /** Exam window, YYYY-MM-DD. */
  startDate: string;
  endDate: string;
  /** School working days, 0 = Sunday … 6 = Saturday (7 also means Sunday). */
  workingDays: number[];
  holidays: { date: string; name: string }[];
  classes: { id: string; name: string }[];
  papers: PlannerPaper[];
}) {
  const initial = useMemo(() => Object.fromEntries(papers.map((p) => [p.id, { examDate: p.examDate, startTime: p.startTime, endTime: p.endTime }])), [papers]);
  const [slots, setSlots] = useState<Record<string, Slot>>(initial);
  const [selected, setSelected] = useState<string | null>(null);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("12:00");
  const [isPending, startTransition] = useTransition();

  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = startDate; d <= endDate && out.length < 62; d = addDays(d, 1)) out.push(d);
    return out;
  }, [startDate, endDate]);
  const working = useMemo(() => new Set(workingDays.map((d) => d % 7)), [workingDays]);
  const holidayOn = useMemo(() => new Map(holidays.map((h) => [h.date, h.name])), [holidays]);
  const offDay = (d: string) => holidayOn.get(d) ?? (working.has(new Date(`${d}T00:00:00Z`).getUTCDay()) ? null : "Not a school day");

  const paperById = useMemo(() => new Map(papers.map((p) => [p.id, p])), [papers]);
  const changed = papers.filter((p) => JSON.stringify(slots[p.id]) !== JSON.stringify(initial[p.id]));

  // Problems, recomputed as papers move.
  const problems = useMemo(() => {
    const list: string[] = [];
    const cellCount = new Map<string, number>();
    for (const p of papers) {
      const d = slots[p.id].examDate;
      if (!d) continue;
      const key = `${p.classId}:${d}`;
      cellCount.set(key, (cellCount.get(key) ?? 0) + 1);
    }
    const className = (id: string) => classes.find((c) => c.id === id)?.name ?? "";
    for (const [key, n] of cellCount) {
      if (n > 1) {
        const [classId, d] = key.split(":");
        list.push(`${className(classId)} has ${n} papers on ${label(d)}`);
      }
    }
    for (const p of papers) {
      const d = slots[p.id].examDate;
      if (!d) continue;
      if (d < startDate || d > endDate) list.push(`${className(p.classId)} ${p.subjectName} is outside the exam window (${label(d)})`);
      else if (offDay(d)) list.push(`${className(p.classId)} ${p.subjectName} falls on ${offDay(d)} (${label(d)})`);
    }
    return { list, cellCount };
    // offDay is derived from working/holidayOn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, papers, classes, startDate, endDate, working, holidayOn]);

  const unplaced = papers.filter((p) => !slots[p.id].examDate || slots[p.id].examDate! < startDate || slots[p.id].examDate! > endDate);

  function place(paperId: string, date: string) {
    const prev = slots[paperId];
    setSlots((s) => ({ ...s, [paperId]: { examDate: date, startTime: prev.startTime ?? (startTime || null), endTime: prev.endTime ?? (endTime || null) } }));
    setSelected(null);
  }

  function unplace(paperId: string) {
    setSlots((s) => ({ ...s, [paperId]: { ...s[paperId], examDate: null } }));
  }

  /** Puts every unplaced paper on the first free school day in its class's row. */
  function autoFill() {
    const next = { ...slots };
    let placed = 0;
    const schoolDays = days.filter((d) => !offDay(d));
    for (const c of classes) {
      const taken = new Set(papers.filter((p) => p.classId === c.id && next[p.id].examDate).map((p) => next[p.id].examDate!));
      for (const p of papers.filter((x) => x.classId === c.id && (!next[x.id].examDate || next[x.id].examDate! < startDate || next[x.id].examDate! > endDate))) {
        const free = schoolDays.find((d) => !taken.has(d));
        if (!free) break;
        taken.add(free);
        next[p.id] = { examDate: free, startTime: next[p.id].startTime ?? (startTime || null), endTime: next[p.id].endTime ?? (endTime || null) };
        placed++;
      }
    }
    setSlots(next);
    toast[placed ? "success" : "info"](placed ? `Placed ${placed} paper${placed === 1 ? "" : "s"} — one a day per class. Review, then save.` : "Every paper already has a day, or there are no free school days left.");
  }

  function applyTimeToAll() {
    setSlots((s) => Object.fromEntries(Object.entries(s).map(([id, v]) => [id, v.examDate ? { ...v, startTime: startTime || null, endTime: endTime || null } : v])));
  }

  function save() {
    startTransition(async () => {
      const result = await scheduleExamPapers(examId, {
        papers: changed.map((p) => ({ id: p.id, examDate: slots[p.id].examDate, startTime: slots[p.id].startTime ?? "", endTime: slots[p.id].endTime ?? "" })),
      });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Saved.");
    });
  }

  const selectedPaper = selected ? paperById.get(selected) : null;

  return (
    <div>
      <div className="flex flex-col gap-3 border-b px-4 py-3 sm:px-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="pl-start" className="text-xs text-muted-foreground">
              Default start
            </Label>
            <Input id="pl-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-8 w-28" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pl-end" className="text-xs text-muted-foreground">
              Default end
            </Label>
            <Input id="pl-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-8 w-28" />
          </div>
          <Button size="sm" variant="ghost" onClick={applyTimeToAll}>
            Use for all placed
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={autoFill} disabled={unplaced.length === 0}>
            <Sparkles /> Auto-fill {unplaced.length ? `${unplaced.length} unplaced` : ""}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSlots(initial)} disabled={changed.length === 0}>
            <RotateCcw /> Undo changes
          </Button>
          <Button size="sm" onClick={save} loading={isPending} disabled={changed.length === 0}>
            Save date sheet{changed.length ? ` · ${changed.length}` : ""}
          </Button>
        </div>
      </div>

      {problems.list.length > 0 ? (
        <div className="tone-amber flex gap-2.5 border-b bg-tone/6 px-4 py-2.5 text-sm sm:px-5" role="status">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-tone" />
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {problems.list.slice(0, 6).map((p) => (
              <li key={p}>{p}</li>
            ))}
            {problems.list.length > 6 ? <li>…and {problems.list.length - 6} more</li> : null}
          </ul>
        </div>
      ) : null}

      <p className="px-4 pt-3 text-xs text-subtle-foreground sm:px-5" aria-live="polite">
        {selectedPaper
          ? `Placing ${selectedPaper.subjectName} — pick a day in its row, or click it again to cancel.`
          : "Click a paper, then a day in the same row. Hatched columns are holidays or non-school days."}
      </p>

      <FitSwitch
        table={
          <div className="p-4 pt-3 sm:px-5">
        <table className="border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-40 bg-card px-2 py-1 text-left font-medium text-muted-foreground">Class · unplaced</th>
              {days.map((d) => {
                const off = offDay(d);
                const date = new Date(`${d}T00:00:00Z`);
                return (
                  <th key={d} title={off ?? undefined} className={cn("min-w-24 rounded-md px-1.5 py-1 text-center font-medium", off ? "text-subtle-foreground" : "text-muted-foreground")}>
                    <span className="block">{date.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" })}</span>
                    <span className={cn("block text-sm tabular-nums", off ? "" : "text-foreground")}>{date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}</span>
                    {holidayOn.get(d) ? <span className="block max-w-24 truncate text-[0.625rem] text-amber">{holidayOn.get(d)}</span> : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => {
              const rowPapers = papers.filter((p) => p.classId === c.id);
              const tray = rowPapers.filter((p) => unplaced.includes(p));
              const rowActive = selectedPaper?.classId === c.id;
              return (
                <tr key={c.id}>
                  <td className="sticky left-0 z-10 bg-card px-2 py-1.5 align-top">
                    <p className="text-sm font-medium">{c.name}</p>
                    <div className="mt-1 flex max-w-48 flex-wrap gap-1">
                      {tray.length === 0 ? <span className="text-subtle-foreground">All placed</span> : null}
                      {tray.map((p) => (
                        <Chip key={p.id} label={p.subjectName} active={selected === p.id} dashed onClick={() => setSelected(selected === p.id ? null : p.id)} />
                      ))}
                    </div>
                  </td>
                  {days.map((d) => {
                    const here = rowPapers.filter((p) => slots[p.id].examDate === d);
                    const clash = here.length > 1;
                    const off = offDay(d);
                    const target = rowActive && !here.some((p) => p.id === selected);
                    return (
                      <td
                        key={d}
                        className={cn(
                          "h-14 rounded-md border align-top transition-colors",
                          off && "bg-[repeating-linear-gradient(135deg,transparent,transparent_4px,var(--color-muted)_4px,var(--color-muted)_5px)]",
                          clash && "border-rose/60 bg-rose/8",
                          target && "cursor-pointer border-primary/50 bg-primary/6 hover:bg-primary/12"
                        )}
                        onClick={target ? () => place(selected!, d) : undefined}
                      >
                        <div className="flex flex-col gap-1 p-1">
                          {here.map((p) => (
                            <Chip
                              key={p.id}
                              label={p.subjectName}
                              sub={slots[p.id].startTime ?? undefined}
                              active={selected === p.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(selected === p.id ? null : p.id);
                              }}
                              onRemove={() => unplace(p.id)}
                            />
                          ))}
                          {target && here.length === 0 ? <span className="py-2 text-center text-[0.625rem] text-primary">Place here</span> : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
        }
        cards={
          <div className="space-y-3 p-4 pt-3 sm:px-5">
            {classes.map((c) => {
              const rowPapers = papers.filter((p) => p.classId === c.id);
              return (
                <section key={c.id} className="rounded-lg border">
                  <h3 className="border-b px-3 py-2 text-sm font-medium">{c.name}</h3>
                  <ul className="divide-y">
                    {rowPapers.map((p) => {
                      const d = slots[p.id].examDate;
                      const clash = d ? (problems.cellCount.get(`${c.id}:${d}`) ?? 0) > 1 : false;
                      const off = d ? offDay(d) : null;
                      return (
                        <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,11rem)] items-center gap-2 px-3 py-2">
                          <div className="min-w-0">
                            <p className="text-sm">{p.subjectName}</p>
                            {clash || off ? (
                              <p className="text-[0.6875rem] text-rose">{clash ? "Clashes with another paper" : off}</p>
                            ) : d && slots[p.id].startTime ? (
                              <p className="text-[0.6875rem] text-subtle-foreground tabular-nums">
                                {slots[p.id].startTime}
                                {slots[p.id].endTime ? `–${slots[p.id].endTime}` : ""}
                              </p>
                            ) : null}
                          </div>
                          <select
                            aria-label={`${c.name} ${p.subjectName} date`}
                            value={d && d >= startDate && d <= endDate ? d : ""}
                            onChange={(e) => (e.target.value ? place(p.id, e.target.value) : unplace(p.id))}
                            className={cn(
                              "h-9 w-full min-w-0 rounded-lg border bg-surface px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                              !d && "text-muted-foreground",
                              (clash || off) && "border-rose/60"
                            )}
                          >
                            <option value="">Not scheduled</option>
                            {days.map((day) => (
                              <option key={day} value={day}>
                                {label(day)}
                                {offDay(day) ? " (off)" : ""}
                              </option>
                            ))}
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        }
      />
    </div>
  );
}

function label(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

function Chip({
  label,
  sub,
  active,
  dashed,
  onClick,
  onRemove,
}: {
  label: string;
  sub?: string;
  active: boolean;
  dashed?: boolean;
  onClick: (e: React.MouseEvent) => void;
  onRemove?: () => void;
}) {
  return (
    <span
      className={cn(
        "group/chip inline-flex max-w-full items-center rounded-md border text-left transition-colors",
        active ? "border-primary bg-primary/15 text-foreground ring-2 ring-primary/30" : dashed ? "border-dashed text-muted-foreground hover:text-foreground" : "bg-muted/50 hover:border-border-strong"
      )}
    >
      <button type="button" onClick={onClick} aria-pressed={active} className="min-w-0 px-1.5 py-1">
        <span className="block truncate font-medium">{label}</span>
        {sub ? <span className="block text-[0.625rem] text-subtle-foreground tabular-nums">{sub}</span> : null}
      </button>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Unschedule ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="mr-0.5 rounded p-0.5 text-subtle-foreground opacity-0 group-hover/chip:opacity-100 hover:text-foreground focus-visible:opacity-100"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </span>
  );
}
