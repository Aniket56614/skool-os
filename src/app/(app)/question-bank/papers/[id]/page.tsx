import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { questionScope } from "@/lib/question-bank.server";
import { paperItemSchema, totalPaperMarks } from "@/lib/question-bank";
import { PrintPaperButton } from "@/components/question-bank/print-paper-button";
import "./print.css";

export default async function QuestionPaperPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ answers?: string }> }) {
  const session = await requirePermission("questions.manage");
  const { id } = await params;
  const paper = await prisma.questionPaper.findFirst({ where: { id, schoolId: session.schoolId! }, include: { class: true, subject: true, school: { select: { name: true } } } });
  if (!paper || !await questionScope(session, paper.classId, paper.subjectId)) notFound();
  const parsed = paperItemSchema.array().safeParse(paper.items);
  if (!parsed.success) notFound();
  const answers = (await searchParams).answers === "1";
  return <div className="mx-auto max-w-4xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden"><Link href="/question-bank" className="text-sm underline">Back to question bank</Link><div className="flex flex-wrap items-center gap-3"><Link className="text-sm underline" href={`/question-bank/papers/${id}${answers ? "" : "?answers=1"}`}>{answers ? "Student copy" : "Teacher answer key"}</Link><PrintPaperButton /></div></div>
    <article className="question-paper-print surface p-6 sm:p-10">
      <header className="space-y-2 border-b pb-5 text-center"><p className="text-sm text-muted-foreground">{paper.school.name}</p><h1 className="text-2xl font-medium">{paper.title}</h1><p>{paper.class.name} · {paper.subject.name}</p><p className="text-sm tabular-nums">{paper.durationMinutes} minutes · {totalPaperMarks(parsed.data)} marks</p><p className="text-sm font-medium">{answers ? "Teacher copy — answers included" : "Student copy"}</p></header>
      {!answers && <p className="my-6 text-sm">Name: ____________________________ &nbsp; Roll number: __________</p>}
      <ol className="list-decimal space-y-6 pl-5 pt-6">{parsed.data.map(item => <li key={item.id} className="break-inside-avoid pl-2"><div className="flex gap-4"><p className="flex-1 whitespace-pre-wrap">{item.text}</p><span className="shrink-0 text-sm tabular-nums">[{item.marks}]</span></div>{answers ? <p className="mt-3 whitespace-pre-wrap text-sm"><strong>Answer:</strong> {item.answer}</p> : <div className="h-16" />}</li>)}</ol>
    </article>
  </div>;
}
