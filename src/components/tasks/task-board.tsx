"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { TaskPriority, TaskStatus, TaskType } from "@prisma/client";
import { ArrowRight, ClipboardCheck, ClipboardList, ListTodo, MessageSquare, Paperclip, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterGroup, FilterSelect } from "@/components/tables/table-filters";
import { TaskStatusActions } from "@/components/tasks/task-status-actions";
import { PRIORITY_LABELS, PRIORITY_RANK, TASK_BUCKET_ORDER, taskBucket, taskDueLabel, taskSteps, type TaskBucket } from "@/lib/tasks";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

export type TaskListItem = {
  id: string;
  title: string;
  description: string | null;
  type: TaskType;
  status: TaskStatus;
  statusLabel: string;
  priority: TaskPriority;
  open: boolean;
  /** Whole days until due (negative = overdue); null when there's no due date. */
  daysLeft: number | null;
  dueDateLabel: string | null;
  createdAt: number;
  resolvedAt: number | null;
  /** Days since it was closed; null while open. */
  resolvedDaysAgo: number | null;
  creatorName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  commentCount: number;
  attachmentCount: number;
  isAssignee: boolean;
  isCreator: boolean;
  /** The next move is the viewer's. */
  needsMe: boolean;
};

export type TaskScope = "needs" | "mine" | "created" | "all";
type StatusView = "open" | "closed" | "any";
type SortBy = "due" | "priority" | "newest";

const UNASSIGNED = "__unassigned";

const BUCKET_TONE: Partial<Record<TaskBucket, string>> = { Overdue: "text-rose", "Due today": "text-primary" };

