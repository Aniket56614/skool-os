"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { revalidatePath } from "next/cache";
import { noticeSchema, deleteNoticeSchema, type NoticeInput } from "@/lib/validations/notice";
import { auditRows, recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

/** Audience as one readable value, e.g. "PARENTS, CLASS:cls_1", so a change to it shows up in the diff. */
function audienceSummary(audiences: { audienceType: string; classId?: string | null }[]): string {
  return audiences
    .map((a) => (a.classId ? `${a.audienceType}:${a.classId}` : a.audienceType))
    .sort()
    .join(", ");
}

export async function createNotice(input: NoticeInput): Promise<ActionResult & { noticeId?: string }> {
  const session = await assertPermission("notices.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = noticeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { title, description, priority, publishDate, expiryDate, audienceTypes, classIds } = parsed.data;

  if (classIds.length > 0) {
    const validClasses = await prisma.schoolClass.count({ where: { id: { in: classIds }, schoolId: session.schoolId } });
    if (validClasses !== classIds.length) return { error: "One or more selected classes were not found." };
  }

  const notice = await prisma.notice.create({
    data: {
      schoolId: session.schoolId,
      title,
      description,
      priority,
      publishDate,
      expiryDate,
      createdById: session.userId,
      audiences: {
        create: [
          ...audienceTypes.map((audienceType) => ({ audienceType })),
          ...classIds.map((classId) => ({ audienceType: "CLASS" as const, classId })),
        ],
      },
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "Notice",
    entityId: notice.id,
    entityLabel: notice.title,
    after: {
      ...notice,
      audience: audienceSummary([...audienceTypes.map((audienceType) => ({ audienceType })), ...classIds.map((classId) => ({ audienceType: "CLASS", classId }))]),
    },
  });

  revalidatePath("/notices");
  return { success: "Notice published.", noticeId: notice.id };
}

export async function updateNotice(id: string, input: NoticeInput): Promise<ActionResult> {
  const session = await assertPermission("notices.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = noticeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { title, description, priority, publishDate, expiryDate, audienceTypes, classIds } = parsed.data;

  const notice = await prisma.notice.findFirst({ where: { id, schoolId: session.schoolId }, include: { audiences: true } });
  if (!notice) return { error: "Notice not found." };

  if (classIds.length > 0) {
    const validClasses = await prisma.schoolClass.count({ where: { id: { in: classIds }, schoolId: session.schoolId } });
    if (validClasses !== classIds.length) return { error: "One or more selected classes were not found." };
  }

  await prisma.$transaction([
    prisma.noticeAudience.deleteMany({ where: { noticeId: id } }),
    prisma.notice.update({
      where: { id },
      data: {
        title,
        description,
        priority,
        publishDate,
        expiryDate,
        audiences: {
          create: [
            ...audienceTypes.map((audienceType) => ({ audienceType })),
            ...classIds.map((classId) => ({ audienceType: "CLASS" as const, classId })),
          ],
        },
      },
    }),
    prisma.auditLog.createMany({
      data: auditRows(session, {
        action: "UPDATE",
        entityType: "Notice",
        entityId: id,
        entityLabel: title,
        before: { ...notice, audience: audienceSummary(notice.audiences) },
        after: {
          ...notice,
          title,
          description,
          priority,
          publishDate,
          expiryDate,
          audience: audienceSummary([
            ...audienceTypes.map((audienceType) => ({ audienceType })),
            ...classIds.map((classId) => ({ audienceType: "CLASS", classId })),
          ]),
        },
      }),
    }),
  ]);

  revalidatePath("/notices");
  revalidatePath(`/notices/${id}`);
  return { success: "Notice updated." };
}

export async function deleteNotice(input: { id: string }): Promise<ActionResult> {
  const session = await assertPermission("notices.manage");
  if (!session.schoolId) return { error: "No school context." };

  const parsed = deleteNoticeSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid input." };

  const notice = await prisma.notice.findFirst({ where: { id: parsed.data.id, schoolId: session.schoolId } });
  if (!notice) return { error: "Notice not found." };

  await prisma.notice.delete({ where: { id: notice.id } });
  await recordAudit(session, { action: "DELETE", entityType: "Notice", entityId: notice.id, entityLabel: notice.title, before: notice });

  revalidatePath("/notices");
  return { success: "Notice deleted." };
}
