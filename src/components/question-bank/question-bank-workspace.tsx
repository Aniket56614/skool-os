"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, FileText, Pencil, Archive } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/shared/panel";
import { saveBankQuestion, archiveBankQuestion, createQuestionPaper } from "@/actions/question-bank";
import { QUESTION_LEVELS, totalPaperMarks, type BankQuestion } from "@/lib/question-bank";

const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm";
type Option = { id: string; name: string };
export function QuestionBankWorkspace({ questions, classes, subjects, pairs, papers, userId, canManage }: {
  questions: BankQuestion[]; classes: Option[]; subjects: Option[]; pairs: string[];
  papers: { id: string; title: string; createdAt: string; className: string; subjectName: string }[];
  userId: string; canManage: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [classId, setClassId] = useState(pairs[0]?.split(":")[0] ?? "");
  const [subjectId, setSubjectId] = useState(pairs[0]?.split(":")[1] ?? "");
  const [difficulty, setDifficulty] = useState("");
  const [chapter, setChapter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<BankQuestion | null>(null);
  const [showForm, setShowForm] = useState(false);
  const available = questions.filter(q => q.classId === classId && q.subjectId === subjectId);
  const visible = available.filter(q => (!difficulty || q.difficulty === difficulty) && (!chapter || q.chapter === chapter));
  const picked = available.filter(q => selected.includes(q.id));
  const [status, setStatus] = useState("");
  function changeClass(value: string) { setClassId(value); setSubjectId(pairs.find(pair => pair.startsWith(value + ":"))?.split(":")[1] ?? ""); setSelected([]); setChapter(""); setShowForm(false); }
  function saveQuestion(form: FormData) {
    startTransition(async () => {
      const result = await saveBankQuestion({ ...Object.fromEntries(form), classId, subjectId }, editing?.id);
      if (result.error) { setStatus(result.error); toast.error(result.error); return; }
      setShowForm(false); setEditing(null); setDifficulty(""); setChapter(""); setStatus(result.success ?? "Saved."); toast.success(result.success); router.refresh();
    });
  }
  function buildPaper(form: FormData) {
    startTransition(async () => {
      const result = await createQuestionPaper({ ...Object.fromEntries(form), classId, subjectId, questionIds: selected });
      if (result.error) { setStatus(result.error); toast.error(result.error); return; }
      if (result.id) router.push(`/question-bank/papers/${result.id}`);
    });
  }
  return <div className="space-y-5">
    <Panel title="How to use" description="Teacher and academic office">
      <p className="text-sm text-muted-foreground">Choose your class and subject, add reusable questions, then select questions to save a paper. Open any saved paper to print a student copy or a clearly labelled teacher answer key. Papers keep a snapshot when bank questions change.</p>
    </Panel>
    {pairs.length === 0 ? <Panel title="No teaching assignments"><p className="text-sm text-muted-foreground">Ask the academic office to assign your classes and subjects before using the question bank.</p></Panel> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1 text-sm">Class<select className={selectClass} value={classId} onChange={event => changeClass(event.target.value)}>{classes.filter(c => pairs.some(pair => pair.startsWith(c.id + ":"))).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="space-y-1 text-sm">Subject<select className={selectClass} value={subjectId} onChange={event => { setSubjectId(event.target.value); setSelected([]); setChapter(""); setShowForm(false); }}>{subjects.filter(s => pairs.includes(`${classId}:${s.id}`)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="space-y-1 text-sm">Chapter<select className={selectClass} value={chapter} onChange={event => setChapter(event.target.value)}><option value="">All chapters</option>{[...new Set(available.map(q => q.chapter))].map(name => <option key={name}>{name}</option>)}</select></label>
        <label className="space-y-1 text-sm">Difficulty<select className={selectClass} value={difficulty} onChange={event => setDifficulty(event.target.value)}><option value="">All levels</option>{QUESTION_LEVELS.map(level => <option key={level}>{level}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{visible.length} question{visible.length === 1 ? "" : "s"} in this view</p><Button onClick={() => { setEditing(null); setShowForm(!showForm); }}><Plus /> Add question</Button></div>
      {showForm && <Panel title={editing ? "Edit question" : "New question"}>
        <form key={editing?.id ?? "new"} action={saveQuestion} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3"><label className="space-y-1 text-sm">Chapter<Input name="chapter" defaultValue={editing?.chapter} required maxLength={120} /></label><label className="space-y-1 text-sm">Difficulty<select name="difficulty" className={selectClass} defaultValue={editing?.difficulty ?? "Easy"}>{QUESTION_LEVELS.map(level => <option key={level}>{level}</option>)}</select></label><label className="space-y-1 text-sm">Marks<Input name="marks" type="number" min={1} max={100} defaultValue={editing?.marks ?? 1} required /></label></div>
          <label className="block space-y-1 text-sm">Question<Textarea name="text" defaultValue={editing?.text} required minLength={3} maxLength={5000} rows={3} /></label>
          <label className="block space-y-1 text-sm">Answer or marking guidance<Textarea name="answer" defaultValue={editing?.answer} required maxLength={5000} rows={3} /></label>
          <div className="flex gap-2"><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save question"}</Button><Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button></div>
        </form>
      </Panel>}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Panel title="Question bank">
          {visible.length === 0 ? <p className="text-sm text-muted-foreground">No questions match. Add your first question or change the filters.</p> : <div className="divide-y">{visible.map(q => <div key={q.id} className="py-4 first:pt-0 last:pb-0">
            <label className="flex items-start gap-3"><input className="mt-1 size-4 shrink-0 accent-primary" type="checkbox" checked={selected.includes(q.id)} onChange={event => setSelected(current => event.target.checked ? [...current, q.id] : current.filter(id => id !== q.id))} /><span className="min-w-0"><span className="whitespace-pre-wrap text-sm">{q.text}</span><span className="mt-1 block text-xs text-muted-foreground">{q.chapter} · {q.difficulty} · {q.marks} mark{q.marks === 1 ? "" : "s"}</span></span></label>
            {(canManage || q.createdById === userId) && <div className="mt-2 flex gap-1 pl-7"><Button size="sm" variant="ghost" disabled={pending} onClick={() => { setEditing(q); setShowForm(true); }}><Pencil /> Edit</Button><Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(async () => { const result = await archiveBankQuestion(q.id); if (result.error) toast.error(result.error); else { setSelected(ids => ids.filter(id => id !== q.id)); toast.success(result.success); router.refresh(); } })}><Archive /> Archive</Button></div>}
          </div>)}</div>}
        </Panel>
        <Panel title="Paper draft">
          <p className="mb-4 text-sm tabular-nums" aria-live="polite">{picked.length} questions · {totalPaperMarks(picked)} marks</p>
          <form action={buildPaper} className="space-y-4"><label className="block space-y-1 text-sm">Paper title<Input name="title" placeholder="Practice assessment" minLength={3} maxLength={150} required /></label><label className="block space-y-1 text-sm">Duration (minutes)<Input name="durationMinutes" type="number" min={5} max={360} defaultValue={30} required /></label><Button className="w-full" type="submit" disabled={pending || !picked.length}><FileText /> {pending ? "Saving…" : "Save and review paper"}</Button></form>
          <p className="mt-3 text-xs text-muted-foreground">Chapter and difficulty filters keep your selection. Changing class or subject starts a new draft.</p>
        </Panel>
      </div>
    </>}
    <p role="status" className="text-sm" aria-live="polite">{status}</p>
    <Panel title="Saved papers" description="Most recent 20 papers you can access">
      {papers.length ? <div className="divide-y">{papers.map(paper => <Link key={paper.id} href={`/question-bank/papers/${paper.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0 hover:underline"><span className="text-sm font-medium">{paper.title}<span className="block text-xs font-normal text-muted-foreground">{paper.className} · {paper.subjectName}</span></span><span className="text-xs text-muted-foreground">{new Date(paper.createdAt).toLocaleDateString("en-IN")}</span></Link>)}</div> : <p className="text-sm text-muted-foreground">Saved papers will appear here.</p>}
    </Panel>
  </div>;
}
