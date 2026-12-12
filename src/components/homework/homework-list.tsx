"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, ChevronRight, Paperclip, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Meter } from "@/components/shared/profile";
import { dueLabel, type SubmissionStatus } from "@/lib/homework";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

export type HomeworkListItem = {
  id: string;
  title: string;
  sectionLabel: string;
  className: string;
  /** The class's position in School setup, so "Class 2" sorts before "Class 10". */
  classOrder: number;
  subjectName: string;
  dueDay: string;
  dueMonth: string;
  dueDateLabel: string;
  daysLeft: number;
  attachmentCount: number;
  /** Student view: the viewer's own submission state. */
  status?: SubmissionStatus;
  /** Staff view: submissions received out of the section's active students. */
  submitted?: number;
  total?: number;
  /** Student view: the mark, once the teacher has reviewed it. */
  grade?: string | null;
  /** Parent view: each of the viewer's children in this section, with their hand-in state. */
  children?: { name: string; status: SubmissionStatus }[];
};

export type HomeworkViewer = "staff" | "student" | "parent";

type View = "open" | "closed" | "all";
type GroupBy = "due" | "section" | "subject";

const ALL = "__all";

/** Upcoming soonest-first, then past newest-first. */
function byDue(a: HomeworkListItem, b: HomeworkListItem) {
  const aOpen = a.daysLeft >= 0;
  const bOpen = b.daysLeft >= 0;
  if (aOpen !== bOpen) return aOpen ? -1 : 1;
  return aOpen ? a.daysLeft - b.daysLeft : b.daysLeft - a.daysLeft;
}

function bySection(a: HomeworkListItem, b: HomeworkListItem) {
  return a.classOrder - b.classOrder || a.sectionLabel.localeCompare(b.sectionLabel, undefined, { numeric: true });
}

const VIEW_OPTIONS: Record<HomeworkViewer, readonly { value: View; label: string }[]> = {
  student: [
    { value: "open", label: "To do" },
    { value: "closed", label: "Done" },
    { value: "all", label: "All" },
  ],
  staff: [
    { value: "open", label: "Upcoming" },
    { value: "closed", label: "Past" },
    { value: "all", label: "All" },
  ],
  parent: [
    { value: "open", label: "Upcoming" },
    { value: "closed", label: "Past" },
    { value: "all", label: "All" },
  ],
};

const STATUS_LABEL: Record<SubmissionStatus, string> = { PENDING: "Pending", SUBMITTED: "Submitted", LATE: "Late" };
const STATUS_TONE: Record<SubmissionStatus, Tone> = { PENDING: "amber", SUBMITTED: "emerald", LATE: "rose" };
const CHILD_LABEL: Record<SubmissionStatus, string> = { PENDING: "Not handed in", SUBMITTED: "Handed in", LATE: "Late" };

function isOpen(item: HomeworkListItem, viewer: HomeworkViewer) {
  return viewer === "student" ? item.status === "PENDING" : item.daysLeft >= 0;
}

function bucketOf(item: HomeworkListItem, viewer: HomeworkViewer): string {
  if (viewer === "student" && item.status !== "PENDING") return "Done";
  const d = item.daysLeft;
  if (d < 0) return viewer === "student" ? "Overdue" : "Past";
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d <= 7) return "Next 7 days";
  return "Later";
}

const BUCKET_ORDER = ["Overdue", "Today", "Tomorrow", "Next 7 days", "Later", "Past", "Done"];

/** Who still needs to act on this item — drives the rose/primary accents. */
function urgency(item: HomeworkListItem, viewer: HomeworkViewer): "overdue" | "today" | null {
  const open = viewer === "student" ? item.status === "PENDING" : true;
  if (!open) return null;
  if (item.daysLeft < 0 && viewer === "student") return "overdue";
  if (item.daysLeft === 0) return "today";
  return null;
}