export function TaskBoard({ items, canManage, initialScope }: { items: TaskListItem[]; canManage: boolean; initialScope: TaskScope }) {
  const [scope, setScope] = useState<TaskScope>(initialScope);
  const [statusView, setStatusView] = useState<StatusView>("open");
  const [query, setQuery] = useState("");
  const [typeF, setTypeF] = useState("ALL");
  const [priorityF, setPriorityF] = useState("ALL");
  const [dueF, setDueF] = useState("ALL");
  const [assigneeF, setAssigneeF] = useState("ALL");
  const [sortBy, setSortBy] = useState<SortBy>("due");

  const counts = useMemo(
    () => ({
      needs: items.filter((i) => i.needsMe).length,
      overdue: items.filter((i) => i.open && i.daysLeft !== null && i.daysLeft < 0).length,
      week: items.filter((i) => i.open && i.daysLeft !== null && i.daysLeft >= 0 && i.daysLeft <= 7).length,
      closedRecently: items.filter((i) => i.resolvedDaysAgo !== null && i.resolvedDaysAgo <= 30).length,
    }),
    [items]
  );

  const showCreated = canManage || items.some((i) => i.isCreator);
  const scopeOptions = [
    { value: "needs" as const, label: counts.needs ? `Needs me · ${counts.needs}` : "Needs me" },
    { value: "mine" as const, label: "Assigned" },
    ...(showCreated ? [{ value: "created" as const, label: "Created" }] : []),
    { value: "all" as const, label: canManage ? "All" : "Everything" },
  ];

  const assigneeOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const i of items) if (i.assigneeId && i.assigneeName) byId.set(i.assigneeId, i.assigneeName);
    return [
      { value: "ALL", label: "Anyone" },
      ...[...byId].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label })),
      { value: UNASSIGNED, label: "Unassigned" },
    ];
  }, [items]);

  const filtersOn = typeF !== "ALL" || priorityF !== "ALL" || dueF !== "ALL" || assigneeF !== "ALL" || query.trim() !== "";

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = items.filter((i) => {
      if (scope === "needs" && !i.needsMe) return false;
      if (scope === "mine" && !i.isAssignee) return false;
      if (scope === "created" && !i.isCreator) return false;
      if (scope !== "needs") {
        if (statusView === "open" && !i.open) return false;
        if (statusView === "closed" && i.open) return false;
      }
      if (typeF !== "ALL" && i.type !== typeF) return false;
      if (priorityF !== "ALL" && i.priority !== priorityF) return false;
      if (assigneeF === UNASSIGNED ? i.assigneeId !== null : assigneeF !== "ALL" && i.assigneeId !== assigneeF) return false;
      if (dueF === "OVERDUE" && !(i.open && i.daysLeft !== null && i.daysLeft < 0)) return false;
      if (dueF === "WEEK" && !(i.open && i.daysLeft !== null && i.daysLeft >= 0 && i.daysLeft <= 7)) return false;
      if (dueF === "NONE" && i.daysLeft !== null) return false;
      if (!q) return true;
      return [i.title, i.description ?? "", i.creatorName, i.assigneeName ?? ""].some((s) => s.toLowerCase().includes(q));
    });

    const byPriority = (a: TaskListItem, b: TaskListItem) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    const byDue = (a: TaskListItem, b: TaskListItem) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity);

    if (sortBy !== "due") {
      const rows = [...filtered].sort(sortBy === "priority" ? (a, b) => byPriority(a, b) || byDue(a, b) : (a, b) => b.createdAt - a.createdAt);
      return rows.length ? [{ key: sortBy === "priority" ? "Highest priority first" : "Newest first", rows, tone: undefined }] : [];
    }

    const buckets = new Map<TaskBucket, TaskListItem[]>();
    for (const item of filtered) {
      const b = taskBucket(item.open, item.daysLeft);
      buckets.set(b, [...(buckets.get(b) ?? []), item]);
    }
    return TASK_BUCKET_ORDER.filter((b) => buckets.has(b)).map((b) => {
      const rows = buckets.get(b)!;
      rows.sort(b === "Closed" ? (x, y) => (y.resolvedAt ?? 0) - (x.resolvedAt ?? 0) : (x, y) => byDue(x, y) || byPriority(x, y));
      return { key: b, rows, tone: BUCKET_TONE[b] };
    });
  }, [items, scope, statusView, query, typeF, priorityF, dueF, assigneeF, sortBy]);

  function clearFilters() {
    setQuery("");
    setTypeF("ALL");
    setPriorityF("ALL");
    setDueF("ALL");
    setAssigneeF("ALL");
  }

  function jump(next: { scope?: TaskScope; status?: StatusView; due?: string }) {
    clearFilters();
    setScope(next.scope ?? "all");
    setStatusView(next.status ?? "open");
    if (next.due) setDueF(next.due);
  }

  const figures: { label: string; value: number; tone: Tone; active: boolean; onClick: () => void }[] = [
    { label: "Needs you", value: counts.needs, tone: "primary", active: scope === "needs", onClick: () => jump({ scope: "needs" }) },
    { label: "Overdue", value: counts.overdue, tone: "rose", active: dueF === "OVERDUE", onClick: () => jump({ due: "OVERDUE" }) },
    { label: "Due this week", value: counts.week, tone: "blue", active: dueF === "WEEK", onClick: () => jump({ due: "WEEK" }) },
    {
      label: "Closed · 30 days",
      value: counts.closedRecently,
      tone: "emerald",
      active: scope === "all" && statusView === "closed" && !filtersOn,
      onClick: () => jump({ status: "closed" }),
    },
  ];

  return (
    <div className="space-y-4">
      <div role="group" aria-label="At a glance" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {figures.map((f) => (
          <button
            key={f.label}
            type="button"
            onClick={f.onClick}
            aria-pressed={f.active}
            className={cn(
              "surface group/fig px-3 py-3 text-left outline-none transition-[border-color,background-color] focus-visible:ring-3 focus-visible:ring-ring/40 sm:px-4",
              f.value > 0 && toneClass(f.tone),
              f.active ? "border-tone/50 bg-tone/6" : "hover:border-border-strong"
            )}
          >
            <span className="flex items-center justify-between gap-2 truncate text-xs text-muted-foreground">
              {f.label}
              <ArrowRight aria-hidden className="size-3 shrink-0 opacity-0 transition-opacity group-hover/fig:opacity-100" />
            </span>
            <span className={cn("text-metric mt-1.5 block text-xl sm:text-2xl", f.value > 0 && f.tone !== "blue" && "text-tone")}>{f.value}</span>
          </button>
        ))}
      </div>

      <div className="surface space-y-3 p-3 sm:p-3.5">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <SegmentedControl label="Show" value={scope} onChange={setScope} options={scopeOptions} className="w-full lg:w-auto" />
          <div className="relative lg:w-72">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, details or people"
              aria-label="Search tasks"
              className="h-8 pl-8"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5 border-t pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            {scope !== "needs" ? (
              <SegmentedControl
                label="Status"
                value={statusView}
                onChange={setStatusView}
                options={[
                  { value: "open", label: "Open" },
                  { value: "closed", label: "Closed" },
                  { value: "any", label: "Any" },
                ]}
                className="min-w-0 flex-1 sm:flex-none"
              />
            ) : null}
            <FilterGroup>
              <FilterSelect
                label="Type"
                value={typeF}
                onChange={setTypeF}
                options={[
                  { value: "ALL", label: "All types" },
                  { value: "GENERAL", label: "Tasks" },
                  { value: "APPROVAL", label: "Approvals" },
                ]}
                className="sm:h-8 sm:min-w-32"
              />
              <FilterSelect
                label="Priority"
                value={priorityF}
                onChange={setPriorityF}
                options={[
                  { value: "ALL", label: "Any priority" },
                  ...(["URGENT", "HIGH", "MEDIUM", "LOW"] as const).map((p) => ({ value: p, label: PRIORITY_LABELS[p] })),
                ]}
                className="sm:h-8 sm:min-w-32"
              />
              <FilterSelect
                label="Due"
                value={dueF}
                onChange={setDueF}
                options={[
                  { value: "ALL", label: "Any due date" },
                  { value: "OVERDUE", label: "Overdue" },
                  { value: "WEEK", label: "Next 7 days" },
                  { value: "NONE", label: "No due date" },
                ]}
                className="sm:h-8 sm:min-w-32"
              />
              {canManage ? (
                <FilterSelect label="Assignee" value={assigneeF} onChange={setAssigneeF} options={assigneeOptions} className="sm:h-8 sm:min-w-32" />
              ) : null}
            </FilterGroup>
            {filtersOn ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <X className="size-3.5" /> Clear
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2.5">
            <span className="shrink-0 text-xs text-subtle-foreground">Sort</span>
            <SegmentedControl
              label="Sort by"
              value={sortBy}
              onChange={setSortBy}
              options={[
                { value: "due", label: "Due date" },
                { value: "priority", label: "Priority" },
                { value: "newest", label: "Newest" },
              ]}
              className="w-full sm:w-auto"
            />
          </div>
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={scope === "needs" ? ClipboardCheck : ClipboardList}
          title={
            filtersOn ? "No matching tasks" : scope === "needs" ? "You're all caught up" : statusView === "closed" ? "Nothing closed yet" : "Nothing open here"
          }
          description={
            filtersOn
              ? "Try a different search or clear the filters."
              : scope === "needs"
                ? "Nothing is waiting on you right now. New requests will land here."
                : undefined
          }
        />
      ) : (
        groups.map(({ key, rows, tone }) => (
          <section key={key} className="surface overflow-hidden" aria-label={key}>
            <header className="flex items-center justify-between border-b px-4 py-2.5 sm:px-5">
              <h2 className={cn("text-label", tone)}>{key}</h2>
              <span className="text-xs text-subtle-foreground tabular-nums">{rows.length}</span>
            </header>
            <ul className="divide-y">
              {rows.map((item) => (
                <TaskRow key={item.id} item={item} canManage={canManage} />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function TaskRow({ item, canManage }: { item: TaskListItem; canManage: boolean }) {
  const overdue = item.open && item.daysLeft !== null && item.daysLeft < 0;
  const dueToday = item.open && item.daysLeft === 0;
  const Icon = item.type === "APPROVAL" ? ClipboardCheck : ListTodo;
  const from = item.isCreator ? "You" : item.creatorName;
  const to = item.isAssignee ? "you" : (item.assigneeName ?? "unassigned");

  return (
    <li className="group/task relative flex gap-3.5 px-4 py-3.5 transition-colors hover:bg-accent/35 sm:px-5">
      <div
        aria-hidden
        className={cn(
          "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border",
          overdue
            ? "tone-rose border-tone/30 bg-tone/10 text-tone"
            : item.needsMe
              ? "tone-primary border-tone/30 bg-tone/10 text-tone"
              : "bg-muted/40 text-muted-foreground"
        )}
      >
        <Icon className="size-4" strokeWidth={1.75} />
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-label">{item.type === "APPROVAL" ? "Approval" : "Task"}</p>
            <Link
              href={`/tasks/${item.id}`}
              className="text-sm font-medium text-foreground outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline sm:line-clamp-1"
            >
              {item.title}
            </Link>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <StatusBadge status={item.status} label={item.statusLabel} />
            <StepDots type={item.type} status={item.status} />
          </div>
        </div>

        {item.description ? <p className="line-clamp-1 hidden text-xs text-muted-foreground sm:block">{item.description}</p> : null}

        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <span>
            {from} → {to}
          </span>
          {item.priority === "URGENT" || item.priority === "HIGH" ? (
            <>
              <span aria-hidden>·</span>
              <span className={cn("font-medium", item.priority === "URGENT" ? "text-rose" : "text-amber")}>{PRIORITY_LABELS[item.priority]}</span>
            </>
          ) : null}
          {item.daysLeft !== null ? (
            <>
              <span aria-hidden>·</span>
              <span className={cn(overdue && "font-medium text-rose", dueToday && "font-medium text-primary")} title={item.dueDateLabel ?? undefined}>
                {item.open ? taskDueLabel(item.daysLeft) : `Due ${item.dueDateLabel}`}
              </span>
            </>
          ) : null}
          {item.commentCount > 0 ? (
            <span className="inline-flex items-center gap-0.5">
              <span aria-hidden>·</span>
              <MessageSquare aria-hidden className="size-3" />
              {item.commentCount}
              <span className="sr-only">{item.commentCount === 1 ? "comment" : "comments"}</span>
            </span>
          ) : null}
          {item.attachmentCount > 0 ? (
            <span className="inline-flex items-center gap-0.5">
              <span aria-hidden>·</span>
              <Paperclip aria-hidden className="size-3" />
              {item.attachmentCount}
              <span className="sr-only">{item.attachmentCount === 1 ? "attachment" : "attachments"}</span>
            </span>
          ) : null}
        </p>

        {item.needsMe ? (
          <div className="relative z-10 pt-2">
            <TaskStatusActions
              taskId={item.id}
              type={item.type}
              status={item.status}
              size="sm"
              context={{ isAssignee: item.isAssignee, isCreator: item.isCreator, canManage }}
            />
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** A compact read of where the task sits in its workflow. */
function StepDots({ type, status }: { type: TaskType; status: TaskStatus }) {
  const steps = taskSteps(type, status);
  return (
    <span aria-hidden className="hidden items-center gap-0.5 sm:flex">
      {steps.map((s, i) => (
        <span
          key={i}
          className={cn(
            "h-1 w-3 rounded-full",
            s.state === "done" && "bg-emerald",
            s.state === "current" && "bg-primary",
            s.state === "rejected" && "bg-rose",
            s.state === "upcoming" && "bg-border-strong"
          )}
        />
      ))}
    </span>
  );
}
