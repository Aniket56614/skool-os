"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarRange, ChevronRight, ClipboardList, PenLine, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/shared/empty-state";
import { Meter } from "@/components/shared/profile";
import { StatusBadge } from "@/components/shared/status-badge";
import type { ExamStatusValue } from "@/lib/validations/exam";
import { cn } from "@/lib/utils";

export type BoardPaper = {
  id: string;
  classId: string;
  className: string;
  classOrder: number;
  subjectName: string;
  dateLabel: string | null;
  entered: number;
  total: number;
  /** Teachers: where to enter marks for this paper (absent when locked). */
  marksHref?: string;
};

export type BoardExam = {
  id: string;
  name: string;
  examType: string | null;
  status: ExamStatusValue;
  yearId: string;
  yearName: string;
  rangeLabel: string;
  daysToStart: number;
  daysToEnd: number;
  papers: BoardPaper[];
};

const ALL = "__all";
const STATUS_LABEL: Record<ExamStatusValue, string> = { DRAFT: "Draft", SCHEDULED: "Scheduled", ONGOING: "Ongoing", COMPLETED: "Results out" };

const GROUPS = [
  { key: "now", title: "In progress", match: (e: BoardExam) => e.status === "ONGOING" },
  { key: "next", title: "Upcoming", match: (e: BoardExam) => e.status === "DRAFT" || e.status === "SCHEDULED" },
  { key: "done", title: "Completed", match: (e: BoardExam) => e.status === "COMPLETED" },
] as const;

function when(e: BoardExam) {
  if (e.status === "COMPLETED") return null;
  if (e.daysToStart > 1) return `Starts in ${e.daysToStart} days`;
  if (e.daysToStart === 1) return "Starts tomorrow";
  if (e.daysToStart === 0) return "Starts today";
  if (e.daysToEnd >= 0) return e.daysToEnd === 0 ? "Last day today" : `${e.daysToEnd} day${e.daysToEnd === 1 ? "" : "s"} left`;
  return "Window over";
}

/**
 * Exam overview for staff, class-wise: filter to one class (or year) and every
 * card narrows to that class's papers and marks. `teacher` cards list the
 * viewer's own papers with an Enter-marks link each.
 */
