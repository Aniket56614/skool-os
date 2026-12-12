"use server";

import { prisma } from "@/lib/db";
import { assertAuthenticated } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { taskSchema, taskStatusUpdateSchema, taskCommentSchema, type TaskInput, type TaskCommentInput } from "@/lib/validations/task";
import { roleCan } from "@/lib/rbac";
import { getAllowedNextStatuses } from "@/lib/task-transitions";
import { recordAudit } from "@/lib/audit";
import { canCreateTasks, checkTaskAssignee } from "@/lib/task-assignees";
import type { ActionResult } from "./auth";

export async function createTask(input: TaskInput): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!canCreateTasks(session)) return { error: "You do not have permission to do that." };
  if (!session.schoolId) return { error: "No school context." };

  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;
  const assigneeError = await checkTaskAssignee(session, data.assignedToId);
  if (assigneeError) return { error: assigneeError };

  const task = await prisma.task.create({
    data: {
      schoolId: session.schoolId,
      title: data.title,
      description: data.description || null,
      type: data.type,
      priority: data.priority,
      assignedToId: data.assignedToId || null,
      dueDate: data.dueDate,
      createdById: session.userId,
    },
  });
  await recordAudit(session, { action: "CREATE", entityType: "Task", entityId: task.id, entityLabel: task.title, after: task });

  revalidatePath("/tasks");
  return { success: data.type === "APPROVAL" ? "Approval request sent." : "Task created." };
}

/** The creator can edit or delete their own task; tasks.manage can edit or delete any. */
async function findEditableTask(taskId: string) {
  const session = await assertAuthenticated();
  const task = await prisma.task.findFirst({ where: { id: taskId, schoolId: session.schoolId ?? "" } });
  if (!task) return { error: "Task not found." } as const;
  if (task.createdById !== session.userId && !roleCan(session, "tasks.manage")) {
    return { error: "Only the person who created this task can change it." } as const;
  }
  return { session, task } as const;
}

export async function updateTask(taskId: string, input: TaskInput): Promise<ActionResult> {
  const found = await findEditableTask(taskId);
  if ("error" in found) return { error: found.error };
  const { session, task } = found;

  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const assigneeError = await checkTaskAssignee(session, data.assignedToId);
  if (assigneeError) return { error: assigneeError };

  // Switching between task and approval only makes sense before anyone has acted on it.
  if (data.type !== task.type && task.status !== "PENDING") {
    return { error: "The type can't change once work has started." };
  }

  const updated = await prisma.task.update({
    where: { id: taskId },
    data: {
      title: data.title,
      description: data.description || null,
      type: data.type,
      priority: data.priority,
      assignedToId: data.assignedToId || null,
      dueDate: data.dueDate ?? null,
    },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "Task",
    entityId: taskId,
    entityLabel: updated.title,
    before: task,
    after: updated,
    schoolId: task.schoolId,
  });

  revalidatePath("/tasks");
  revalidatePath(`/tasks/${taskId}`);
  return { success: "Changes saved." };
}

export async function deleteTask(taskId: string): Promise<ActionResult> {
  const found = await findEditableTask(taskId);
  if ("error" in found) return { error: found.error };
  const { session, task } = found;

  await prisma.task.delete({ where: { id: taskId } });
  await recordAudit(session, { action: "DELETE", entityType: "Task", entityId: taskId, entityLabel: task.title, before: task, schoolId: task.schoolId });

  revalidatePath("/tasks");
  return { success: "Task deleted." };
}

const STATUS_TOAST: Record<string, string> = {
  Approve: "Approved.",
  Reject: "Rejected.",
  "Start Progress": "Marked in progress.",
  "Submit for Review": "Submitted for review.",
  "Mark Reviewed": "Marked reviewed.",
  "Mark Completed": "Marked complete.",
  "Send Back": "Sent back for changes.",
};

