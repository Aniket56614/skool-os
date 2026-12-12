"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createSyllabusUnit,
  updateSyllabusUnit,
  deleteSyllabusUnit,
  reorderSyllabusUnit,
  createSyllabusTopic,
  renameSyllabusTopic,
  deleteSyllabusTopic,
  reorderSyllabusTopic,
} from "@/actions/academic-tracking";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowDown, ArrowUp, BookOpen, Check, ChevronRight, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { UnitProgressRow } from "./unit-progress-row";
import { unitCompletionPercent, isUnitDelayed, toDateInputValue } from "./syllabus-utils";

type Topic = { id: string; name: string; isCompleted: boolean };
type Unit = { id: string; name: string; label: string; targetDate: Date | null; topics: Topic[] };

export function AdminUnitsPanel({
  units,
  classId,
  subjectId,
  title,
  description,
}: {
  units: Unit[];
  classId: string;
  subjectId: string;
  title: string;
  description: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [newUnitName, setNewUnitName] = useState("");
  const [newUnitDate, setNewUnitDate] = useState("");
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDate, setEditDate] = useState("");
  const [topicDrafts, setTopicDrafts] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<Unit | null>(null);
  const [renamingTopic, setRenamingTopic] = useState<{ id: string; name: string } | null>(null);

  const showAddForm = adding || units.length === 0;

  function run(action: () => Promise<{ error?: string; success?: string }>, onSuccess?: () => void, quiet = false) {
    startTransition(async () => {
      const result = await action();
      if (result.error) toast.error(result.error);
      else {
        if (!quiet) toast.success(result.success);
        onSuccess?.();
      }
    });
  }

  function handleAddUnit() {
    const name = newUnitName.trim();
    if (!name) return;
    run(
      () => createSyllabusUnit({ classId, subjectId, name, targetDate: newUnitDate || undefined }),
      () => {
        setNewUnitName("");
        setNewUnitDate("");
        setAdding(false);
      }
    );
  }

  function startEdit(unit: Unit) {
    setEditingUnitId(unit.id);
    setEditName(unit.name);
    setEditDate(toDateInputValue(unit.targetDate));
  }

  function handleSaveEdit(unitId: string) {
    const name = editName.trim();
    if (!name) return;
    run(() => updateSyllabusUnit(unitId, { name, targetDate: editDate || undefined }), () => setEditingUnitId(null));
  }

  function handleRenameTopic() {
    if (!renamingTopic) return;
    const name = renamingTopic.name.trim();
    if (!name) return;
    run(() => renameSyllabusTopic(renamingTopic.id, name), () => setRenamingTopic(null), true);
  }

  function handleAddTopic(unitId: string) {
    const name = (topicDrafts[unitId] ?? "").trim();
    if (!name) return;
    run(() => createSyllabusTopic({ unitId, name }), () => setTopicDrafts((d) => ({ ...d, [unitId]: "" })), true);
  }

  return (
    <>
      <Panel
        title={title}
        description={description}
        icon={BookOpen}
        flush
        action={
          units.length > 0 && !adding ? (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus /> Add unit
            </Button>
          ) : undefined
        }
      >
        {showAddForm ? (
          <form
            className="flex flex-col gap-2.5 border-b bg-muted/20 px-4 py-3.5 sm:flex-row sm:items-end sm:px-5"
            onSubmit={(e) => {
              e.preventDefault();
              handleAddUnit();
            }}
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <Label htmlFor="new-unit-name" className="text-xs text-muted-foreground">
                {units.length === 0 ? "No units yet — add the first one" : "Unit name"}
              </Label>
              <Input
                id="new-unit-name"
                placeholder="e.g. Algebra"
                autoFocus={adding}
                value={newUnitName}
                onChange={(e) => setNewUnitName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-[1fr_auto] items-end gap-2 sm:contents">
              <div className="space-y-1.5">
                <Label htmlFor="new-unit-date" className="text-xs text-muted-foreground">
                  Target date
                </Label>
                <Input id="new-unit-date" type="date" value={newUnitDate} onChange={(e) => setNewUnitDate(e.target.value)} />
              </div>
              <div className="flex gap-2">
                {units.length > 0 ? (
                  <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                    Cancel
                  </Button>
                ) : null}
                <Button type="submit" disabled={isPending || !newUnitName.trim()}>
                  <Plus /> Add
                </Button>
              </div>
            </div>
          </form>
        ) : null}

        <ul className="divide-y">
          {units.map((unit, index) => {
            const percent = unitCompletionPercent(unit.topics);
            const delayed = isUnitDelayed(unit.targetDate, percent);
            const isOpen = !!expanded[unit.id];
            const done = unit.topics.filter((t) => t.isCompleted).length;

            if (editingUnitId === unit.id) {
              return (
                <li key={unit.id}>
                  <form
                    className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSaveEdit(unit.id);
                    }}
                  >
                    <Input className="sm:flex-1" aria-label="Unit name" autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} />
                    <div className="grid grid-cols-[1fr_auto] gap-2 sm:contents">
                      <Input type="date" aria-label="Target date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
                      <div className="flex gap-2">
                        <Button type="button" variant="ghost" onClick={() => setEditingUnitId(null)}>
                          Cancel
                        </Button>
                        <Button type="submit" disabled={isPending || !editName.trim()}>
                          Save
                        </Button>
                      </div>
                    </div>
                  </form>
                </li>
              );
            }

            return (
              <li key={unit.id}>
                <div className="flex items-start gap-1 py-3 pr-2 pl-2 sm:pr-3 sm:pl-3">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-1.5 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    onClick={() => setExpanded((e) => ({ ...e, [unit.id]: !e[unit.id] }))}
                  >
                    <ChevronRight
                      className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200", isOpen && "rotate-90")}
                    />
                    <UnitProgressRow
                      name={unit.label}
                      percent={percent}
                      targetDate={unit.targetDate}
                      delayed={delayed}
                      meta={unit.topics.length > 0 ? `${done} of ${unit.topics.length} topics` : "No topics yet"}
                    />
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button size="icon-sm" variant="ghost" aria-label={`Actions for ${unit.label}`} disabled={isPending} />}
                    >
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onClick={() => startEdit(unit)}>
                        <Pencil /> Rename / date
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={index === 0} onClick={() => run(() => reorderSyllabusUnit({ id: unit.id, direction: "up" }), undefined, true)}>
                        <ArrowUp /> Move up
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={index === units.length - 1}
                        onClick={() => run(() => reorderSyllabusUnit({ id: unit.id, direction: "down" }), undefined, true)}
                      >
                        <ArrowDown /> Move down
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setDeleting(unit)}>
                        <Trash2 /> Delete unit
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {isOpen ? (
                  <div className="pb-3.5 pl-10 pr-3 sm:pl-11 sm:pr-5">
                    <ul className="space-y-0.5 border-l pl-3">
                      {unit.topics.map((topic, topicIndex) => (
                        <li key={topic.id} className="group/topic flex min-h-9 items-center gap-2.5 text-sm">
                          <span
                            className={cn(
                              "flex size-4.5 shrink-0 items-center justify-center rounded-full",
                              topic.isCompleted ? "tone-emerald bg-tone/15 text-tone" : "ring-1 ring-border-strong ring-inset"
                            )}
                            aria-label={topic.isCompleted ? "Completed" : "Not yet covered"}
                          >
                            {topic.isCompleted ? <Check className="size-3" strokeWidth={2.5} /> : null}
                          </span>
                          {renamingTopic?.id === topic.id ? (
                            <form
                              className="flex min-w-0 flex-1 gap-2"
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleRenameTopic();
                              }}
                            >
                              <Input
                                autoFocus
                                aria-label={`New name for ${topic.name}`}
                                value={renamingTopic.name}
                                maxLength={150}
                                onChange={(e) => setRenamingTopic({ id: topic.id, name: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") setRenamingTopic(null);
                                }}
                                className="h-8"
                              />
                              <Button type="submit" size="sm" disabled={isPending || !renamingTopic.name.trim()}>
                                Save
                              </Button>
                              <Button type="button" size="sm" variant="ghost" onClick={() => setRenamingTopic(null)}>
                                Cancel
                              </Button>
                            </form>
                          ) : (
                            <span className={cn("min-w-0 flex-1", topic.isCompleted && "text-muted-foreground")}>{topic.name}</span>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={`Actions for ${topic.name}`}
                                  disabled={isPending}
                                  className="opacity-100 sm:opacity-0 sm:group-hover/topic:opacity-100 sm:focus-visible:opacity-100 sm:aria-expanded:opacity-100"
                                />
                              }
                            >
                              <MoreHorizontal />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-40">
                              <DropdownMenuItem onClick={() => setRenamingTopic({ id: topic.id, name: topic.name })}>
                                <Pencil /> Rename
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={topicIndex === 0}
                                onClick={() => run(() => reorderSyllabusTopic({ id: topic.id, direction: "up" }), undefined, true)}
                              >
                                <ArrowUp /> Move up
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={topicIndex === unit.topics.length - 1}
                                onClick={() => run(() => reorderSyllabusTopic({ id: topic.id, direction: "down" }), undefined, true)}
                              >
                                <ArrowDown /> Move down
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onClick={() => run(() => deleteSyllabusTopic(topic.id))}>
                                <Trash2 /> Remove topic
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </li>
                      ))}
                    </ul>
                    <form
                      className="mt-2 flex gap-2 pl-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAddTopic(unit.id);
                      }}
                    >
                      <Input
                        placeholder="Add a topic"
                        aria-label={`New topic in ${unit.label}`}
                        className="h-8"
                        value={topicDrafts[unit.id] ?? ""}
                        onChange={(e) => setTopicDrafts((d) => ({ ...d, [unit.id]: e.target.value }))}
                      />
                      <Button type="submit" size="sm" variant="outline" disabled={isPending || !(topicDrafts[unit.id] ?? "").trim()}>
                        <Plus /> Add
                      </Button>
                    </form>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Panel>

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this unit?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{deleting?.label}&quot; and its {deleting?.topics.length ?? 0} topic{deleting?.topics.length === 1 ? "" : "s"} will be removed,
              including any progress teachers have marked.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const unit = deleting;
                setDeleting(null);
                if (unit) run(() => deleteSyllabusUnit(unit.id));
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