export function HomeworkList({ items, viewer }: { items: HomeworkListItem[]; viewer: HomeworkViewer }) {
  const [view, setView] = useState<View>("open");
  const [query, setQuery] = useState("");
  const [classF, setClassF] = useState(ALL);
  const [sectionF, setSectionF] = useState(ALL);
  const [subjectF, setSubjectF] = useState(ALL);
  const [groupBy, setGroupBy] = useState<GroupBy>("due");

  // Filter choices come from the homework itself, so there's never an option that matches nothing.
  const options = useMemo(() => {
    const sorted = [...items].sort(bySection);
    const classes = [...new Set(sorted.map((i) => i.className))];
    const sections = [...new Set(sorted.filter((i) => classF === ALL || i.className === classF).map((i) => i.sectionLabel))];
    const subjects = [...new Set(items.map((i) => i.subjectName))].sort((a, b) => a.localeCompare(b));
    return { classes, sections, subjects, multiSection: new Set(items.map((i) => i.sectionLabel)).size > 1 };
  }, [items, classF]);

  const filtersOn = classF !== ALL || sectionF !== ALL || subjectF !== ALL;

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (view === "open" && !isOpen(item, viewer)) return false;
      if (view === "closed" && isOpen(item, viewer)) return false;
      if (classF !== ALL && item.className !== classF) return false;
      if (sectionF !== ALL && item.sectionLabel !== sectionF) return false;
      if (subjectF !== ALL && item.subjectName !== subjectF) return false;
      if (!q) return true;
      return [item.title, item.subjectName, item.sectionLabel, ...(item.children ?? []).map((c) => c.name)].some((s) => s.toLowerCase().includes(q));
    });

    if (groupBy !== "due") {
      const key = (i: HomeworkListItem) => (groupBy === "section" ? i.sectionLabel : i.subjectName);
      const ordered = [...filtered].sort(groupBy === "section" ? bySection : (a, b) => a.subjectName.localeCompare(b.subjectName));
      const byKey = new Map<string, HomeworkListItem[]>();
      for (const item of ordered) byKey.set(key(item), [...(byKey.get(key(item)) ?? []), item]);
      return [...byKey].map(([bucket, rows]) => ({ bucket, rows: rows.sort(byDue), tone: null }));
    }

    const byBucket = new Map<string, HomeworkListItem[]>();
    for (const item of filtered) {
      const key = bucketOf(item, viewer);
      byBucket.set(key, [...(byBucket.get(key) ?? []), item]);
    }
    return BUCKET_ORDER.filter((b) => byBucket.has(b)).map((bucket) => {
      const rows = byBucket.get(bucket)!;
      // Upcoming work reads soonest-first; finished/past work reads newest-first.
      const newestFirst = bucket === "Past" || bucket === "Done";
      rows.sort((a, b) => (newestFirst ? b.daysLeft - a.daysLeft : a.daysLeft - b.daysLeft));
      return { bucket, rows, tone: bucket === "Overdue" ? "text-rose" : bucket === "Today" ? "text-primary" : null };
    });
  }, [items, view, query, viewer, classF, sectionF, subjectF, groupBy]);

  function pickClass(v: string) {
    setClassF(v);
    setSectionF(ALL);
  }

  function clearFilters() {
    setClassF(ALL);
    setSectionF(ALL);
    setSubjectF(ALL);
  }

  const groupOptions = [
    { value: "due" as const, label: "Due date" },
    ...(options.multiSection ? [{ value: "section" as const, label: "Class" }] : []),
    { value: "subject" as const, label: "Subject" },
  ];

  return (
    <div className="space-y-4">
      <div className="surface space-y-3 p-3 sm:p-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedControl label="Show" value={view} onChange={setView} options={VIEW_OPTIONS[viewer]} className="w-full sm:w-auto" />
          <div className="relative sm:w-64">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={viewer === "parent" ? "Search title, subject or child" : "Search title or subject"}
              aria-label="Search homework"
              className="h-8 pl-8"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5 border-t pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {options.multiSection ? (
              <>
                <FilterSelect label="Class" allLabel="All classes" value={classF} onChange={pickClass} options={options.classes} />
                <FilterSelect label="Section" allLabel="All sections" value={sectionF} onChange={setSectionF} options={options.sections} />
              </>
            ) : null}
            {options.subjects.length > 1 ? (
              <FilterSelect label="Subject" allLabel="All subjects" value={subjectF} onChange={setSubjectF} options={options.subjects} />
            ) : null}
            {filtersOn ? (
              <Button size="sm" variant="ghost" onClick={clearFilters} className="text-muted-foreground">
                <X /> Clear
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5">
            <span className="shrink-0 text-xs text-subtle-foreground">Group by</span>
            <SegmentedControl label="Group by" value={groupBy} onChange={setGroupBy} options={groupOptions} className="w-full sm:w-auto" />
          </div>
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={
            query || filtersOn ? "No matching homework" : view === "open" ? (viewer === "student" ? "All caught up" : "Nothing coming up") : "Nothing here yet"
          }
          description={
            query || filtersOn ? "Try a different search or clear the filters." : view === "open" ? "New homework will appear here as it's assigned." : undefined
          }
        />
      ) : (
        groups.map(({ bucket, rows, tone }) => (
          <section key={bucket} className="surface overflow-hidden" aria-label={bucket}>
            <header className="flex items-center justify-between border-b px-4 py-2.5 sm:px-5">
              <h2 className={cn("text-label", tone)}>{bucket}</h2>
              <span className="text-xs text-subtle-foreground tabular-nums">{rows.length}</span>
            </header>
            <ul className="divide-y">
              {rows.map((item) => (
                <li key={item.id}>
                  <HomeworkRow item={item} viewer={viewer} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function FilterSelect({
  label,
  allLabel,
  value,
  onChange,
  options,
}: {
  label: string;
  allLabel: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v)}>
      <SelectTrigger size="sm" aria-label={label} className={cn("w-full sm:w-40", value !== ALL && "border-primary/50 text-foreground")}>
        <SelectValue>{(v: string) => (v === ALL ? allLabel : v)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function HomeworkRow({ item, viewer }: { item: HomeworkListItem; viewer: HomeworkViewer }) {
  const urgent = urgency(item, viewer);
  const pct = item.total ? ((item.submitted ?? 0) / item.total) * 100 : 0;

  return (
    <Link href={`/homework/${item.id}`} className="group/hw row-fx flex items-center gap-3.5 px-4 py-3.5 hover:bg-accent/35 sm:px-5">
      <div
        aria-hidden
        className={cn(
          "flex w-11 shrink-0 flex-col items-center rounded-lg border py-1.5",
          urgent === "overdue" && "tone-rose border-tone/30 bg-tone/10 text-tone",
          urgent === "today" && "tone-primary border-tone/30 bg-tone/10 text-tone",
          !urgent && "bg-muted/40"
        )}
      >
        <span className={cn("text-[0.625rem] font-medium tracking-wide uppercase", !urgent && "text-subtle-foreground")}>{item.dueMonth}</span>
        <span className="text-base leading-tight font-semibold tabular-nums">{item.dueDay}</span>
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-label truncate">{item.subjectName}</p>
        <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <span>{item.sectionLabel}</span>
          <span aria-hidden>·</span>
          <span className={cn(urgent === "overdue" && "text-rose", urgent === "today" && "text-primary")} title={item.dueDateLabel}>
            {dueLabel(item.daysLeft)}
          </span>
          {item.attachmentCount > 0 ? (
            <span className="inline-flex items-center gap-0.5">
              <span aria-hidden>·</span>
              <Paperclip aria-hidden className="size-3" />
              {item.attachmentCount}
              <span className="sr-only">{item.attachmentCount === 1 ? "attachment" : "attachments"}</span>
            </span>
          ) : null}
        </p>
        {item.children && item.children.length > 1 ? (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {item.children.map((c) => (
              <StatusBadge key={c.name} status={c.status} label={`${c.name} · ${CHILD_LABEL[c.status]}`} tone={STATUS_TONE[c.status]} />
            ))}
          </div>
        ) : null}
        {item.total !== undefined ? (
          <div className="flex max-w-xs items-center gap-2.5 pt-1">
            <Meter label={`${item.title} submissions`} value={pct} tone={pct >= 100 ? "emerald" : "primary"} />
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {item.submitted}/{item.total}
            </span>
          </div>
        ) : null}
      </div>

      {item.grade ? <span className="text-metric shrink-0 text-sm text-primary">{item.grade}</span> : null}
      {item.status ? (
        <StatusBadge status={item.status} label={STATUS_LABEL[item.status]} tone={STATUS_TONE[item.status]} className="shrink-0" />
      ) : item.children?.length === 1 ? (
        <StatusBadge status={item.children[0].status} label={CHILD_LABEL[item.children[0].status]} tone={STATUS_TONE[item.children[0].status]} className="shrink-0" />
      ) : null}
      <ChevronRight
        aria-hidden
        className="hidden size-4 shrink-0 text-subtle-foreground transition-transform duration-300 ease-snappy group-hover/hw:translate-x-0.5 group-hover/hw:text-foreground sm:block"
      />
    </Link>
  );
}

/** Three at-a-glance counts above the list. */
export function HomeworkSummary({ figures }: { figures: { label: string; value: number; tone?: Tone }[] }) {
  return (
    <dl className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
      {figures.map((f) => (
        <div key={f.label} className={cn("surface px-3 py-3 sm:px-4", f.tone && f.value > 0 && toneClass(f.tone))}>
          <dt className="truncate text-xs text-muted-foreground">{f.label}</dt>
          <dd className={cn("text-metric mt-1.5 text-xl sm:text-2xl", f.tone && f.value > 0 && "text-tone")}>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
