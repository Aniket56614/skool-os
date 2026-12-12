"use server";

import { prisma } from "@/lib/db";
import { assertAuthenticated } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import {
  createAttachmentSchema,
  deleteAttachmentSchema,
  type CreateAttachmentInput,
  type DeleteAttachmentInput,
} from "@/lib/validations/attachment";
import { recordAudit } from "@/lib/audit";
import { studentLeaveReviewScope } from "@/lib/student-leave";
import type { ActionResult } from "./auth";

export async function createAttachment(input: CreateAttachmentInput): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!session.schoolId) return { error: "No school context." };

  const parsed = createAttachmentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { ownerType, ownerId, fileName, fileUrl, fileKey, fileSize, mimeType } = parsed.data;

  let revalidateUrl: string;
  let attachedTo: string;

  if (ownerType === "leaveRequest") {
    const leaveRequest = await prisma.leaveRequest.findFirst({ where: { id: ownerId, schoolId: session.schoolId } });
    if (!leaveRequest) return { error: "Leave request not found." };
    const isOwner = leaveRequest.staffId === session.staffId;
    if (!isOwner && !roleCan(session, "leave.approve")) {
      return { error: "You do not have permission to attach files here." };
    }
    await prisma.attachment.create({
      data: { schoolId: session.schoolId, leaveRequestId: ownerId, fileName, fileUrl, fileKey, fileSize, mimeType, uploadedById: session.userId },
    });
    attachedTo = "leave request";
    revalidateUrl = "/leave";
  } else if (ownerType === "studentLeaveRequest") {
    const leaveRequest = await prisma.studentLeaveRequest.findFirst({ where: { id: ownerId, schoolId: session.schoolId } });
    if (!leaveRequest) return { error: "Leave request not found." };
    const isRequester = leaveRequest.requestedById === session.userId;
    const canReview =
      roleCan(session, "leave.approveStudent") &&
      !!(await prisma.studentLeaveRequest.findFirst({ where: { AND: [{ id: ownerId }, studentLeaveReviewScope(session)] } }));
    if (!isRequester && !canReview) return { error: "You do not have permission to attach files here." };
    await prisma.attachment.create({
      data: { schoolId: session.schoolId, studentLeaveRequestId: ownerId, fileName, fileUrl, fileKey, fileSize, mimeType, uploadedById: session.userId },
    });
    attachedTo = "student leave request";
    revalidateUrl = "/leave";
  } else if (ownerType === "homework") {
    const homework = await prisma.homework.findFirst({ where: { id: ownerId, schoolId: session.schoolId } });
    if (!homework) return { error: "Homework not found." };
    if (!roleCan(session, "homework.manage")) return { error: "You do not have permission to attach files here." };
    await prisma.attachment.create({
      data: { schoolId: session.schoolId, homeworkId: ownerId, fileName, fileUrl, fileKey, fileSize, mimeType, uploadedById: session.userId },
    });
    attachedTo = `homework "${homework.title}"`;
    revalidateUrl = `/homework/${ownerId}`;
  } else if (ownerType === "homeworkSubmission") {
    const submission = await prisma.homeworkSubmission.findFirst({
      where: { id: ownerId, homework: { schoolId: session.schoolId } },
      include: { homework: true, student: true },
    });
    if (!submission) return { error: "Submission not found." };
    // Only the student whose work it is attaches files to it.
    if (submission.student.userId !== session.userId) return { error: "You do not have permission to attach files here." };
    await prisma.attachment.create({
      data: { schoolId: session.schoolId, homeworkSubmissionId: ownerId, fileName, fileUrl, fileKey, fileSize, mimeType, uploadedById: session.userId },
    });
    attachedTo = `submission for "${submission.homework.title}"`;
    revalidateUrl = `/homework/${submission.homeworkId}`;
  } else if (ownerType === "notice") {
    const notice = await prisma.notice.findFirst({ where: { id: ownerId, schoolId: session.schoolId } });
    if (!notice) return { error: "Notice not found." };
    if (!roleCan(session, "notices.manage")) return { error: "You do not have permission to attach files here." };
    await prisma.attachment.create({
      data: { schoolId: session.schoolId, noticeId: ownerId, fileName, fileUrl, fileKey, fileSize, mimeType, uploadedById: session.userId },
    });
    attachedTo = `notice "${notice.title}"`;
    revalidateUrl = `/notices/${ownerId}`;
  } else {
    const task = await prisma.task.findFirst({ where: { id: ownerId, schoolId: session.schoolId } });
    if (!task) return { error: "Task not found." };
    const isOwner = task.assignedToId === session.userId || task.createdById === session.userId;
    if (!isOwner && !roleCan(session, "tasks.manage")) {
      return { error: "You do not have permission to attach files here." };
    }
    await prisma.attachment.create({
      data: { schoolId: session.schoolId, taskId: ownerId, fileName, fileUrl, fileKey, fileSize, mimeType, uploadedById: session.userId },
    });
    attachedTo = `task "${task.title}"`;
    revalidateUrl = `/tasks/${ownerId}`;
  }
  await recordAudit(session, {
    action: "CREATE",
    entityType: "Attachment",
    entityLabel: fileName,
    after: { fileName, fileUrl, fileSize, mimeType, ownerType, ownerId },
    description: `Attached to ${attachedTo}`,
  });

  revalidatePath(revalidateUrl);
  return { success: "Attachment added." };
}

export async function deleteAttachment(input: DeleteAttachmentInput): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!session.schoolId) return { error: "No school context." };

  const parsed = deleteAttachmentSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };

  const attachment = await prisma.attachment.findFirst({ where: { id: parsed.data.id, schoolId: session.schoolId } });
  if (!attachment) return { error: "Attachment not found." };

  const isUploader = attachment.uploadedById === session.userId;
  const canManage =
    (!!attachment.leaveRequestId && roleCan(session, "leave.approve")) ||
    (!!attachment.studentLeaveRequestId && roleCan(session, "leave.approveStudent") && session.role !== "TEACHER") ||
    (!!attachment.homeworkId && roleCan(session, "homework.manage")) ||
    (!!attachment.noticeId && roleCan(session, "notices.manage")) ||
    (!!attachment.taskId && roleCan(session, "tasks.manage"));
  if (!isUploader && !canManage) return { error: "You do not have permission to delete this attachment." };

  await prisma.attachment.delete({ where: { id: attachment.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "Attachment",
    entityId: attachment.id,
    entityLabel: attachment.fileName,
    before: attachment,
  });

  revalidatePath("/leave");
  revalidatePath("/homework");
  revalidatePath("/notices");
  revalidatePath("/tasks");
  return { success: "Attachment removed." };
}
