"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, Printer, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { FitSwitch } from "@/components/shared/fit-switch";
import { formatMarks, type ResultSubject, type StudentResult, type SubjectStats } from "@/lib/exam-results";
import { cn } from "@/lib/utils";

type Sort = "roll" | "rank";

/**
 * Class result sheet: one row per student, one column per paper, then total,
 * percentage, grade, rank and result. Filter by section, sort by roll or
 * rank, print or download as CSV.
 */
export function ClassResults({
  title,
  subjects,
  results,
  subjectStats,
  reportCardHref,
}: {
  /** e.g. "Half Yearly — Class 8", used for the print heading and file name. */
  title: string;
  subjects: ResultSubject[];
  results: StudentResult[];
  subjectStats: Record<string, SubjectStats>;
  /** Base path; the student id is appended. */
  reportCardHref: string;
}) {
  const sections = useMemo(() => [...new Set(results.map((r) => r.sectionName))].sort(), [results]);
  const [section, setSection] = useState<string>("ALL");
  const [sort, setSort] = useState<Sort>("roll");

  const rows = useMemo(() => {
    const list = section === "ALL" ? results : results.filter((r) => r.sectionName === section);
    return [...list].sort((a, b) =>
      sort === "rank"
        ? (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name)
        : a.sectionName.localeCompare(b.sectionName) || (a.rollNumber ?? "").localeCompare(b.rollNumber ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name)
    );
  }, [results, section, sort]);

  function downloadCsv() {
    const header = ["Roll", "Name", "Section", ...subjects.map((s) => `${s.subjectName} (/${s.maxMarks})`), "Total", "Max", "%", "Grade", "Rank", "Result"];
    const body = rows.map((r) => [
      r.rollNumber ?? "",
      r.name,
      r.sectionName,
      ...subjects.map((s) => {
        const c = r.cells[s.id];
        return !c?.entered ? "" : c.isExempt ? "EX" : c.isAbsent ? "AB" : formatMarks(c.marksObtained);
      }),
      formatMarks(r.totalObtained),
      formatMarks(r.totalMax),
      r.complete ? r.percentage.toFixed(1) : "",
      r.complete ? r.grade : "",
      r.rank ?? "",
      r.complete ? (r.passed ? "Pass" : "Fail") : "Incomplete",
    ]);
    const csv = [header, ...body].map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\w-]+/g, "-")}-results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (subjects.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-5">Add papers to the date sheet to see results here.</p>;
  }
  if (results.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-muted-foreground sm:px-5">No active students in this class.</p>;
  }

  return (
    <div id="class-results-print">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 print:hidden sm:px-5">
        {sections.length > 1 ? (
          <SegmentedControl
            label="Section"
            value={section}
            onChange={setSection}
            options={[{ value: "ALL", label: "All" }, ...sections.map((s) => ({ value: s, label: s }))]}
          />
        ) : null}
        <SegmentedControl
          label="Sort by"
          value={sort}
          onChange={setSort}
          options={[
            { value: "roll", label: "Roll no." },
            { value: "rank", label: "Rank" },
          ]}
        />
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={downloadCsv}>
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
        <table className="w-full min-w-max border-collapse text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="sticky left-0 z-10 bg-card px-4 py-2.5 font-medium sm:px-5">Student</th>
              {subjects.map((s) => (
                <th key={s.id} className="px-3 py-2.5 text-right font-medium">
                  <span className="block text-foreground">{s.subjectName}</span>
                  <span className="font-normal tabular-nums">/{formatMarks(s.maxMarks)}</span>
                </th>
              ))}
              <th className="border-l px-3 py-2.5 text-right font-medium">Total</th>
              <th className="px-3 py-2.5 text-right font-medium">%</th>
              <th className="px-3 py-2.5 text-center font-medium">Grade</th>
              <th className="px-3 py-2.5 text-center font-medium">Rank</th>
              <th className="px-4 py-2.5 text-right font-medium sm:px-5">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className="group hover:bg-accent/30">
                <td className="sticky left-0 z-10 bg-card px-4 py-2 group-hover:bg-accent/30 sm:px-5">
                  <Link href={`${reportCardHref}/${r.id}`} className="block max-w-56 hover:underline">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="block text-xs text-subtle-foreground">
                      {r.sectionName}
                      {r.rollNumber ? ` · Roll ${r.rollNumber}` : ""}
                    </span>
                  </Link>
                </td>
                {subjects.map((s) => {
                  const c = r.cells[s.id];
                  return (
                    <td
                      key={s.id}
                      className={cn(
                        "px-3 py-2 text-right tabular-nums",
                        !c?.entered && "text-subtle-foreground",
                        c?.entered && !c.isExempt && !c.passed && "text-rose"
                      )}
                    >
                      {!c?.entered ? "·" : c.isExempt ? <span className="text-xs text-subtle-foreground">EX</span> : c.isAbsent ? <span className="text-xs font-medium">AB</span> : formatMarks(c.marksObtained)}
                    </td>
                  );
                })}
                <td className="border-l px-3 py-2 text-right font-medium tabular-nums">{formatMarks(r.totalObtained)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.complete ? r.percentage.toFixed(1) : "—"}</td>
                <td className="px-3 py-2 text-center font-medium">{r.complete ? r.grade : "—"}</td>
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
                    <span className={cn("text-xs font-semibold", r.passed ? "text-emerald" : "text-rose")}>{r.passed ? "Pass" : "Fail"}</span>
                  ) : (
                    <span className="text-xs text-subtle-foreground">Incomplete</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 text-xs text-muted-foreground">
            <tr>
              <td className="sticky left-0 z-10 bg-card px-4 py-2 sm:px-5">Class average</td>
              {subjects.map((s) => (
                <td key={s.id} className="px-3 py-2 text-right tabular-nums">
                  {subjectStats[s.id]?.average !== null ? formatMarks(Math.round(subjectStats[s.id].average! * 10) / 10) : "—"}
                </td>
              ))}
              <td colSpan={5} className="border-l" />
            </tr>
            <tr>
              <td className="sticky left-0 z-10 bg-card px-4 py-2 sm:px-5">Highest</td>
              {subjects.map((s) => (
                <td key={s.id} className="px-3 py-2 text-right tabular-nums">
                  {formatMarks(subjectStats[s.id]?.highest)}
                </td>
              ))}
              <td colSpan={5} className="border-l" />
            </tr>
            <tr>
              <td className="sticky left-0 z-10 bg-card px-4 py-2 sm:px-5">Passed</td>
              {subjects.map((s) => (
                <td key={s.id} className="px-3 py-2 text-right tabular-nums">
                  {subjectStats[s.id]?.entered ? `${subjectStats[s.id].passed}/${subjectStats[s.id].entered}` : "—"}
                </td>
              ))}
              <td colSpan={5} className="border-l" />
            </tr>
          </tfoot>
        </table>
        }
        cards={
          <div>
            <ul className="divide-y">
              {rows.map((r) => (
                <li key={r.id} className="px-4 py-3 sm:px-5">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`${reportCardHref}/${r.id}`} className="min-w-0 hover:underline">
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-xs text-subtle-foreground">
                        {r.sectionName}
                        {r.rollNumber ? ` · Roll ${r.rollNumber}` : ""}
                      </span>
                    </Link>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold tabular-nums">
                        {r.complete ? `${r.percentage.toFixed(1)}%` : "—"}
                        {r.complete ? <span className="ml-1.5 font-medium text-muted-foreground">{r.grade}</span> : null}
                      </p>
                      <p className="text-xs">
                        {r.complete ? (
                          <span className={cn("font-semibold", r.passed ? "text-emerald" : "text-rose")}>{r.passed ? "Pass" : "Fail"}</span>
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
                  <dl className="mt-2 grid grid-cols-2 gap-1.5 min-[360px]:grid-cols-3 sm:grid-cols-4">
                    {subjects.map((s) => {
                      const c = r.cells[s.id];
                      return (
                        <div key={s.id} className="rounded-md bg-muted/40 px-2 py-1.5">
                          <dt className="text-[0.6875rem] leading-tight text-subtle-foreground">{s.subjectName}</dt>
                          <dd
                            className={cn(
                              "text-sm tabular-nums",
                              !c?.entered && "text-subtle-foreground",
                              c?.entered && !c.isExempt && !c.passed && "text-rose"
                            )}
                          >
                            {!c?.entered ? "·" : c.isExempt ? "EX" : c.isAbsent ? "AB" : formatMarks(c.marksObtained)}
                            <span className="text-xs text-subtle-foreground">/{formatMarks(s.maxMarks)}</span>
                          </dd>
                        </div>
                      );
                    })}
                    <div className="rounded-md bg-muted/40 px-2 py-1.5">
                      <dt className="text-[0.6875rem] leading-tight text-subtle-foreground">Total</dt>
                      <dd className="text-sm font-medium tabular-nums">
                        {formatMarks(r.totalObtained)}
                        <span className="text-xs font-normal text-subtle-foreground">/{formatMarks(r.totalMax)}</span>
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="border-t-2 px-4 py-3 sm:px-5">
              <p className="text-label mb-2">Class summary</p>
              <ul className="divide-y text-xs">
                {subjects.map((s) => {
                  const st = subjectStats[s.id];
                  return (
                    <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-1.5">
                      <span className="font-medium text-foreground">{s.subjectName}</span>
                      <span className="text-right text-muted-foreground tabular-nums">
                        Avg {st?.average !== null && st?.average !== undefined ? formatMarks(Math.round(st.average * 10) / 10) : "—"} · High {formatMarks(st?.highest)} · Passed{" "}
                        {st?.entered ? `${st.passed}/${st.entered}` : "—"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        }
      />

      <style>{`
        @media print {
          body * { visibility: hidden; }
          #class-results-print, #class-results-print * { visibility: visible; }
          #class-results-print { position: absolute; left: 0; top: 0; width: 100%; }
        }
      `}</style>
    </div>
  );
}
