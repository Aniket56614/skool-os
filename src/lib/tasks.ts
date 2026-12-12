import type { TaskPriority, TaskStatus, TaskType } from "@prisma/client";
import { TASK_STATUS_LABELS, type TaskTransitionContext } from "@/lib/task-transitions";

/**
 * Presentation rules for Tasks & Approvals, shared by the list and the detail
 * page. Who may change a status lives in task-transitions.ts; this file only
 * answers "where is it in its workflow, who is it waiting on, how urgent is it".
 */

const CLOSED: TaskStatus[] = ["APPROVED", "REJECTED", "DONE"];

export function isTaskOpen(status: TaskStatus): boolean {
  return !CLOSED.includes(status);
}

/** Approvals read "Awaiting decision" rather than the generic "Assigned". */
export function taskStatusLabel(type: TaskType, status: TaskStatus): string {
  if (type === "APPROVAL" && status === "PENDING") return "Awaiting decision";
  return TASK_STATUS_LABELS[status];
}

export const PRIORITY_RANK: Record<TaskPriority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
export const PRIORITY_LABELS: Record<TaskPriority, string> = { URGENT: "Urgent", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

/**
 * Which side of the task has the next move: the assignee (doing the work, or
 * deciding an approval) or the reviewer (the creator, checking submitted work).
 */
export function waitingOn(type: TaskType, status: TaskStatus): "assignee" | "reviewer" | null {
  if (!isTaskOpen(status)) return null;
  if (type === "APPROVAL") return "assignee";
  return status === "SUBMITTED" || status === "REVIEWED" ? "reviewer" : "assignee";
}

/**
 * True when the next move is the viewer's own — not merely something they're
 * allowed to do. Managers can act on any task, but an unassigned task is the
 * only one that's genuinely waiting on them.
 */
export function needsViewer(type: TaskType, status: TaskStatus, ctx: TaskTransitionContext & { hasAssignee: boolean }): boolean {
  const side = waitingOn(type, status);
  if (side === "assignee") return ctx.isAssignee || (!ctx.hasAssignee && ctx.canManage);
  if (side === "reviewer") return ctx.isCreator;
  return false;
}

export type TaskStepState = "done" | "current" | "upcoming" | "rejected";
export type TaskStep = { label: string; state: TaskStepState };

const GENERAL_FLOW: { status: TaskStatus; label: string }[] = [
  { status: "PENDING", label: "Assigned" },
  { status: "IN_PROGRESS", label: "In progress" },
  { status: "SUBMITTED", label: "Submitted" },
  { status: "REVIEWED", label: "Reviewed" },
  { status: "DONE", label: "Completed" },
];

/** The workflow as a row of steps, for the stepper on the detail page and list rows. */
export function taskSteps(type: TaskType, status: TaskStatus): TaskStep[] {
  if (type === "APPROVAL") {
    if (status === "APPROVED")
      return [
        { label: "Requested", state: "done" },
        { label: "Approved", state: "done" },
      ];
    if (status === "REJECTED")
      return [
        { label: "Requested", state: "done" },
        { label: "Rejected", state: "rejected" },
      ];
    return [
      { label: "Requested", state: "done" },
      { label: "Decision", state: "current" },
    ];
  }
  const at = GENERAL_FLOW.findIndex((s) => s.status === status);
  return GENERAL_FLOW.map((s, i) => ({ label: s.label, state: status === "DONE" || i < at ? "done" : i === at ? "current" : "upcoming" }));
}

export type TaskBucket = "Overdue" | "Due today" | "This week" | "Later" | "No due date" | "Closed";
export const TASK_BUCKET_ORDER: TaskBucket[] = ["Overdue", "Due today", "This week", "Later", "No due date", "Closed"];

export function taskBucket(open: boolean, daysLeft: number | null): TaskBucket {
  if (!open) return "Closed";
  if (daysLeft === null) return "No due date";
  if (daysLeft < 0) return "Overdue";
  if (daysLeft === 0) return "Due today";
  if (daysLeft <= 7) return "This week";
  return "Later";
}

export function taskDueLabel(daysLeft: number): string {
  if (daysLeft === 0) return "Due today";
  if (daysLeft === 1) return "Due tomorrow";
  if (daysLeft > 1) return `Due in ${daysLeft} days`;
  if (daysLeft === -1) return "1 day overdue";
  return `${-daysLeft} days overdue`;
}
