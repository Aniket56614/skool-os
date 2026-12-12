"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { notifyUsers } from "@/lib/notifications";
import { revalidatePath } from "next/cache";
import { sendMessageSchema, type SendMessageInput } from "@/lib/validations/message";
import type { ActionResult } from "./auth";

async function teacherCanMessageStudent(schoolId: string, staffId: string, sectionId: string) {
  const [isClassTeacher, teachesSection] = await Promise.all([
    prisma.section.findFirst({ where: { id: sectionId, schoolId, classTeacherId: staffId } }),
    prisma.timetableSlot.findFirst({ where: { schoolId, sectionId, staffId } }),
  ]);
  return !!isClassTeacher || !!teachesSection;
}

export async function sendMessage(input: SendMessageInput): Promise<ActionResult> {
  const session = await assertPermission("messages.view");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = sendMessageSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { studentId, recipientId, body } = parsed.data;

  const student = await prisma.student.findFirst({ where: { id: studentId, schoolId: session.schoolId } });
  if (!student) return { error: "Student not found." };

  if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId: session.schoolId },
      include: { students: { select: { studentId: true } } },
    });
    const linked = guardian?.students.some((s) => s.studentId === studentId);
    if (!linked) return { error: "You can only message about your own child." };
  } else if (session.role === "TEACHER") {
    if (!session.staffId) return { error: "No staff profile linked to your account." };
    const allowed = await teacherCanMessageStudent(session.schoolId, session.staffId, student.sectionId);
    if (!allowed) return { error: "You can only message guardians of students you teach." };
  } else {
    return { error: "You do not have permission to send messages." };
  }

  const recipient = await prisma.user.findFirst({ where: { id: recipientId, schoolId: session.schoolId } });
  if (!recipient) return { error: "Recipient not found." };

  await prisma.message.create({
    data: { schoolId: session.schoolId, studentId, senderId: session.userId, recipientId, body },
  });

  await notifyUsers({
    schoolId: session.schoolId,
    category: "GENERAL",
    title: "New message",
    body: body.length > 140 ? `${body.slice(0, 140)}…` : body,
    userIds: [recipientId],
    relatedEntityType: "Message",
    relatedEntityId: studentId,
    createdById: session.userId,
  });

  revalidatePath(`/messages/${studentId}`);
  revalidatePath("/messages");
  return { success: "Message sent." };
}

/**
 * Unsends one of your own messages, e.g. one sent about the wrong child. The
 * in-app notification that carried its text goes too. Not audited: keeping
 * the text in the audit log would defeat the point of removing it.
 */
export async function deleteMessage(messageId: string): Promise<ActionResult> {
  const session = await assertPermission("messages.view");
  if (!session.schoolId) return { error: "No school context." };
  const message = await prisma.message.findFirst({ where: { id: messageId, schoolId: session.schoolId, senderId: session.userId } });
  if (!message) return { error: "You can only delete messages you sent." };

  const preview = message.body.length > 140 ? `${message.body.slice(0, 140)}…` : message.body;
  await prisma.$transaction([
    prisma.message.delete({ where: { id: messageId } }),
    prisma.notification.deleteMany({
      where: {
        schoolId: session.schoolId,
        relatedEntityType: "Message",
        relatedEntityId: message.studentId,
        createdById: session.userId,
        body: preview,
        createdAt: { gte: message.createdAt },
        recipients: { some: { userId: message.recipientId } },
      },
    }),
  ]);

  revalidatePath(`/messages/${message.studentId}`);
  revalidatePath("/messages");
  return { success: "Message deleted." };
}

export async function markThreadRead(studentId: string): Promise<ActionResult> {
  const session = await assertPermission("messages.view");
  if (!session.schoolId) return { error: "No school context." };

  await prisma.message.updateMany({
    where: { schoolId: session.schoolId, studentId, recipientId: session.userId, readAt: null },
    data: { readAt: new Date() },
  });

  revalidatePath("/messages");
  return { success: "Marked as read." };
}
