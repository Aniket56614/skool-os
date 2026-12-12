"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveCoScholasticGrades } from "@/actions/co-scholastic";
import { CO_SCHOLASTIC_GRADES } from "@/lib/co-scholastic";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { cn } from "@/lib/utils";

export type CoScholasticRow = { studentId: string; name: string; rollNumber: string | null; sectionName: string; grades: Record<string, string> };

/**
 * One card per student with an A–E picker per area. Cards wrap instead of
 * forming a wide grid, so it works the same on a phone. "Fill all" sets one
 * grade for an area across the visible students, to correct afterwards.
 */
export function CoScholasticEditor({ examId, areas, rows }: { examId: string; areas: { id: string; name: string }[]; rows: CoScholasticRow[] }) {
  const k = (s: string, a: string) => `${s}:${a}`;
  const initial = useMemo(() => Object.fromEntries(rows.flatMap((r) => areas.map((a) => [k(r.studentId, a.id), r.grades[a.id] ?? ""]))), [rows, areas]);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [saved, setSaved] = useState(initial);
  const [section, setSection] = useState("ALL");
  const [isPending, startTransition] = useTransition();
  const sections = useMemo(() => [...new Set(rows.map((r) => r.sectionName))], [rows]);
  const visible = section === "ALL" ? rows : rows.filter((r) => r.sectionName === section);
  const changedKeys = Object.keys(values).filter((key) => (values[key] ?? "") !== (saved[key] ?? ""));

  function save() {
    startTransition(async () => {
      const entries = changedKeys.map((key) => {
        const [studentId, areaId] = key.split(":");
        return { studentId, areaId, grade: values[key] ?? "" };
      });
      const result = await saveCoScholasticGrades(examId, { entries });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        setSaved(values);
      }
    });
  }

  function fillArea(areaId: string, grade: string) {
    setValues((v) => {
      const next = { ...v };
      for (const r of visible) if (!next[k(r.studentId, areaId)]) next[k(r.studentId, areaId)] = grade;
      return next;
    });
  }

  if (areas.length === 0) return <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-5">No co-scholastic areas yet. An exam admin can add them under Exams → Grading scale.</p>;
  if (rows.length === 0) return <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-5">No students you can grade in this class.</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
        {sections.length > 1 ? <SegmentedControl label="Section" value={section} onChange={setSection} options={[{ value: "ALL", label: "All" }, ...sections.map((s) => ({ value: s, label: s }))]} /> : null}
        <p className="text-xs text-subtle-foreground">A Outstanding · B Very good · C Good · D Satisfactory · E Needs improvement</p>
        <Button size="sm" className="ml-auto" onClick={save} loading={isPending} disabled={changedKeys.length === 0}>
          Save grades{changedKeys.length ? ` · ${changedKeys.length}` : ""}
        </Button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 border-b px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        <span>Fill blanks with B:</span>
        {areas.map((a) => (
          <button key={a.id} type="button" className="text-primary hover:underline" onClick={() => fillArea(a.id, "B")}>
            {a.name}
          </button>
        ))}
      </div>
      <ul className="divide-y">
        {visible.map((r) => (
          <li key={r.studentId} className="grid gap-2.5 px-4 py-3 sm:px-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
            <div className="min-w-0">
              <p className="text-sm font-medium">{r.name}</p>
              <p className="text-xs text-subtle-foreground">
                {r.sectionName}
                {r.rollNumber ? ` · Roll ${r.rollNumber}` : ""}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {areas.map((a) => {
                const key = k(r.studentId, a.id);
                return (
                  <div key={a.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 text-xs text-muted-foreground">{a.name}</span>
                    <div role="radiogroup" aria-label={`${a.name} for ${r.name}`} className="flex shrink-0 gap-1">
                      {CO_SCHOLASTIC_GRADES.map((g) => {
                        const on = values[key] === g.grade;
                        return (
                          <button
                            key={g.grade}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            title={g.label}
                            onClick={() => setValues((v) => ({ ...v, [key]: on ? "" : g.grade }))}
                            className={cn("size-8 rounded-md border text-xs font-medium transition-colors pointer-coarse:size-9", on ? "border-primary bg-primary/20 text-foreground" : "border-input text-muted-foreground hover:text-foreground")}
                          >
                            {g.grade}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
