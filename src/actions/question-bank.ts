"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { questionSchema, paperSchema } from "@/lib/question-bank";
import { questionScope } from "@/lib/question-bank.server";
import { roleCan } from "@/lib/rbac";
import type { ActionResult } from "./auth";

export async function saveBankQuestion(input: unknown, id?: string): Promise<ActionResult> {
  const session = await assertPermission("questions.manage");
  const parsed = questionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!await questionScope(session, parsed.data.classId, parsed.data.subjectId)) return { error: "Choose a class and subject you teach in this school." };
  const before = id ? await prisma.questionBankItem.findFirst({ where: { id, schoolId: session.schoolId! } }) : null;
  if (id && (!before || (!roleCan(session, "exams.manage") && before.createdById !== session.userId))) return { error: "You can only edit your own questions." };
  await prisma.$transaction(async tx => {
    const after = before
      ? await tx.questionBankItem.update({ where: { id: before.id, schoolId: session.schoolId! }, data: parsed.data })
      : await tx.questionBankItem.create({ data: { ...parsed.data, schoolId: session.schoolId!, createdById: session.userId } });
    await recordAudit(session, { action: before ? "UPDATE" : "CREATE", entityType: "QuestionBankItem", entityId: after.id, entityLabel: after.chapter, before, after }, tx);
  });
  revalidatePath("/question-bank");
  return { success: before ? "Question updated. Saved papers keep their original copy." : "Question added to the bank." };
}

export async function archiveBankQuestion(id: string): Promise<ActionResult> {
  const session = await assertPermission("questions.manage");
  const question = await prisma.questionBankItem.findFirst({ where: { id, schoolId: session.schoolId! } });
  if (!question || !await questionScope(session, question.classId, question.subjectId) || (!roleCan(session, "exams.manage") && question.createdById !== session.userId)) return { error: "Question unavailable or you cannot archive it." };
  await prisma.$transaction(async tx => {
    await tx.questionBankItem.update({ where: { id, schoolId: session.schoolId! }, data: { isActive: false } });
    await recordAudit(session, { action: "UPDATE", entityType: "QuestionBankItem", entityId: id, entityLabel: question.chapter, description: "Archived question; existing paper snapshots retained." }, tx);
  });
  revalidatePath("/question-bank");
  return { success: "Question archived. Saved papers are unchanged." };
}

export async function createQuestionPaper(input: unknown): Promise<ActionResult & { id?: string }> {
  const session = await assertPermission("questions.manage");
  const parsed = paperSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { classId, subjectId, questionIds, ...details } = parsed.data;
  if (!await questionScope(session, classId, subjectId)) return { error: "Choose a class and subject you teach in this school." };
  const rows = await prisma.questionBankItem.findMany({ where: { id: { in: questionIds }, schoolId: session.schoolId!, classId, subjectId, isActive: true } });
  if (rows.length !== questionIds.length) return { error: "Some questions are unavailable or belong to another class or subject. Refresh the bank." };
  const items = questionIds.map(id => { const q = rows.find(row => row.id === id)!; return { id: q.id, text: q.text, answer: q.answer, marks: q.marks }; });
  const paper = await prisma.$transaction(async tx => {
    const paper = await tx.questionPaper.create({ data: { ...details, classId, subjectId, schoolId: session.schoolId!, createdById: session.userId, items } });
    await recordAudit(session, { action: "CREATE", entityType: "QuestionPaper", entityId: paper.id, entityLabel: paper.title, description: `Saved a paper snapshot with ${items.length} questions.` }, tx);
    return paper;
  });
  revalidatePath("/question-bank");
  return { success: "Paper saved.", id: paper.id };
}
