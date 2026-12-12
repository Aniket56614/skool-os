import type { TaskStatus, TaskType } from "@prisma/client";

export type TaskTransitionContext = {
  isAssignee: boolean;
  isCreator: boolean;
  canManage: boolean;
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  PENDING: "Assigned",
  IN_PROGRESS: "In Progress",
  SUBMITTED: "Submitted",
  REVIEWED: "Reviewed",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  DONE: "Completed",
};

/**
 * Assigned -> In Progress -> Submitted -> Reviewed -> Completed for GENERAL
 * tasks; Assigned -> Approved/Rejected for APPROVAL tasks. The assignee
 * drives their own progress up to Submitted; only the creator (or someone
 * with tasks.manage) can move it past Submitted, so an assignee can't
 * self-mark their own work reviewed.
 */
export function getAllowedNextStatuses(
  type: TaskType,
  status: TaskStatus,
  ctx: TaskTransitionContext
): { status: TaskStatus; label: string }[] {
  const canAct = ctx.isAssignee || ctx.canManage;
  const canReview = ctx.isCreator || ctx.canManage;

  if (type === "APPROVAL") {
    if (status === "PENDING" && canAct) {
      return [
        { status: "APPROVED", label: "Approve" },
        { status: "REJECTED", label: "Reject" },
      ];
    }
    return [];
  }

  switch (status) {
    case "PENDING":
      return canAct ? [{ status: "IN_PROGRESS", label: "Start Progress" }] : [];
    case "IN_PROGRESS":
      return canAct ? [{ status: "SUBMITTED", label: "Submit for Review" }] : [];
    case "SUBMITTED":
      return canReview
        ? [
            { status: "REVIEWED", label: "Mark Reviewed" },
            { status: "IN_PROGRESS", label: "Send Back" },
          ]
        : [];
    case "REVIEWED":
      return canReview
        ? [
            { status: "DONE", label: "Mark Completed" },
            { status: "IN_PROGRESS", label: "Send Back" },
          ]
        : [];
    default:
      return [];
  }
}
