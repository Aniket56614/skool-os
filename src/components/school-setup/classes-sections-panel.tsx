"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import {
  createSchoolClasses,
  createSections,
  deleteSchoolClass,
  deleteSection,
  moveSchoolClass,
  updateSchoolClass,
  updateSection,
  updateSectionClassTeacher,
} from "@/actions/academic-structure";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDelete, EditDialog, Field, InlineAdd, Meta, RowMenu, plural, runAndToast, useSetupAction } from "./setup-ui";
import { cn } from "@/lib/utils";

type SectionData = { id: string; name: string; classTeacherId: string | null; studentCount: number };
type ClassData = { id: string; name: string; studentCount: number; sections: SectionData[] };
type StaffOption = { id: string; name: string };

const NONE = "__none__";
const STANDARD_CLASSES = ["Nursery", "LKG", "UKG", ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`)];

/** "A, B, C" → ["A", "B", "C"]. */
function splitList(value: string) {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ClassesSectionsPanel({ classes, staff, canManage }: { classes: ClassData[]; staff: StaffOption[]; canManage: boolean }) {
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<{ kind: "class" | "section"; id: string; name: string; label: string } | null>(null);
  const [deleting, setDeleting] = useState<{ kind: "class" | "section"; id: string; label: string; sections?: number } | null>(null);
  const { isPending, run } = useSetupAction();

  const sectionCount = classes.reduce((n, c) => n + c.sections.length, 0);
  const missingTeacher = classes.reduce((n, c) => n + c.sections.filter((s) => !s.classTeacherId).length, 0);
  const teacherName = (id: string | null) => staff.find((s) => s.id === id)?.name;

  const addButton = canManage ? (
    <Button size="sm" onClick={() => setAdding(true)}>
      <Plus /> Add classes
    </Button>
  ) : null;

  return (
    <Panel
      title="Classes & sections"
      description={
        classes.length
          ? [plural(classes.length, "class", "classes"), plural(sectionCount, "section"), missingTeacher ? `${missingTeacher} without a class teacher` : null]
              .filter(Boolean)
              .join(" · ")
          : "The order here is the order classes appear everywhere."
      }
      action={classes.length ? addButton : null}
      flush={classes.length > 0}
    >
      {classes.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No classes yet"
          description="Start from the standard list (Nursery to Class 12) or type your own."
          action={addButton}
          bordered={false}
        />
      ) : (
        <ul className="divide-y">
          {classes.map((cls, index) => (
            <li key={cls.id} className="px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-heading truncate">{cls.name}</h3>
                  <Meta items={[plural(cls.sections.length, "section"), plural(cls.studentCount, "student")]} />
                </div>
                {canManage ? (
                  <RowMenu
                    label={cls.name}
                    disabled={isPending}
                    actions={[
                      { label: "Rename", icon: Pencil, onSelect: () => setRenaming({ kind: "class", id: cls.id, name: cls.name, label: cls.name }) },
                      { label: "Move up", icon: ArrowUp, disabled: index === 0, onSelect: () => run(() => moveSchoolClass(cls.id, "up")) },
                      { label: "Move down", icon: ArrowDown, disabled: index === classes.length - 1, onSelect: () => run(() => moveSchoolClass(cls.id, "down")) },
                      "separator",
                      {
                        label: "Delete class",
                        icon: Trash2,
                        destructive: true,
                        onSelect: () => setDeleting({ kind: "class", id: cls.id, label: cls.name, sections: cls.sections.length }),
                      },
                    ]}
                  />
                ) : null}
              </div>

              <div className="mt-2.5 space-y-1.5">
                {cls.sections.length === 0 ? (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span aria-hidden className="tone-amber size-1.5 rounded-full bg-tone" />
                    No sections yet — students can&apos;t be admitted to this class until it has one.
                  </p>
                ) : (
                  cls.sections.map((section) => (
                    <div key={section.id} className="flex items-center gap-2.5 rounded-lg border bg-surface/60 py-1.5 pr-1.5 pl-1.5 sm:gap-3">
                      <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 text-xs font-semibold">
                        {section.name}
                      </span>
                      <div className="min-w-0 flex-1">
                        {canManage ? (
                          <Select
                            value={section.classTeacherId ?? NONE}
                            onValueChange={(v) => v && run(() => updateSectionClassTeacher(section.id, v === NONE ? null : v))}
                          >
                            <SelectTrigger
                              aria-label={`Class teacher for ${cls.name} ${section.name}`}
                              className={cn("h-8 w-full max-w-64 text-xs", !section.classTeacherId && "text-muted-foreground")}
                            >
                              {!section.classTeacherId ? <span aria-hidden className="tone-amber size-1.5 shrink-0 rounded-full bg-tone" /> : null}
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>No class teacher</SelectItem>
                              {staff.map((s) => (
                                <SelectItem key={s.id} value={s.id}>
                                  {s.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <p className={cn("truncate text-xs", section.classTeacherId ? "text-foreground" : "text-muted-foreground")}>
                            {teacherName(section.classTeacherId) ?? "No class teacher"}
                          </p>
                        )}
                      </div>
                      <span className="hidden shrink-0 text-xs text-subtle-foreground tabular-nums xs:inline">{plural(section.studentCount, "student")}</span>
                      {canManage ? (
                        <RowMenu
                          label={`${cls.name} ${section.name}`}
                          disabled={isPending}
                          actions={[
                            {
                              label: "Rename",
                              icon: Pencil,
                              onSelect: () => setRenaming({ kind: "section", id: section.id, name: section.name, label: `${cls.name} ${section.name}` }),
                            },
                            "separator",
                            {
                              label: "Delete section",
                              icon: Trash2,
                              destructive: true,
                              onSelect: () => setDeleting({ kind: "section", id: section.id, label: `${cls.name} ${section.name}` }),
                            },
                          ]}
                        />
                      ) : null}
                    </div>
                  ))
                )}
                {canManage ? (
                  <InlineAdd
                    ariaLabel={`Add sections to ${cls.name}`}
                    placeholder={cls.sections.length ? "Add more, e.g. D" : "Add sections, e.g. A, B, C"}
                    buttonLabel="Section"
                    className="max-w-sm pt-1"
                    onAdd={(value) => runAndToast(createSections({ classId: cls.id, names: splitList(value) }))}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <AddClassesDialog open={adding} onOpenChange={setAdding} existing={classes.map((c) => c.name)} />

      <RenameDialog target={renaming} onClose={() => setRenaming(null)} />

      <ConfirmDelete
        target={deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.label ?? ""}?`}
        description={
          deleting?.kind === "class"
            ? `${deleting.sections ? `Its ${plural(deleting.sections, "section")} will go too. ` : ""}A class that still has students, attendance, fee structures, exam papers or syllabus can't be deleted.`
            : "A section that still has students, attendance, timetable periods or homework can't be deleted."
        }
        action={() => (deleting!.kind === "class" ? deleteSchoolClass(deleting!.id) : deleteSection(deleting!.id))}
      />
    </Panel>
  );
}

