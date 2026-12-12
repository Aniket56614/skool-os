import { FileQuestion } from "lucide-react";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { markingScope, canMarkPaper } from "@/lib/exam-access";
import { questionPairFilter } from "@/lib/question-bank.server";
import { PageHeader } from "@/components/shared/page-header";
import { QuestionBankWorkspace } from "@/components/question-bank/question-bank-workspace";
import type { BankQuestion } from "@/lib/question-bank";

export default async function QuestionBankPage() {
  const session = await requirePermission("questions.manage");
  if (!session.schoolId) return null;
  const filter = await questionPairFilter(session);
  const [classes, subjects, questions, papers, scope] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, select: { id: true, name: true }, orderBy: { order: "asc" } }),
    prisma.subject.findMany({ where: { schoolId: session.schoolId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.questionBankItem.findMany({ where: { schoolId: session.schoolId, isActive: true, ...filter }, orderBy: { createdAt: "desc" }, take: 500 }),
    prisma.questionPaper.findMany({ where: { schoolId: session.schoolId, ...filter }, include: { class: { select: { name: true } }, subject: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
    markingScope(session, session.schoolId),
  ]);
  const pairs = classes.flatMap(c => subjects.filter(s => canMarkPaper(scope, c.id, s.id)).map(s => `${c.id}:${s.id}`));
  return <div><PageHeader title="Question Bank" description="Reusable questions and saved examination papers." icon={FileQuestion} /><QuestionBankWorkspace classes={classes} subjects={subjects} pairs={pairs} questions={questions.map(({ id, classId, subjectId, createdById, chapter, text, answer, difficulty, marks }) => ({ id, classId, subjectId, createdById, chapter, text, answer, difficulty, marks } as BankQuestion))} papers={papers.map(p => ({ id: p.id, title: p.title, createdAt: p.createdAt.toISOString(), className: p.class.name, subjectName: p.subject.name }))} userId={session.userId} canManage={roleCan(session, "exams.manage")} /></div>;
}
