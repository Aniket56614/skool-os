"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { saveSectionPlan } from "@/actions/timetable-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TeacherPicker, teachersFor, type StaffOption, type SubjectOption } from "@/components/timetable/teacher-picker";
import { cn } from "@/lib/utils";

export type PlanRow = { subjectId: string; staffId: string | null; periodsPerWeek: number };

type DraftRow = { key: number; subjectId: string; staffId: string; periods: string };

/** Edit a section's teaching plan: subject → teacher → periods a week. */
export function PlanDialog({
  open,
  onOpenChange,
  sectionId,
  sectionLabel,
  plan,
  subjects,
  staff,
  capacity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sectionId: string;
  sectionLabel: string;
  plan: PlanRow[];
  subjects: SubjectOption[];
  staff: StaffOption[];
  /** Teaching periods in the week (days × non-break periods). */
  capacity: number;
}) {
  const [isPending, startTransition] = useTransition();
  const [nextKey, setNextKey] = useState(plan.length + 1);
  const [rows, setRows] = useState<DraftRow[]>(() =>
    plan.length > 0
      ? plan.map((p, i) => ({ key: i, subjectId: p.subjectId, staffId: p.staffId ?? "", periods: String(p.periodsPerWeek) }))
      : [{ key: 0, subjectId: "", staffId: "", periods: "" }]
  );

  const total = rows.reduce((n, r) => n + (Number(r.periods) || 0), 0);
  const used = new Set(rows.map((r) => r.subjectId));
  const update = (key: number, patch: Partial<DraftRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addRow() {
    setRows((rs) => [...rs, { key: nextKey, subjectId: "", staffId: "", periods: "" }]);
    setNextKey((k) => k + 1);
  }

  function handleSave() {
    const filled = rows.filter((r) => r.subjectId);
    if (filled.some((r) => !(Number(r.periods) > 0))) {
      toast.error("Enter the periods per week for every subject.");
      return;
    }
    startTransition(async () => {
      const result = await saveSectionPlan({
        sectionId,
        rows: filled.map((r) => ({ subjectId: r.subjectId, staffId: r.staffId || null, periodsPerWeek: Number(r.periods) })),
      });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Plan saved.");
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Teaching plan · {sectionLabel}</DialogTitle>
          <DialogDescription>
            Which subjects this section has, who teaches each one, and how many periods a week. The grid uses it to
            fill in teachers, track what&apos;s left and auto-fill.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          <div className="hidden grid-cols-[1fr_1.4fr_6rem_2rem] gap-2 px-0.5 text-xs font-medium text-muted-foreground sm:grid">
            <span>Subject</span>
            <span>Teacher</span>
            <span>Periods/week</span>
            <span />
          </div>
          {rows.map((r) => (
            <div key={r.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1.4fr_6rem_2rem] sm:items-start sm:border-0 sm:p-0">
              <Select
                value={r.subjectId}
                onValueChange={(v) => {
                  if (!v) return;
                  // Pre-pick the subject's teacher when there's exactly one.
                  const teachers = teachersFor(v, staff);
                  update(r.key, { subjectId: v, staffId: teachers.length === 1 ? teachers[0].id : "" });
                }}
              >
                <SelectTrigger className="w-full" aria-label="Subject">
                  <SelectValue placeholder="Subject" />
                </SelectTrigger>
                <SelectContent>
                  {subjects
                    .filter((s) => s.id === r.subjectId || !used.has(s.id))
                    .map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Remove subject"
                className="sm:order-last sm:mt-1"
                onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
              >
                <Trash2 />
              </Button>
              <div className="col-span-2 sm:col-span-1">
                <TeacherPicker
                  subjectId={r.subjectId || undefined}
                  value={r.staffId}
                  onChange={(staffId) => update(r.key, { staffId })}
                  subjects={subjects}
                  staff={staff}
                  compact
                />
              </div>
              <Input
                className="col-span-2 sm:col-span-1"
                type="number"
                inputMode="numeric"
                min={1}
                max={60}
                placeholder="e.g. 6"
                aria-label="Periods per week"
                value={r.periods}
                onChange={(e) => update(r.key, { periods: e.target.value })}
              />
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={used.size >= subjects.length && !used.has("")}>
            <Plus /> Add subject
          </Button>
        </div>

        <DialogFooter className="items-center sm:justify-between">
          <p className={cn("text-sm tabular-nums", capacity > 0 && total > capacity ? "text-destructive" : "text-muted-foreground")}>
            {total} of {capacity} periods a week planned
            {capacity > 0 && total < capacity ? ` · ${capacity - total} free` : ""}
            {capacity > 0 && total > capacity ? ` · ${total - capacity} too many` : ""}
          </p>
          <Button type="button" onClick={handleSave} disabled={isPending}>
            {isPending ? "Saving…" : "Save plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