/**
 * Status changes follow a per-type transition matrix (src/lib/task-transitions.ts)
 * rather than a blanket owner-or-manager check — e.g. only the creator (or
 * tasks.manage) can move a GENERAL task past SUBMITTED, so an assignee can't
 * self-mark their own work reviewed/completed. An optional note (a rejection
 * reason, what to fix when sending back) is posted as a comment with it.
 */
export async function updateTaskStatus(taskId: string, status: string, note?: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const parsed = taskStatusUpdateSchema.safeParse({ status, note });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid status." };

  const task = await prisma.task.findFirst({ where: { id: taskId, schoolId: session.schoolId ?? "" } });
  if (!task) return { error: "Task not found." };

  const canManage = roleCan(session, "tasks.manage");
  const allowed = getAllowedNextStatuses(task.type, task.status, {
    isAssignee: task.assignedToId === session.userId,
    isCreator: task.createdById === session.userId,
    canManage,
  });
  const move = allowed.find((a) => a.status === parsed.data.status);
  if (!move) {
    return { error: "You do not have permission to make this status change." };
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.task.update({
      where: { id: taskId },
      data: { status: parsed.data.status, resolvedAt: ["APPROVED", "REJECTED", "DONE"].includes(parsed.data.status) ? new Date() : null },
    });
    await recordAudit(
      session,
      { action: "UPDATE", entityType: "Task", entityId: taskId, entityLabel: task.title, before: task, after: updated, schoolId: task.schoolId },
      tx
    );
    // After the audit row, so the activity feed reads "rejected it" then the reason.
    if (parsed.data.note) {
      await tx.taskComment.create({ data: { taskId, authorId: session.userId, body: parsed.data.note } });
    }
  });

  revalidatePath("/tasks");
  revalidatePath(`/tasks/${taskId}`);
  return { success: STATUS_TOAST[move.label] ?? "Task updated." };
}

export async function addTaskComment(input: TaskCommentInput): Promise<ActionResult> {
  const session = await assertAuthenticated();

  const parsed = taskCommentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { taskId, body } = parsed.data;

  const task = await prisma.task.findFirst({ where: { id: taskId, schoolId: session.schoolId ?? "" } });
  if (!task) return { error: "Task not found." };

  const isOwner = task.assignedToId === session.userId || task.createdById === session.userId;
  if (!isOwner && !roleCan(session, "tasks.manage")) {
    return { error: "You do not have permission to comment on this task." };
  }

  await prisma.taskComment.create({ data: { taskId, authorId: session.userId, body } });

  revalidatePath(`/tasks/${taskId}`);
  revalidatePath("/tasks");
  return { success: "Comment added." };
}

async function findOwnComment(commentId: string, userId: string, schoolId: string | null) {
  return prisma.taskComment.findFirst({ where: { id: commentId, authorId: userId, task: { schoolId: schoolId ?? "" } } });
}

/** Authors can fix their own comment. */
export async function updateTaskComment(commentId: string, body: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const comment = await findOwnComment(commentId, session.userId, session.schoolId);
  if (!comment) return { error: "You can only edit your own comments." };
  const parsed = taskCommentSchema.safeParse({ taskId: comment.taskId, body });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  await prisma.taskComment.update({ where: { id: commentId }, data: { body: parsed.data.body } });
  revalidatePath(`/tasks/${comment.taskId}`);
  return { success: "Comment updated." };
}

/** Authors can remove their own comment; task managers can remove any (e.g. one posted on the wrong task). */
export async function deleteTaskComment(commentId: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const comment = roleCan(session, "tasks.manage")
    ? await prisma.taskComment.findFirst({ where: { id: commentId, task: { schoolId: session.schoolId ?? "" } } })
    : await findOwnComment(commentId, session.userId, session.schoolId);
  if (!comment) return { error: "You can only delete your own comments." };

  await prisma.taskComment.delete({ where: { id: commentId } });
  revalidatePath(`/tasks/${comment.taskId}`);
  revalidatePath("/tasks");
  return { success: "Comment deleted." };
}