function RenameDialog({
  target,
  onClose,
}: {
  target: { kind: "class" | "section"; id: string; name: string; label: string } | null;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [lastId, setLastId] = useState<string | null>(null);
  // Re-seed the input whenever a different row is opened.
  if (target && target.id !== lastId) {
    setLastId(target.id);
    setName(target.name);
  }

  return (
    <EditDialog
      open={!!target}
      onOpenChange={(o) => {
        if (!o) {
          setLastId(null);
          onClose();
        }
      }}
      title={`Rename ${target?.label ?? ""}`}
      onSubmit={() => {
        if (!target || !name.trim()) return null;
        return target.kind === "class" ? updateSchoolClass(target.id, { name: name.trim() }) : updateSection(target.id, { name: name.trim() });
      }}
    >
      <Field label={target?.kind === "section" ? "Section name" : "Class name"} htmlFor="rename-input">
        <Input id="rename-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
    </EditDialog>
  );
}

function AddClassesDialog({ open, onOpenChange, existing }: { open: boolean; onOpenChange: (o: boolean) => void; existing: string[] }) {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  const available = STANDARD_CLASSES.filter((n) => !taken.has(n.toLowerCase()));
  const [picked, setPicked] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [wasOpen, setWasOpen] = useState(false);
  // Seed each time the dialog opens: a fresh school gets Class 1–10 pre-picked.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicked(existing.length === 0 ? available.filter((n) => /^Class ([1-9]|10)$/.test(n)) : []);
      setCustom("");
    }
  }

  const toggle = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));
  const names = [...STANDARD_CLASSES.filter((n) => picked.includes(n)), ...splitList(custom)];

  return (
    <EditDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add classes"
      description="Pick from the standard list, type your own, or both. New classes go to the end of the order."
      submitLabel={names.length > 1 ? `Add ${names.length} classes` : "Add class"}
      onSubmit={() => (names.length ? createSchoolClasses({ names }) : null)}
      className="sm:max-w-lg"
    >
      {available.length ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Standard classes</p>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="xs" onClick={() => setPicked(available)}>
                All
              </Button>
              <Button type="button" variant="ghost" size="xs" onClick={() => setPicked([])}>
                None
              </Button>
            </div>
          </div>
          <div role="group" aria-label="Standard classes" className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {available.map((n) => {
              const on = picked.includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(n)}
                  className={cn(
                    "h-8 truncate rounded-lg border px-2 text-xs font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                    on ? "border-primary/50 bg-primary/12 text-foreground" : "border-input text-subtle-foreground hover:border-border-strong hover:text-foreground"
                  )}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <Field label="Other classes" htmlFor="custom-classes" hint="Separate with commas, e.g. Pre-Nursery, Class 11 Science">
        <Input id="custom-classes" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Optional" />
      </Field>
    </EditDialog>
  );
}
