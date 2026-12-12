"use client";

import { useState, useTransition, type ReactElement } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { addDays, format, nextFriday } from "date-fns";
import { ClipboardCheck, ListTodo, X } from "lucide-react";
import { taskSchema, type TaskFormInput, type TaskInput } from "@/lib/validations/task";
import { createTask, updateTask } from "@/actions/tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { cn } from "@/lib/utils";

export type AssigneeOption = { id: string; name: string; detail?: string | null };

export type TaskFormValues = {
  id: string;
  title: string;
  description: string | null;
  type: "GENERAL" | "APPROVAL";
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  assignedToId: string | null;
  /** yyyy-MM-dd */
  dueDate: string | null;
  /** The type is locked once anyone has acted on the task. */
  typeLocked: boolean;
};

const NONE = "__none";

const TYPES = [
  { value: "GENERAL" as const, icon: ListTodo, label: "Task", hint: "They do the work, you review it." },
  { value: "APPROVAL" as const, icon: ClipboardCheck, label: "Approval", hint: "They approve or reject a request." },
];

const PRIORITIES = [
  { value: "LOW" as const, label: "Low" },
  { value: "MEDIUM" as const, label: "Medium" },
  { value: "HIGH" as const, label: "High" },
  { value: "URGENT" as const, label: "Urgent" },
];

function dueShortcuts() {
  const today = new Date();
  return [
    { label: "Today", value: format(today, "yyyy-MM-dd") },
    { label: "Tomorrow", value: format(addDays(today, 1), "yyyy-MM-dd") },
    { label: "Friday", value: format(today.getDay() === 5 ? today : nextFriday(today), "yyyy-MM-dd") },
    { label: "In a week", value: format(addDays(today, 7), "yyyy-MM-dd") },
  ];
}

/**
 * Create a task / approval request, or edit one (pass `task`).
 * `driversOnly`: the transport desk's picker — drivers only, and one must be chosen.
 */
export function TaskFormDialog({
  assignees,
  task,
  trigger,
  driversOnly = false,
  defaultAssigneeId,
}: {
  assignees: AssigneeOption[];
  task?: TaskFormValues;
  trigger: ReactElement;
  driversOnly?: boolean;
  /** Preselects someone on a new task (e.g. the driver of the route it was opened from). */
  defaultAssigneeId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const editing = !!task;
  const defaults: TaskFormInput = {
    title: task?.title ?? "",
    description: task?.description ?? "",
    type: task?.type ?? "GENERAL",
    priority: task?.priority ?? "MEDIUM",
    assignedToId: task?.assignedToId ?? defaultAssigneeId ?? undefined,
    dueDate: task?.dueDate ?? undefined,
  };
  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors },
  } = useForm<TaskFormInput, unknown, TaskInput>({ resolver: zodResolver(taskSchema), defaultValues: defaults });

  const type = useWatch({ control, name: "type" }) ?? "GENERAL";
  const priority = useWatch({ control, name: "priority" }) ?? "MEDIUM";
  const assignedToId = useWatch({ control, name: "assignedToId" });
  const dueDate = useWatch({ control, name: "dueDate" }) as string | undefined;

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) reset(defaults);
  }

  function onSubmit(data: TaskInput) {
    startTransition(async () => {
      const result = task ? await updateTask(task.id, data) : await createTask(data);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit task" : type === "APPROVAL" ? "Request an approval" : "New task"}</DialogTitle>
          <DialogDescription>
            {editing ? "Changes are visible to everyone on this task." : "The person you assign will see it in their Tasks & Approvals."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <fieldset disabled={task?.typeLocked} className="space-y-2">
            <legend className="sr-only">Type</legend>
            <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-2">
              {TYPES.map((t) => {
                const selected = type === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setValue("type", t.value)}
                    className={cn(
                      "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-60",
                      selected ? "border-primary/60 bg-primary/8" : "hover:border-border-strong hover:bg-accent/40"
                    )}
                  >
                    <t.icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", selected ? "text-primary" : "text-muted-foreground")} strokeWidth={1.75} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{t.label}</span>
                      <span className="block text-xs text-muted-foreground">{t.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {task?.typeLocked ? <p className="text-xs text-subtle-foreground">The type can&apos;t change once work has started.</p> : null}
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="task-title">{type === "APPROVAL" ? "What needs approving?" : "What needs doing?"}</Label>
            <Input
              id="task-title"
              autoFocus={!editing}
              placeholder={type === "APPROVAL" ? "e.g. Purchase of 20 lab chairs" : "e.g. Submit Class 8 term report drafts"}
              aria-invalid={!!errors.title}
              {...register("title")}
            />
            {errors.title ? <p className="text-sm text-destructive">{errors.title.message}</p> : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-description">
              Details <span className="font-normal text-subtle-foreground">(optional)</span>
            </Label>
            <Textarea id="task-description" rows={3} placeholder="Context, links, what “done” looks like…" {...register("description")} />
          </div>

          <div className="space-y-2">
            <Label>{driversOnly ? "Driver" : type === "APPROVAL" ? "Who approves?" : "Assign to"}</Label>
            <Select value={assignedToId || NONE} onValueChange={(v) => setValue("assignedToId", v && v !== NONE ? String(v) : undefined)}>
              <SelectTrigger className="w-full">
                <SelectValue>
                  {(v: string) => (v === NONE ? (driversOnly ? (assignees.length ? "Choose a driver" : "No driver logins yet") : "Unassigned — anyone who manages tasks") : (assignees.find((a) => a.id === v)?.name ?? "Unknown"))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {driversOnly ? null : <SelectItem value={NONE}>Unassigned</SelectItem>}
                {assignees.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                    {a.detail ? <span className="text-xs text-subtle-foreground"> · {a.detail}</span> : null}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Priority</Label>
            <SegmentedControl label="Priority" value={priority} onChange={(v) => setValue("priority", v)} options={PRIORITIES} className="w-full" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-due">
              Due <span className="font-normal text-subtle-foreground">(optional)</span>
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input id="task-due" type="date" className="sm:w-44" {...register("dueDate", { setValueAs: (v) => v || undefined })} />
              <div className="grid grid-cols-2 gap-1.5 min-[400px]:grid-cols-4 sm:flex sm:flex-wrap">
                {dueShortcuts().map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => setValue("dueDate", s.value)}
                    className={cn(
                      "h-8 rounded-md border px-2 text-xs font-medium transition-colors",
                      dueDate === s.value ? "border-primary/60 bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {dueDate ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="self-start text-muted-foreground sm:self-auto"
                  onClick={() => setValue("dueDate", undefined)}
                >
                  <X /> No date
                </Button>
              ) : null}
            </div>
          </div>

          <DialogFooter>
            <Button type="submit" loading={isPending}>
              {editing ? "Save changes" : type === "APPROVAL" ? "Send request" : "Create task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
