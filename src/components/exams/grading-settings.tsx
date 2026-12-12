"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveGradingPolicy } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel } from "@/components/shared/panel";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { DEFAULT_GRADE_BANDS, gradeForPercentage, type GradeBand, type PassRule } from "@/lib/grading";
import { cn } from "@/lib/utils";
import { Award, Plus, RotateCcw, Scale, Trash2 } from "lucide-react";

type Row = { key: number; min: string; grade: string; fail: boolean };

const PRESETS: { label: string; bands: GradeBand[] }[] = [
  { label: "CBSE (A1–E)", bands: DEFAULT_GRADE_BANDS },
  {
    label: "Letter (A–F)",
    bands: [
      { min: 90, grade: "A" },
      { min: 80, grade: "B" },
      { min: 70, grade: "C" },
      { min: 60, grade: "D" },
      { min: 40, grade: "E" },
      { min: 0, grade: "F", fail: true },
    ],
  },
  {
    label: "Divisions",
    bands: [
      { min: 75, grade: "Distinction" },
      { min: 60, grade: "First" },
      { min: 45, grade: "Second" },
      { min: 33, grade: "Third" },
      { min: 0, grade: "Fail", fail: true },
    ],
  },
];

let nextKey = 1;
const toRows = (bands: GradeBand[]): Row[] => bands.map((b) => ({ key: nextKey++, min: String(b.min), grade: b.grade, fail: !!b.fail }));

export function GradingSettings({ bands, passRule, passPercent }: { bands: GradeBand[]; passRule: PassRule; passPercent: number }) {
  const [rows, setRows] = useState<Row[]>(() => toRows(bands));
  const [rule, setRule] = useState<PassRule>(passRule);
  const [percent, setPercent] = useState(String(passPercent));
  const [isPending, startTransition] = useTransition();

  const sorted = useMemo(() => [...rows].sort((a, b) => Number(b.min) - Number(a.min)), [rows]);
  const asBands: GradeBand[] = sorted.filter((r) => r.grade.trim() && r.min !== "").map((r) => ({ min: Number(r.min), grade: r.grade.trim(), fail: r.fail }));
  const problems = [
    !rows.some((r) => r.min !== "" && Number(r.min) === 0) && "One grade must start at 0%.",
    new Set(rows.map((r) => Number(r.min))).size !== rows.length && "Two grades start at the same percentage.",
    new Set(rows.map((r) => r.grade.trim().toLowerCase())).size !== rows.length && "Grade names must be different.",
    rows.some((r) => !r.grade.trim()) && "Name every grade.",
  ].filter(Boolean) as string[];

  function update(key: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function save() {
    startTransition(async () => {
      const result = await saveGradingPolicy({
        bands: rows.map((r) => ({ min: Number(r.min), grade: r.grade, fail: r.fail })),
        passRule: rule,
        passPercent: Number(percent),
      });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Saved.");
    });
  }

  return (
    <div className="grid max-w-5xl grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="space-y-4">
        <Panel
          icon={Award}
          title="Grade bands"
          description="A percentage gets the first grade whose start it reaches"
          action={
            <div className="flex flex-wrap justify-end gap-1">
              {PRESETS.map((p) => (
                <Button key={p.label} size="sm" variant="ghost" onClick={() => setRows(toRows(p.bands))}>
                  {p.label}
                </Button>
              ))}
            </div>
          }
          flush
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-2 pl-4 font-medium sm:px-5">Grade</th>
                <th className="px-2 py-2 font-medium sm:px-3">From %</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Range</th>
                <th className="px-2 py-2 font-medium sm:px-3">
                  <span className="sm:hidden">Fail</span>
                  <span className="hidden sm:inline">Counts as fail</span>
                </th>
                <th className="w-12 py-2 pr-4 pl-2 sm:px-5" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {sorted.map((r, i) => {
                const upper = i === 0 ? 100 : Number(sorted[i - 1].min);
                return (
                  <tr key={r.key}>
                    <td className="py-2 pr-2 pl-4 sm:px-5">
                      <Input aria-label="Grade name" value={r.grade} maxLength={10} onChange={(e) => update(r.key, { grade: e.target.value })} className="h-8 w-full max-w-28 min-w-14" />
                    </td>
                    <td className="px-2 py-2 sm:px-3">
                      <Input aria-label={`${r.grade} starts at`} type="number" min={0} max={100} value={r.min} onChange={(e) => update(r.key, { min: e.target.value })} className="h-8 w-full max-w-20 min-w-14 tabular-nums" />
                      <span className="mt-0.5 block text-[0.6875rem] text-muted-foreground tabular-nums sm:hidden">
                        {r.min}–{i === 0 ? 100 : `<${upper}`}%
                      </span>
                    </td>
                    <td className="hidden px-3 py-2 text-xs text-muted-foreground tabular-nums sm:table-cell">
                      {r.min}–{i === 0 ? 100 : `<${upper}`}%
                    </td>
                    <td className="px-2 py-2 sm:px-3">
                      <Checkbox checked={r.fail} aria-label={`${r.grade} is a failing grade`} onCheckedChange={(on) => update(r.key, { fail: on === true })} />
                    </td>
                    <td className="py-2 pr-4 pl-2 sm:px-5">
                      <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.grade}`} disabled={rows.length <= 2} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex gap-2 border-t px-4 py-3 sm:px-5">
            <Button size="sm" variant="outline" onClick={() => setRows((rs) => [...rs, { key: nextKey++, min: "", grade: "", fail: false }])} disabled={rows.length >= 15}>
              <Plus /> Add grade
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRows(toRows(DEFAULT_GRADE_BANDS))}>
              <RotateCcw /> Standard scale
            </Button>
          </div>
        </Panel>

        <Panel icon={Scale} title="Passing" description="How pass or fail is decided for a whole exam">
          <div className="space-y-4">
            <SegmentedControl
              label="Pass rule"
              value={rule}
              onChange={setRule}
              options={[
                { value: "EACH_SUBJECT", label: "Pass every subject" },
                { value: "AGGREGATE", label: "Overall percentage" },
              ]}
            />
            <p className="text-sm text-muted-foreground">
              {rule === "EACH_SUBJECT"
                ? "A student fails if any paper is below its own passing marks, even with a good overall score."
                : "Only the overall percentage counts — a weak paper is made up for by the others."}
            </p>
            <div className="space-y-2">
              <Label htmlFor="pass-percent">{rule === "AGGREGATE" ? "Overall % needed to pass" : "Overall % needed for promotion (final results)"}</Label>
              <Input id="pass-percent" type="number" min={0} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} className="w-28" />
            </div>
          </div>
        </Panel>
      </div>

      <div className="space-y-4 lg:sticky lg:top-20">
        <Panel title="Preview">
          <ul className="space-y-1.5 text-sm">
            {[95, 84, 67, 52, 38, 20].map((p) => {
              const g = asBands.length ? gradeForPercentage(p, asBands) : "—";
              const fail = asBands.find((b) => b.grade === g)?.fail;
              return (
                <li key={p} className="flex items-center justify-between">
                  <span className="text-muted-foreground tabular-nums">{p}%</span>
                  <span className={cn("font-medium", fail && "text-rose")}>{g}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel>
          <div className="space-y-3">
            {problems.length ? (
              <ul className="space-y-1 text-xs text-amber">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-subtle-foreground">Applies straight away to every exam&apos;s results, report cards and final results.</p>
            )}
            <Button className="w-full" onClick={save} loading={isPending} disabled={problems.length > 0}>
              Save grading
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}