export function ExamBoard({ exams, teacher = false, defaultYearId }: { exams: BoardExam[]; teacher?: boolean; defaultYearId?: string }) {
  const [classF, setClassF] = useState(ALL);
  const [yearF, setYearF] = useState(defaultYearId && exams.some((e) => e.yearId === defaultYearId) ? defaultYearId : ALL);
  const [query, setQuery] = useState("");

  const years = useMemo(() => [...new Map(exams.map((e) => [e.yearId, e.yearName])).entries()], [exams]);
  const classes = useMemo(() => {
    const all = new Map<string, { name: string; order: number }>();
    for (const e of exams) for (const p of e.papers) all.set(p.classId, { name: p.className, order: p.classOrder });
    return [...all.entries()].sort((a, b) => a[1].order - b[1].order || a[1].name.localeCompare(b[1].name, undefined, { numeric: true }));
  }, [exams]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exams
      .filter((e) => yearF === ALL || e.yearId === yearF)
      .filter((e) => !q || [e.name, e.examType ?? ""].some((s) => s.toLowerCase().includes(q)))
      .map((e) => ({ ...e, papers: classF === ALL ? e.papers : e.papers.filter((p) => p.classId === classF) }))
      .filter((e) => classF === ALL || e.papers.length > 0);
  }, [exams, yearF, classF, query]);

  const filtersOn = classF !== ALL || yearF !== (defaultYearId ?? ALL) || query !== "";

  return (
    <div className="space-y-5">
      <div className="surface flex flex-col gap-2 p-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:w-64">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search exams" aria-label="Search exams" className="h-8 pl-8" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {classes.length > 1 ? (
            <Select value={classF} onValueChange={(v) => v && setClassF(v)}>
              <SelectTrigger size="sm" aria-label="Class" className={cn("w-full sm:w-40", classF !== ALL && "border-primary/50")}>
                <SelectValue>{(v: string) => (v === ALL ? "All classes" : (classes.find(([id]) => id === v)?.[1].name ?? "Class"))}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All classes</SelectItem>
                {classes.map(([id, c]) => (
                  <SelectItem key={id} value={id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {years.length > 1 ? (
            <Select value={yearF} onValueChange={(v) => v && setYearF(v)}>
              <SelectTrigger size="sm" aria-label="Academic year" className="w-full sm:w-36">
                <SelectValue>{(v: string) => (v === ALL ? "All years" : (years.find(([id]) => id === v)?.[1] ?? "Year"))}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All years</SelectItem>
                {years.map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        {filtersOn ? (
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground sm:ml-auto"
            onClick={() => {
              setClassF(ALL);
              setYearF(defaultYearId ?? ALL);
              setQuery("");
            }}
          >
            <X /> Reset
          </Button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No matching exams" description="Try another class or year, or clear the search." />
      ) : (
        GROUPS.map((g) => {
          const list = filtered.filter(g.match);
          if (list.length === 0) return null;
          // Upcoming and in-progress: soonest first. Completed: most recent first.
          list.sort((a, b) => (g.key === "done" ? b.daysToStart - a.daysToStart : a.daysToStart - b.daysToStart));
          return (
            <section key={g.key} aria-label={g.title}>
              <h2 className="text-label mb-2.5 flex items-center gap-2">
                {g.title}
                <span className="text-subtle-foreground tabular-nums">{list.length}</span>
              </h2>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {list.map((e) => (
                  <ExamCard key={e.id} exam={e} classId={classF === ALL ? null : classF} teacher={teacher} />
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}

function ExamCard({ exam, classId, teacher }: { exam: BoardExam; classId: string | null; teacher: boolean }) {
  const entered = exam.papers.reduce((a, p) => a + Math.min(p.entered, p.total), 0);
  const total = exam.papers.reduce((a, p) => a + p.total, 0);
  const pct = total ? (entered / total) * 100 : 0;
  const classNames = [...new Map(exam.papers.map((p) => [p.classId, p.className])).values()];
  const href = `/exams/${exam.id}${classId ? `?class=${classId}` : ""}`;
  const soon = when(exam);
  const showMarks = exam.status === "ONGOING" || exam.status === "COMPLETED" || entered > 0;

  return (
    <article className="surface flex flex-col overflow-hidden">
      <Link href={href} className="group/exam row-fx block px-4 pt-4 pb-3.5 hover:bg-accent/30 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {exam.examType ? <p className="text-label truncate">{exam.examType}</p> : null}
            <h3 className="mt-0.5 truncate text-base font-semibold">{exam.name}</h3>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <StatusBadge status={exam.status} label={STATUS_LABEL[exam.status]} />
            <ChevronRight aria-hidden className="size-4 text-subtle-foreground transition-transform group-hover/exam:translate-x-0.5" />
          </div>
        </div>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <CalendarRange aria-hidden className="size-3.5 text-subtle-foreground" />
          <span className="text-foreground">{exam.rangeLabel}</span>
          {soon ? <span className={cn(exam.daysToStart <= 0 && exam.daysToEnd >= 0 && "text-primary")}>· {soon}</span> : null}
          <span>· {exam.yearName}</span>
        </p>

        {!teacher ? (
          <div className="mt-3 flex flex-wrap gap-1">
            {classNames.length === 0 ? (
              <span className="text-xs text-subtle-foreground">No papers on the date sheet yet</span>
            ) : (
              <>
                {classNames.slice(0, 8).map((c) => (
                  <span key={c} className="rounded-md border bg-muted/30 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
                    {c}
                  </span>
                ))}
                {classNames.length > 8 ? <span className="px-1 py-0.5 text-[0.6875rem] text-subtle-foreground">+{classNames.length - 8}</span> : null}
              </>
            )}
          </div>
        ) : null}

        {showMarks && total > 0 ? (
          <div className="mt-3.5 flex items-center gap-3">
            <Meter label={`${exam.name} marks entered`} value={pct} tone={pct >= 100 ? "emerald" : "primary"} />
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {entered}/{total} marks
            </span>
          </div>
        ) : !teacher ? (
          <p className="mt-3 text-xs text-subtle-foreground">
            {exam.papers.length} paper{exam.papers.length === 1 ? "" : "s"} · {classNames.length} class{classNames.length === 1 ? "" : "es"}
          </p>
        ) : null}
      </Link>

      {teacher ? (
        <ul className="divide-y border-t">
          {exam.papers.map((p) => {
            const done = p.total > 0 && p.entered >= p.total;
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {p.subjectName} <span className="font-normal text-muted-foreground">· {p.className}</span>
                  </p>
                  <p className="text-xs text-subtle-foreground">
                    {p.dateLabel ?? "Date TBA"} · {p.entered}/{p.total} marked
                  </p>
                </div>
                {p.marksHref ? (
                  <Button asChild size="sm" variant={done ? "ghost" : "outline"} className="shrink-0">
                    <Link href={p.marksHref}>
                      <PenLine /> {done ? "Edit" : "Enter marks"}
                    </Link>
                  </Button>
                ) : (
                  <span className="shrink-0 text-xs text-subtle-foreground">{exam.status === "COMPLETED" ? "Published" : ""}</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </article>
  );
}
