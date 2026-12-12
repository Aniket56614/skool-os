"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { duplicateExam, remindMarkers, saveExamRemarks } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { BellRing, Copy } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Who still owes marks                                                */
/* ------------------------------------------------------------------ */

export type MarkerRow = { staffId: string; name: string; papers: { examSubjectId: string; label: string; missing: number }[] };

export function MarkersPanel({ examId, markers }: { examId: string; markers: MarkerRow[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function remind(staffIds?: string[]) {
    setPending(staffIds?.[0] ?? "all");
    startTransition(async () => {
      const result = await remindMarkers(examId, staffIds);
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Reminder sent.");
      setPending(null);
    });
  }

  return (
    <div>
      <ul className="divide-y">
        {markers.map((m) => {
          const missing = m.papers.reduce((a, p) => a + p.missing, 0);
          return (
            <li key={m.staffId} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <PersonAvatar name={m.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {m.name} <span className="font-normal text-muted-foreground">· {missing} mark{missing === 1 ? "" : "s"}</span>
                </p>
                <p className="truncate text-xs text-subtle-foreground">{m.papers.map((p) => `${p.label} (${p.missing})`).join(" · ")}</p>
              </div>
              <Button size="sm" variant="ghost" loading={pending === m.staffId} onClick={() => remind([m.staffId])} aria-label={`Remind ${m.name}`}>
                <BellRing /> <span className="max-sm:hidden">Remind</span>
              </Button>
            </li>
          );
        })}
      </ul>
      {markers.length > 1 ? (
        <div className="border-t px-4 py-3 sm:px-5">
          <Button size="sm" variant="outline" loading={pending === "all"} onClick={() => remind()}>
            <BellRing /> Remind all {markers.length}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Duplicate exam                                                      */
/* ------------------------------------------------------------------ */

export function DuplicateExamButton({
  examId,
  examName,
  examType,
  startDate,
  endDate,
  academicYears,
  defaultYearId,
}: {
  examId: string;
  examName: string;
  examType: string;
  startDate: string;
  endDate: string;
  academicYears: { id: string; name: string }[];
  defaultYearId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Copy /> Duplicate
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          {open ? (
            <DuplicateForm
              examId={examId}
              examName={examName}
              examType={examType}
              startDate={startDate}
              endDate={endDate}
              academicYears={academicYears}
              defaultYearId={defaultYearId}
              onDone={() => setOpen(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DuplicateForm({
  examId,
  examName,
  examType,
  startDate,
  endDate,
  academicYears,
  defaultYearId,
  onDone,
}: {
  examId: string;
  examName: string;
  examType: string;
  startDate: string;
  endDate: string;
  academicYears: { id: string; name: string }[];
  defaultYearId: string;
  onDone: () => void;
}) {
  const router = useRouter();
  const spanDays = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000);
  const [name, setName] = useState(`${examName} (copy)`);
  const [yearId, setYearId] = useState(defaultYearId);
  const [start, setStart] = useState(startDate);
  const [end, setEnd] = useState(endDate);
  const [isPending, startTransition] = useTransition();

  function pickStart(v: string) {
    setStart(v);
    // Keep the same length of window by default.
    if (v) setEnd(new Date(Date.parse(`${v}T00:00:00Z`) + spanDays * 86_400_000).toISOString().slice(0, 10));
  }

  function save() {
    startTransition(async () => {
      const result = await duplicateExam(examId, { name, examType, academicYearId: yearId, startDate: new Date(start), endDate: new Date(end) });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Copied.");
      onDone();
      if (result.examId) router.push(`/exams/${result.examId}`);
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Duplicate exam</DialogTitle>
        <DialogDescription>Copies every paper — classes, subjects, marks scheme, times and rooms — into a new draft. Paper dates move with the new start date. No marks are copied.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="dup-name">Name</Label>
          <Input id="dup-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Academic year</Label>
          <Select value={yearId} onValueChange={(v) => v && setYearId(v)}>
            <SelectTrigger className="w-full">
              <SelectValue>{(v: string) => academicYears.find((y) => y.id === v)?.name ?? "Select year"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {academicYears.map((y) => (
                <SelectItem key={y.id} value={y.id}>
                  {y.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="dup-start">Starts</Label>
            <Input id="dup-start" type="date" value={start} onChange={(e) => pickStart(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dup-end">Ends</Label>
            <Input id="dup-end" type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button onClick={save} loading={isPending} disabled={!name.trim() || !start || !end}>
          Create copy
        </Button>
      </DialogFooter>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Report-card remarks                                                 */
/* ------------------------------------------------------------------ */

export type RemarkRow = { studentId: string; name: string; rollNumber: string | null; sectionName: string; remark: string; summary: string };

const PHRASES = [
  "Excellent work this term — keep it up.",
  "Good progress. Can aim higher with regular revision.",
  "Works hard and participates well in class.",
  "Needs to practise more and complete work on time.",
  "Capable of much better results with more focus.",
];

/** The class teacher's remark for each student, printed on the report card. */
export function RemarksEditor({ examId, rows }: { examId: string; rows: RemarkRow[] }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.studentId, r.remark])));
  const [saved, setSaved] = useState(values);
  const [focus, setFocus] = useState<string | null>(null);
  const [section, setSection] = useState("ALL");
  const [isPending, startTransition] = useTransition();
  const sections = useMemo(() => [...new Set(rows.map((r) => r.sectionName))], [rows]);
  const visible = section === "ALL" ? rows : rows.filter((r) => r.sectionName === section);
  const changed = rows.filter((r) => (values[r.studentId] ?? "") !== (saved[r.studentId] ?? ""));

  function save() {
    startTransition(async () => {
      const result = await saveExamRemarks(examId, { entries: changed.map((r) => ({ studentId: r.studentId, remark: values[r.studentId] ?? "" })) });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        setSaved(values);
      }
    });
  }

  if (rows.length === 0) return <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-5">No students you can write remarks for in this class.</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
        {sections.length > 1 ? (
          <SegmentedControl label="Section" value={section} onChange={setSection} options={[{ value: "ALL", label: "All" }, ...sections.map((s) => ({ value: s, label: s }))]} />
        ) : null}
        <p className="text-xs text-subtle-foreground">Printed on each report card. Tap a suggestion to fill it in.</p>
        <Button size="sm" className="ml-auto" onClick={save} loading={isPending} disabled={changed.length === 0}>
          Save remarks{changed.length ? ` · ${changed.length}` : ""}
        </Button>
      </div>
      <ul className="divide-y">
        {visible.map((r) => (
          <li key={r.studentId} className="grid gap-2 px-4 py-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:px-5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{r.name}</p>
              <p className="text-xs text-subtle-foreground">
                {r.sectionName}
                {r.rollNumber ? ` · Roll ${r.rollNumber}` : ""} · {r.summary}
              </p>
            </div>
            <div className="space-y-1.5">
              <Textarea
                rows={2}
                maxLength={500}
                value={values[r.studentId] ?? ""}
                onFocus={() => setFocus(r.studentId)}
                onChange={(e) => setValues((v) => ({ ...v, [r.studentId]: e.target.value }))}
                placeholder="Remark for the report card"
                aria-label={`Remark for ${r.name}`}
              />
              {focus === r.studentId ? (
                <div className="flex flex-wrap gap-1">
                  {PHRASES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setValues((v) => ({ ...v, [r.studentId]: p }))}
                      className="rounded-full border px-2 py-0.5 text-[0.6875rem] text-muted-foreground hover:border-border-strong hover:text-foreground"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
