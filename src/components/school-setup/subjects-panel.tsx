"use client";

import { useState } from "react";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { createSubject, deleteSubject, updateSubject } from "@/actions/academic-structure";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDelete, EditDialog, Field, Meta, RowMenu, plural } from "./setup-ui";

type Subject = { id: string; name: string; code: string; departmentId: string | null; teacherCount: number };
type Department = { id: string; name: string };
type Draft = { id?: string; name: string; code: string; departmentId: string; codeTouched: boolean };

const NONE = "__none__";

/** "Mathematics" → "MATH", "Social Studies" → "SS". */
function suggestCode(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.map((w) => w[0]).join("").slice(0, 6).toUpperCase();
  return (words[0] ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase();
}

export function SubjectsPanel({ subjects, departments, canManage }: { subjects: Subject[]; departments: Department[]; canManage: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Subject | null>(null);

  const groups = [
    ...departments.map((d) => ({ key: d.id, name: d.name, items: subjects.filter((s) => s.departmentId === d.id) })),
    { key: NONE, name: departments.length ? "No department" : "", items: subjects.filter((s) => !s.departmentId || !departments.some((d) => d.id === s.departmentId)) },
  ].filter((g) => g.items.length > 0);

  const addButton = canManage ? (
    <Button size="sm" onClick={() => setDraft({ name: "", code: "", departmentId: NONE, codeTouched: false })}>
      <Plus /> Add subject
    </Button>
  ) : null;

  return (
    <Panel
      title="Subjects"
      description={subjects.length ? plural(subjects.length, "subject") : "Used by the timetable, homework, exams and syllabus."}
      action={subjects.length ? addButton : null}
      flush={subjects.length > 0}
    >
      {subjects.length === 0 ? (
        <EmptyState icon={BookOpen} title="No subjects yet" description="Add the subjects you teach, each with a short code." action={addButton} bordered={false} />
      ) : (
        <div className="divide-y">
          {groups.map((g) => (
            <div key={g.key}>
              {g.name ? (
                <p className="text-label bg-muted/30 px-4 py-2 sm:px-5">
                  {g.name} <span className="text-subtle-foreground/70">· {g.items.length}</span>
                </p>
              ) : null}
              <ul className="divide-y">
                {g.items.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                    <span className="inline-flex h-6 min-w-12 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 font-mono text-[0.6875rem] font-medium text-muted-foreground">
                      {s.code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{s.name}</p>
                      <Meta items={[s.teacherCount ? `Taught by ${plural(s.teacherCount, "teacher")}` : "No teachers linked yet"]} />
                    </div>
                    {canManage ? (
                      <RowMenu
                        label={s.name}
                        actions={[
                          {
                            label: "Edit",
                            icon: Pencil,
                            onSelect: () => setDraft({ id: s.id, name: s.name, code: s.code, departmentId: s.departmentId ?? NONE, codeTouched: true }),
                          },
                          "separator",
                          { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleting(s) },
                        ]}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <EditDialog
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title={draft?.id ? "Edit subject" : "Add subject"}
        submitLabel={draft?.id ? "Save" : "Add subject"}
        onSubmit={() => {
          if (!draft || !draft.name.trim() || !draft.code.trim()) return null;
          const input = { name: draft.name.trim(), code: draft.code.trim(), departmentId: draft.departmentId === NONE ? undefined : draft.departmentId };
          return draft.id ? updateSubject(draft.id, input) : createSubject(input);
        }}
      >
        {draft ? (
          <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
            <Field label="Name" htmlFor="subject-name">
              <Input
                id="subject-name"
                placeholder="Mathematics"
                value={draft.name}
                autoFocus
                onChange={(e) => setDraft({ ...draft, name: e.target.value, code: draft.codeTouched ? draft.code : suggestCode(e.target.value) })}
              />
            </Field>
            <Field label="Code" htmlFor="subject-code">
              <Input
                id="subject-code"
                placeholder="MATH"
                className="font-mono uppercase"
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase(), codeTouched: true })}
              />
            </Field>
            <Field label="Department" className="col-span-2" hint={departments.length ? undefined : "Add departments to group subjects (optional)."}>
              <Select value={draft.departmentId} onValueChange={(v) => setDraft({ ...draft, departmentId: v ?? NONE })} disabled={departments.length === 0}>
                <SelectTrigger className="w-full" aria-label="Department">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No department</SelectItem>
                  {departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        ) : null}
      </EditDialog>

      <ConfirmDelete
        target={deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? "subject"}?`}
        description="Teacher links go with it. A subject that's on the timetable, in homework, exams or the syllabus can't be deleted."
        action={() => deleteSubject(deleting!.id)}
      />
    </Panel>
  );
}
