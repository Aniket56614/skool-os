"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { enterExamMarks } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { DEFAULT_GRADE_BANDS, gradeForPercentage, isPassingGrade, type GradeBand } from "@/lib/grading";
import { formatMarks } from "@/lib/exam-results";
import { parsePastedMarks, type PastedValue } from "@/lib/marks-paste";
import { cn } from "@/lib/utils";
import { ClipboardPaste, Lock } from "lucide-react";

type Student = { id: string; name: string; rollNumber: string | null; admissionNumber: string; sectionName: string };
type ExistingMark = { marksObtained: number | null; practicalMarks: number | null; isAbsent: boolean; isExempt: boolean; remarks: string | null };
type Status = "present" | "absent" | "exempt";
/** `marks` is the whole paper, or the theory part when the paper is split. */
type RowState = { status: Status; marks: string; practical: string; remarks: string };

function toState(e: ExistingMark | undefined, split: boolean): RowState {
  const status: Status = e?.isExempt ? "exempt" : e?.isAbsent ? "absent" : "present";
  const total = e?.marksObtained ?? null;
  const practical = split && total !== null && e?.practicalMarks !== null && e?.practicalMarks !== undefined ? e.practicalMarks : null;
  return {
    status,
    marks: total === null ? "" : String(practical !== null ? Math.round((total - practical) * 100) / 100 : total),
    practical: practical === null ? "" : String(practical),
    remarks: e?.remarks ?? "",
  };
}

const num = (s: string) => (s.trim() === "" ? null : Number(s));

