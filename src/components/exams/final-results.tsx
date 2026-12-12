"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { saveFinalResultScheme } from "@/actions/exams";
import { FitSwitch } from "@/components/shared/fit-switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Panel } from "@/components/shared/panel";
import { cn } from "@/lib/utils";
import { Download, Printer, Scale, Trophy } from "lucide-react";

type Option = { id: string; name: string };

export function FinalPicker({ years, classes, yearId, classId }: { years: Option[]; classes: Option[]; yearId: string; classId: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  function go(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.push(`${pathname}?${next.toString()}`);
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Select value={yearId} onValueChange={(v) => v && go({ year: v, class: null })}>
        <SelectTrigger size="sm" aria-label="Academic year" className="w-36">
          <SelectValue>{(v: string) => years.find((y) => y.id === v)?.name ?? "Year"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {years.map((y) => (
            <SelectItem key={y.id} value={y.id}>
              {y.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {classes.length ? (
        <Select value={classId ?? ""} onValueChange={(v) => v && go({ class: v })}>
          <SelectTrigger size="sm" aria-label="Class" className="w-40">
            <SelectValue placeholder="Pick a class">{(v: string) => classes.find((c) => c.id === v)?.name ?? "Pick a class"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {classes.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

/** Weights for each of the year's exams; must add up to 100. */
export function SchemeEditor({ yearId, exams, weights }: { yearId: string; exams: (Option & { status: string })[]; weights: Record<string, number> }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(exams.map((e) => [e.id, weights[e.id] ? String(weights[e.id]) : ""])));
  const [isPending, startTransition] = useTransition();
  const total = Object.values(values).reduce((a, v) => a + (Number(v) || 0), 0);
  const ok = Math.abs(total - 100) < 0.01;

  function save() {
    startTransition(async () => {
      const result = await saveFinalResultScheme({
        academicYearId: yearId,
        weights: exams.filter((e) => Number(values[e.id]) > 0).map((e) => ({ examId: e.id, weight: Number(values[e.id]) })),
      });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Saved.");
    });
  }

  return (
    <Panel icon={Scale} title="How the year adds up" description="Give each exam a share of the final result. Leave an exam blank to leave it out.">
      {exams.length === 0 ? (
        <p className="text-sm text-muted-foreground">No exams in this academic year yet.</p>
      ) : (
        <div className="space-y-4">
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {exams.map((e) => (
              <li key={e.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm">
                  {e.name}
                  {e.status !== "COMPLETED" ? <span className="block text-xs text-subtle-foreground">results not out yet</span> : null}
                </span>
                <Input
                  aria-label={`${e.name} weight`}
                  type="number"
                  min={0}
                  max={100}
                  value={values[e.id]}
                  onChange={(ev) => setValues((v) => ({ ...v, [e.id]: ev.target.value }))}
                  className="h-8 w-20 tabular-nums"
                  placeholder="0"
                />
                <span className="text-xs text-muted-foreground">%</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <span className={cn("text-sm tabular-nums", ok ? "text-emerald" : "text-amber")}>Total {total}%{ok ? "" : " — must be 100%"}</span>
            <Button size="sm" className="ml-auto" onClick={save} loading={isPending} disabled={!ok}>
              Save weights
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

export type FinalTableRow = {
  studentId: string;
  name: string;
  rollNumber: string | null;
  sectionName: string;
  perExam: Record<string, number | null>;
  weighted: number;
  grade: string;
  complete: boolean;
  promoted: boolean;
  rank: number | null;
};

export function FinalResultsTable({ title, exams, rows }: { title: string; exams: (Option & { weight: number })[]; rows: FinalTableRow[] }) {
  const [sort, setSort] = useState<"roll" | "rank">("roll");
  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) =>
        sort === "rank"
          ? (a.rank ?? Infinity) - (b.rank ?? Infinity)
          : a.sectionName.localeCompare(b.sectionName) || (a.rollNumber ?? "").localeCompare(b.rollNumber ?? "", undefined, { numeric: true })
      ),
    [rows, sort]
  );
  const promoted = rows.filter((r) => r.promoted).length;
  const complete = rows.filter((r) => r.complete).length;

  function csv() {
    const header = ["Roll", "Name", "Section", ...exams.map((e) => `${e.name} (${e.weight}%)`), "Final %", "Grade", "Rank", "Result"];
    const body = sorted.map((r) => [
      r.rollNumber ?? "",
      r.name,
      r.sectionName,
      ...exams.map((e) => (r.perExam[e.id] === null ? "" : r.perExam[e.id]!.toFixed(1))),
      r.weighted.toFixed(1),
      r.grade,
      r.rank ?? "",
      r.complete ? (r.promoted ? "Promoted" : "Not promoted") : "Incomplete",
    ]);
    const text = [header, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\w-]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section id="final-print" className="surface overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 print:hidden sm:px-5">
        <p className="text-sm">
          <span className="text-metric text-lg">{promoted}</span>
          <span className="text-muted-foreground">
            {" "}
            of {rows.length} promoted
            {complete < rows.length ? ` · ${rows.length - complete} incomplete` : ""}
          </span>
        </p>
        <div className="ml-auto flex flex-wrap justify-end gap-1">
          <Button size="sm" variant={sort === "roll" ? "secondary" : "ghost"} onClick={() => setSort("roll")}>
            Roll no.
          </Button>
          <Button size="sm" variant={sort === "rank" ? "secondary" : "ghost"} onClick={() => setSort("rank")}>
            Rank
          </Button>
          <Button size="sm" variant="ghost" onClick={csv}>
            <Download /> CSV
          </Button>
          <Button size="sm" variant="ghost" onClick={() => window.print()}>
            <Printer /> Print
          </Button>
        </div>
      </div>
      <h2 className="hidden px-1 pb-3 text-lg font-semibold print:block">{title}</h2>
      <FitSwitch
        table={
        <table className="w-full min-w-max text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="sticky left-0 z-10 bg-card px-4 py-2.5 font-medium sm:px-5">Student</th>
              {exams.map((e) => (
                <th key={e.id} className="px-3 py-2.5 text-right font-medium">
                  <span className="block text-foreground">{e.name}</span>
                  <span className="font-normal">{e.weight}%</span>
                </th>
              ))}
              <th className="border-l px-3 py-2.5 text-right font-medium">Final %</th>
              <th className="px-3 py-2.5 text-center font-medium">Grade</th>
              <th className="px-3 py-2.5 text-center font-medium">Rank</th>
              <th className="px-4 py-2.5 text-right font-medium sm:px-5">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {sorted.map((r) => (
              <tr key={r.studentId} className="hover:bg-accent/30">
                <td className="sticky left-0 z-10 bg-card px-4 py-2 sm:px-5">
                  <span className="block max-w-56 truncate font-medium">{r.name}</span>
                  <span className="block text-xs text-subtle-foreground">
                    {r.sectionName}
                    {r.rollNumber ? ` · Roll ${r.rollNumber}` : ""}
                  </span>
                </td>
                {exams.map((e) => (
                  <td key={e.id} className={cn("px-3 py-2 text-right tabular-nums", r.perExam[e.id] === null && "text-subtle-foreground")}>
                    {r.perExam[e.id] === null ? "—" : r.perExam[e.id]!.toFixed(1)}
                  </td>
                ))}
                <td className="border-l px-3 py-2 text-right font-semibold tabular-nums">{r.weighted.toFixed(1)}</td>
                <td className="px-3 py-2 text-center font-medium">{r.grade}</td>
                <td className="px-3 py-2 text-center tabular-nums">
                  {r.rank === 1 ? (
                    <span className="tone-amber inline-flex items-center gap-1 text-tone">
                      <Trophy aria-label="Top of class" className="size-3.5" />1
                    </span>
                  ) : (
                    (r.rank ?? "—")
                  )}
                </td>
                <td className="px-4 py-2 text-right sm:px-5">
                  {r.complete ? (
                    <span className={cn("text-xs font-semibold", r.promoted ? "text-emerald" : "text-rose")}>{r.promoted ? "Promoted" : "Not promoted"}</span>
                  ) : (
                    <span className="text-xs text-subtle-foreground">Incomplete</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        }
        cards={
          <ul className="divide-y">
            {sorted.map((r) => (
              <li key={r.studentId} className="px-4 py-3 sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-subtle-foreground">
                      {r.sectionName}
                      {r.rollNumber ? ` · Roll ${r.rollNumber}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums">
                      {r.weighted.toFixed(1)}%<span className="ml-1.5 font-medium text-muted-foreground">{r.grade}</span>
                    </p>
                    <p className="text-xs">
                      {r.complete ? (
                        <span className={cn("font-semibold", r.promoted ? "text-emerald" : "text-rose")}>{r.promoted ? "Promoted" : "Not promoted"}</span>
                      ) : (
                        <span className="text-subtle-foreground">Incomplete</span>
                      )}
                      {r.rank ? (
                        <span className={cn("ml-1.5 tabular-nums", r.rank === 1 ? "tone-amber text-tone" : "text-muted-foreground")}>
                          {r.rank === 1 ? <Trophy aria-hidden className="mr-0.5 inline size-3 align-[-1px]" /> : null}Rank {r.rank}
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {exams.map((e) => (
                    <div key={e.id} className="rounded-md bg-muted/40 px-2 py-1.5">
                      <dt className="text-[0.6875rem] leading-tight text-subtle-foreground">
                        {e.name} · {e.weight}%
                      </dt>
                      <dd className={cn("text-sm tabular-nums", r.perExam[e.id] === null && "text-subtle-foreground")}>
                        {r.perExam[e.id] === null ? "—" : `${r.perExam[e.id]!.toFixed(1)}%`}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        }
      />
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #final-print, #final-print * { visibility: visible; }
          #final-print { position: absolute; left: 0; top: 0; width: 100%; }
        }
      `}</style>
    </section>
  );
}