export function MarksEntryForm({
  examSubjectId,
  maxMarks,
  passingMarks,
  practicalMax = null,
  bands = DEFAULT_GRADE_BANDS,
  students,
  existing,
  readOnly = false,
}: {
  examSubjectId: string;
  maxMarks: number;
  passingMarks: number;
  /** Practical share of maxMarks for split papers. */
  practicalMax?: number | null;
  /** The school's grade scale, for the live grade column. */
  bands?: GradeBand[];
  students: Student[];
  existing: Record<string, ExistingMark>;
  /** Results are published; teachers can look but not change. */
  readOnly?: boolean;
}) {
  const split = practicalMax !== null && practicalMax > 0;
  const theoryMax = split ? maxMarks - practicalMax : maxMarks;
  const [saved, setSaved] = useState<Record<string, RowState>>(() => Object.fromEntries(students.map((s) => [s.id, toState(existing[s.id], split)])));
  const [rows, setRows] = useState<Record<string, RowState>>(saved);
  const [section, setSection] = useState("ALL");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const inputs = useRef<Map<string, HTMLInputElement>>(new Map());

  const sections = useMemo(() => [...new Set(students.map((s) => s.sectionName))], [students]);
  const visible = section === "ALL" ? students : students.filter((s) => s.sectionName === section);
  const dirty = students.some((s) => JSON.stringify(rows[s.id]) !== JSON.stringify(saved[s.id]));

  /** Paper total for a row, or null when nothing (valid) is entered. */
  function totalOf(r: RowState): number | null {
    if (r.status !== "present") return null;
    const t = num(r.marks);
    if (t === null || Number.isNaN(t)) return null;
    if (!split) return t;
    const p = num(r.practical);
    return p === null || Number.isNaN(p) ? null : t + p;
  }

  function problemOf(r: RowState): string | null {
    if (r.status !== "present") return null;
    const t = num(r.marks);
    if (t !== null && (Number.isNaN(t) || t < 0 || t > theoryMax)) return split ? `Theory is out of ${theoryMax}` : `Out of ${maxMarks}`;
    if (split) {
      const p = num(r.practical);
      if (p !== null && (Number.isNaN(p) || p < 0 || p > practicalMax!)) return `Practical is out of ${practicalMax}`;
      if ((t === null) !== (p === null)) return "Enter both parts";
    }
    return null;
  }

  const stats = useMemo(() => {
    const scores: number[] = [];
    let entered = 0;
    let absent = 0;
    let exempt = 0;
    let passed = 0;
    for (const s of students) {
      const r = rows[s.id];
      if (r.status === "absent") {
        entered++;
        absent++;
        continue;
      }
      if (r.status === "exempt") {
        entered++;
        exempt++;
        continue;
      }
      const t = totalOf(r);
      if (t === null) continue;
      entered++;
      scores.push(t);
      if (t >= passingMarks) passed++;
    }
    return { entered, absent, exempt, passed, sat: scores.length, average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null, highest: scores.length ? Math.max(...scores) : null };
    // totalOf only reads split/rows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, students, passingMarks, split]);

  function updateRow(studentId: string, patch: Partial<RowState>) {
    setRows((prev) => ({ ...prev, [studentId]: { ...prev[studentId], ...patch } }));
  }

  /** Enter moves to the next student's first marks box, like a spreadsheet. */
  function onMarksKey(e: React.KeyboardEvent<HTMLInputElement>, index: number) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    for (let i = index + 1; i < visible.length; i++) {
      const el = inputs.current.get(visible[i].id);
      if (el && !el.disabled) {
        el.focus();
        el.select();
        return;
      }
    }
  }

  function applyPaste(values: Record<string, PastedValue>) {
    setRows((prev) => {
      const next = { ...prev };
      for (const [id, v] of Object.entries(values)) {
        next[id] = { ...next[id], status: v.status, marks: v.status === "present" ? (v.marks ?? "") : "", practical: v.status === "present" ? (v.practical ?? "") : "" };
      }
      return next;
    });
  }

  function handleSubmit() {
    const bad = students.find((s) => problemOf(rows[s.id]));
    if (bad) {
      toast.error(`${bad.name}: ${problemOf(rows[bad.id])}`);
      return;
    }
    // Save whatever is filled in; blanks stay pending so marks can go in over several sittings.
    const entries = students
      .map((s) => {
        const r = rows[s.id];
        const total = totalOf(r);
        return {
          studentId: s.id,
          isAbsent: r.status === "absent",
          isExempt: r.status === "exempt",
          marksObtained: total ?? undefined,
          practicalMarks: split && total !== null ? (num(r.practical) ?? undefined) : undefined,
          remarks: r.remarks.trim() || undefined,
        };
      })
      .filter((e) => e.isAbsent || e.isExempt || e.marksObtained !== undefined);
    if (entries.length === 0) {
      toast.error("Enter at least one mark, or mark a student absent or exempt.");
      return;
    }
    startTransition(async () => {
      const result = await enterExamMarks({ examSubjectId, entries });
      if (result.error) toast.error(result.error);
      else {
        toast.success(entries.length < students.length ? `Saved ${entries.length} of ${students.length}. The rest are still pending.` : (result.success ?? "Marks saved."));
        setSaved(rows);
      }
    });
  }

  function gradeBadge(r: RowState) {
    if (r.status === "absent") return <span className="text-xs font-medium text-muted-foreground">AB</span>;
    if (r.status === "exempt") return <span className="text-xs font-medium text-muted-foreground">EX</span>;
    if (problemOf(r)) return <span className="text-xs font-medium text-destructive">Check</span>;
    const t = totalOf(r);
    if (t === null || maxMarks <= 0) return <span className="text-xs text-subtle-foreground">—</span>;
    const grade = gradeForPercentage((t / maxMarks) * 100, bands);
    const passed = isPassingGrade(grade, bands) && t >= passingMarks;
    return (
      <span className={cn("font-medium", passed ? "text-emerald" : "text-rose")}>
        {grade}
        {split ? <span className="ml-1 text-xs font-normal text-muted-foreground tabular-nums">{formatMarks(t)}</span> : null}
      </span>
    );
  }

  if (students.length === 0) {
    return <p className="surface py-10 text-center text-sm text-muted-foreground">No active students in this class.</p>;
  }

  const tiles = [
    { label: "Entered", value: `${stats.entered}/${students.length}` },
    { label: "Absent · exempt", value: `${stats.absent} · ${stats.exempt}` },
    { label: "Passed", value: stats.sat > 0 ? `${stats.passed}/${stats.sat}` : "—" },
    { label: "Average", value: stats.average === null ? "—" : formatMarks(Math.round(stats.average * 10) / 10) },
    { label: "Highest", value: formatMarks(stats.highest) },
  ];

  const marksInputs = (s: Student, r: RowState, i: number, compact: boolean) => (
    <div className="flex items-center gap-1.5">
      <Input
        ref={(el) => {
          if (el) inputs.current.set(s.id, el);
        }}
        type="number"
        inputMode="decimal"
        enterKeyHint="next"
        min={0}
        max={theoryMax}
        step="0.5"
        className={cn("tabular-nums", compact ? "h-8 w-20" : "w-24")}
        aria-label={split ? `Theory marks for ${s.name}` : `Marks for ${s.name}`}
        aria-invalid={!!problemOf(r) || undefined}
        placeholder={split ? "Theory" : undefined}
        value={r.marks}
        disabled={r.status !== "present" || readOnly}
        onKeyDown={(e) => onMarksKey(e, i)}
        onChange={(e) => updateRow(s.id, { marks: e.target.value })}
      />
      {split ? (
        <>
          <span className="text-xs text-subtle-foreground">+</span>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            max={practicalMax!}
            step="0.5"
            className={cn("tabular-nums", compact ? "h-8 w-20" : "w-24")}
            aria-label={`Practical marks for ${s.name}`}
            aria-invalid={!!problemOf(r) || undefined}
            placeholder="Practical"
            value={r.practical}
            disabled={r.status !== "present" || readOnly}
            onChange={(e) => updateRow(s.id, { practical: e.target.value })}
          />
        </>
      ) : (
        <span className="text-xs text-subtle-foreground">/ {maxMarks}</span>
      )}
    </div>
  );

  const statusSelect = (s: Student, r: RowState, compact: boolean) => (
    <select
      aria-label={`${s.name} attendance for this paper`}
      value={r.status}
      disabled={readOnly}
      onChange={(e) => {
        const status = e.target.value as Status;
        updateRow(s.id, status === "present" ? { status } : { status, marks: "", practical: "" });
      }}
      className={cn(
        "rounded-lg border border-input bg-card px-2 text-sm shadow-card outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:opacity-50",
        compact ? "h-8" : "h-9",
        r.status !== "present" && "text-muted-foreground"
      )}
    >
      <option value="present">Present</option>
      <option value="absent">Absent</option>
      <option value="exempt">Exempt</option>
    </select>
  );

  return (
    <div className="space-y-4">
      {readOnly ? (
        <p className="tone-amber flex items-center gap-2 rounded-lg border border-tone/25 bg-tone/8 px-3 py-2.5 text-sm">
          <Lock aria-hidden className="size-4 shrink-0 text-tone" />
          Results are published, so these marks are locked. Ask an exam admin if something needs correcting.
        </p>
      ) : null}

      <dl className="surface grid grid-cols-3 sm:grid-cols-5">
        {tiles.map((t, i) => (
          <div key={t.label} className={cn("px-4 py-3", i > 0 && "border-l", i === 3 && "max-sm:border-t max-sm:border-l-0", i === 4 && "max-sm:border-t")}>
            <dt className="truncate text-xs text-muted-foreground">{t.label}</dt>
            <dd className="text-metric mt-1 text-lg">{t.value}</dd>
          </div>
        ))}
      </dl>

      <div className="surface overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
          {sections.length > 1 ? (
            <SegmentedControl
              label="Section"
              value={section}
              onChange={setSection}
              options={[{ value: "ALL", label: `All · ${students.length}` }, ...sections.map((s) => ({ value: s, label: `Section ${s}` }))]}
            />
          ) : null}
          {split ? (
            <span className="text-xs text-muted-foreground">
              Theory /{theoryMax} + practical /{practicalMax} = {maxMarks}
            </span>
          ) : null}
          {readOnly ? null : (
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste /> Paste from Excel
            </Button>
          )}
        </div>

        {/* Phones: one compact card per student. */}
        <ul className="divide-y md:hidden">
          {visible.map((s, i) => {
            const r = rows[s.id];
            return (
              <li key={s.id} className="space-y-2.5 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate font-medium">
                    {s.rollNumber ? <span className="mr-1.5 text-muted-foreground tabular-nums">{s.rollNumber}.</span> : null}
                    {s.name}
                    {sections.length > 1 ? <span className="ml-1.5 text-xs font-normal text-subtle-foreground">{s.sectionName}</span> : null}
                  </p>
                  <span className="shrink-0 text-sm">{gradeBadge(r)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {marksInputs(s, r, i, false)}
                  <div className="ml-auto">{statusSelect(s, r, false)}</div>
                </div>
                <Input aria-label={`Remarks for ${s.name}`} value={r.remarks} disabled={readOnly} onChange={(e) => updateRow(s.id, { remarks: e.target.value })} placeholder="Remarks (optional)" />
              </li>
            );
          })}
        </ul>

        <table className="hidden w-full text-sm md:table">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="w-16 px-5 py-2.5 font-medium">Roll</th>
              <th className="px-3 py-2.5 font-medium">Student</th>
              <th className="px-3 py-2.5 font-medium">{split ? "Theory + practical" : "Marks"}</th>
              <th className="w-24 px-3 py-2.5 font-medium">Grade</th>
              <th className="w-28 px-3 py-2.5 font-medium">Status</th>
              <th className="px-5 py-2.5 font-medium">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.map((s, i) => {
              const r = rows[s.id];
              return (
                <tr key={s.id} className={cn("hover:bg-accent/25", problemOf(r) && "bg-destructive/5")}>
                  <td className="px-5 py-2 text-muted-foreground tabular-nums">{s.rollNumber ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span className="font-medium">{s.name}</span>
                    {sections.length > 1 ? <span className="ml-2 text-xs text-subtle-foreground">{s.sectionName}</span> : null}
                  </td>
                  <td className="px-3 py-2">{marksInputs(s, r, i, true)}</td>
                  <td className="px-3 py-2">{gradeBadge(r)}</td>
                  <td className="px-3 py-2">{statusSelect(s, r, true)}</td>
                  <td className="px-5 py-2">
                    <Input className="h-8" value={r.remarks} disabled={readOnly} onChange={(e) => updateRow(s.id, { remarks: e.target.value })} placeholder="Optional" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {readOnly ? null : (
        <div className="sticky bottom-[calc(var(--mobile-nav-h)+1rem)] z-10">
          <div className="flex items-center justify-between gap-3 rounded-xl border bg-popover/90 px-4 py-3 shadow-overlay backdrop-blur-xl">
            <p className="text-xs text-muted-foreground">
              {dirty ? "Unsaved changes" : "All changes saved"}
              <span className="hidden sm:inline"> · Enter jumps to the next student · blanks stay pending</span>
            </p>
            <Button onClick={handleSubmit} loading={isPending} disabled={!dirty}>
              Save marks
            </Button>
          </div>
        </div>
      )}

      <PasteDialog open={pasteOpen} onOpenChange={setPasteOpen} students={visible} split={split} onApply={applyPaste} />
    </div>
  );
}

function PasteDialog({
  open,
  onOpenChange,
  students,
  split,
  onApply,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  students: Student[];
  split: boolean;
  onApply: (values: Record<string, PastedValue>) => void;
}) {
  const [text, setText] = useState("");
  const parsed = useMemo(
    () => (text.trim() ? parsePastedMarks(text, students.map((s) => ({ id: s.id, name: s.name, rollNumber: s.rollNumber, admissionNumber: s.admissionNumber })), split) : null),
    [text, students, split]
  );
  const count = parsed ? Object.keys(parsed.values).length : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setText("");
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Paste marks</DialogTitle>
          <DialogDescription>
            Copy cells from Excel or Google Sheets. Either one column of marks in the same order as this list, or two columns —
            roll no. (or admission no., or name) then marks{split ? " — then theory and practical" : ""}. Use AB for absent, EX for exempt.
          </DialogDescription>
        </DialogHeader>
        <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={split ? "1\t55\t24\n2\t48\t26\n3\tAB" : "1\t72\n2\t65\n3\tAB"} className="font-mono text-xs" />
        {parsed ? (
          <p className={cn("text-xs", count ? "text-muted-foreground" : "text-amber")}>
            {count
              ? `Will fill ${count} student${count === 1 ? "" : "s"} (${parsed.mode === "keyed" ? "matched by roll / name" : "in list order"}).`
              : "Couldn't read any marks from that."}
            {parsed.unmatched.length ? ` ${parsed.unmatched.length} row${parsed.unmatched.length === 1 ? "" : "s"} skipped: ${parsed.unmatched.slice(0, 3).join("; ")}${parsed.unmatched.length > 3 ? "…" : ""}` : ""}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!count}
            onClick={() => {
              onApply(parsed!.values);
              onOpenChange(false);
              setText("");
              toast.success(`Filled ${count} student${count === 1 ? "" : "s"}. Check them, then save.`);
            }}
          >
            Fill {count || ""} marks
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
