import { notFound } from "next/navigation";
import type { Prisma, TaskStatus } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { taskAssigneeOptions } from "@/lib/task-assignees";
import { personName, withProfileNames } from "@/lib/user-display";
import { daysUntil, shortDueDate } from "@/lib/homework";
import { getAllowedNextStatuses } from "@/lib/task-transitions";
import { PRIORITY_LABELS, isTaskOpen, needsViewer, taskDueLabel, taskStatusLabel, taskSteps, waitingOn, type TaskStep } from "@/lib/tasks";
import type { Tone } from "@/lib/tones";
import { PageHeader } from "@/components/shared/page-header";
import { DetailList, ProfileBackLink } from "@/components/shared/profile";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { AttachmentUploader } from "@/components/shared/attachment-uploader";
import { TaskStatusActions } from "@/components/tasks/task-status-actions";
import { TaskActivity, type TaskActivityItem } from "@/components/tasks/task-activity";
import { TaskManageActions } from "@/components/tasks/task-manage-actions";
import { cn } from "@/lib/utils";
import { CalendarDays, Check, ClipboardCheck, FileText, History, ListTodo, Paperclip, X } from "lucide-react";

function stamp(d: Date) {
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

function day(d: Date) {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

const STATUS_EVENT: Record<TaskStatus, { text: string; tone: Tone }> = {
  PENDING: { text: "reopened it", tone: "amber" },
  IN_PROGRESS: { text: "started working on it", tone: "blue" },
  SUBMITTED: { text: "submitted it for review", tone: "violet" },
  REVIEWED: { text: "marked it reviewed", tone: "cyan" },
  DONE: { text: "marked it complete", tone: "emerald" },
  APPROVED: { text: "approved the request", tone: "emerald" },
  REJECTED: { text: "rejected the request", tone: "rose" },
};

const FIELD_LABELS: Record<string, string> = {
  title: "title",
  description: "details",
  priority: "priority",
  dueDate: "due date",
  assignedToId: "assignee",
  type: "type",
};

/** Turns one audit row into a line of the activity feed. */
function auditEvent(row: { action: string; previousValue: Prisma.JsonValue; newValue: Prisma.JsonValue }, isApproval: boolean) {
  if (row.action === "CREATE") return { text: isApproval ? "requested approval" : "created the task", tone: "neutral" as Tone };
  const before = (row.previousValue ?? {}) as Record<string, unknown>;
  const after = (row.newValue ?? {}) as Record<string, unknown>;
  if (typeof after.status === "string") {
    const sentBack = after.status === "IN_PROGRESS" && (before.status === "SUBMITTED" || before.status === "REVIEWED");
    return sentBack ? { text: "sent it back for changes", tone: "amber" as Tone } : STATUS_EVENT[after.status as TaskStatus];
  }
  const fields = Object.keys(after)
    .map((k) => FIELD_LABELS[k])
    .filter(Boolean);
  if (fields.length === 0) return null;
  return { text: `changed the ${fields.join(", ").replace(/, ([^,]*)$/, " and $1")}`, tone: "neutral" as Tone };
}

export default async function TaskDetailPage({ params }: PageProps<"/tasks/[id]">) {
  const session = await requirePermission("tasks.viewOwn");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const { id } = await params;

  const canManage = roleCan(session, "tasks.manage");

  const task = await prisma.task.findFirst({
    where: canManage ? { id, schoolId } : { id, schoolId, OR: [{ assignedToId: session.userId }, { createdById: session.userId }] },
    include: {
      createdBy: withProfileNames,
      assignedTo: withProfileNames,
      attachments: true,
      comments: { include: { author: withProfileNames }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!task) notFound();

  const isAssignee = task.assignedToId === session.userId;
  const isCreator = task.createdById === session.userId;
  const isOwner = isAssignee || isCreator;
  const canEdit = isCreator || canManage;
  const ctx = { isAssignee, isCreator, canManage };

  const [history, assignees] = await Promise.all([
    prisma.auditLog.findMany({
      where: { entityType: "Task", entityId: task.id },
      select: { id: true, action: true, userId: true, userName: true, previousValue: true, newValue: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    canEdit ? taskAssigneeOptions(session, schoolId) : Promise.resolve([]),
  ]);

  const isApproval = task.type === "APPROVAL";
  const creatorName = personName(task.createdBy);
  const assigneeName = task.assignedTo ? personName(task.assignedTo) : null;
  const open = isTaskOpen(task.status);
  const daysLeft = task.dueDate ? daysUntil(task.dueDate) : null;
  const overdue = open && daysLeft !== null && daysLeft < 0;
  const needsMe = needsViewer(task.type, task.status, { ...ctx, hasAssignee: !!task.assignedToId });
  const canAct = getAllowedNextStatuses(task.type, task.status, ctx).length > 0;

  // ---- What happens next -------------------------------------------------
  const side = waitingOn(task.type, task.status);
  let headline: string;
  let detail: string;
  if (!open) {
    const verb = task.status === "APPROVED" ? "Approved" : task.status === "REJECTED" ? "Rejected" : "Completed";
    headline = task.resolvedAt ? `${verb} on ${day(task.resolvedAt)}` : verb;
    detail = task.status === "REJECTED" ? "This request was turned down. See the activity below for the reason." : "Nothing left to do here.";
  } else if (needsMe) {
    const copy: Record<string, [string, string]> = {
      APPROVAL: ["Your decision is needed", `${isCreator ? "You" : creatorName} asked for this to be approved.`],
      PENDING: ["Ready for you to start", "Let everyone know you've picked it up."],
      IN_PROGRESS: ["Submit it when it's done", `${isCreator ? "You'll" : `${creatorName} will`} review it next.`],
      SUBMITTED: ["Review the submitted work", "Mark it reviewed, or send it back with what to fix."],
      REVIEWED: ["Ready to close", "Mark it complete, or send it back if something's missing."],
    };
    [headline, detail] = copy[isApproval ? "APPROVAL" : task.status];
  } else if (side === "assignee") {
    const who = isAssignee ? "you" : (assigneeName ?? "a task manager");
    headline = isApproval
      ? `Waiting on ${who} to decide`
      : task.status === "PENDING"
        ? `Waiting on ${who} to start`
        : `${assigneeName ?? "Someone"} is working on it`;
    detail = isApproval ? "You'll see the decision here and in the activity." : "It comes back for review once it's submitted.";
  } else {
    headline = `Waiting on ${isCreator ? "you" : creatorName} to review`;
    detail = "Submitted — the reviewer will mark it reviewed or send it back.";
  }

  // ---- Activity feed -----------------------------------------------------
  const activity: TaskActivityItem[] = [
    ...history.flatMap((row): TaskActivityItem[] => {
      const ev = auditEvent(row, isApproval);
      if (!ev) return [];
      return [
        {
          kind: "event",
          id: row.id,
          at: row.createdAt.getTime(),
          atLabel: stamp(row.createdAt),
          actor: row.userId === session.userId ? "You" : row.userName,
          text: ev.text,
          tone: ev.tone,
        },
      ];
    }),
    ...task.comments.map((c): TaskActivityItem => ({
      kind: "comment",
      id: c.id,
      at: c.createdAt.getTime(),
      atLabel: stamp(c.createdAt),
      author: personName(c.author),
      isMe: c.authorId === session.userId,
      body: c.body,
    })),
  ].sort((a, b) => a.at - b.at || (a.kind === "event" ? -1 : 1)); // a change and its reason share a timestamp; the change reads first
  // Tasks from before the audit log existed have no CREATE row — start the story anyway.
  if (!history.some((h) => h.action === "CREATE")) {
    activity.unshift({
      kind: "event",
      id: "created",
      at: task.createdAt.getTime(),
      atLabel: stamp(task.createdAt),
      actor: isCreator ? "You" : creatorName,
      text: isApproval ? "requested approval" : "created the task",
      tone: "neutral",
    });
  }

  const TypeIcon = isApproval ? ClipboardCheck : ListTodo;
  const steps = taskSteps(task.type, task.status);

  return (
    <div>
      <ProfileBackLink href="/tasks" label="Tasks & Approvals" />
      <PageHeader
        icon={TypeIcon}
        eyebrow={isApproval ? "Approval request" : "Task"}
        title={task.title}
        actions={
          canEdit ? (
            <TaskManageActions
              commentCount={task.comments.length}
              assignees={assignees}
              driversOnly={!canManage}
              task={{
                id: task.id,
                title: task.title,
                description: task.description,
                type: task.type,
                priority: task.priority,
                assignedToId: task.assignedToId,
                dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null,
                typeLocked: task.status !== "PENDING",
              }}
            />
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <StatusBadge status={task.status} label={taskStatusLabel(task.type, task.status)} />
          {task.priority !== "MEDIUM" ? <StatusBadge status={task.priority} label={`${PRIORITY_LABELS[task.priority]} priority`} /> : null}
          {task.dueDate && daysLeft !== null ? (
            <span className="flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-3.5 text-subtle-foreground" />
              <span className="text-foreground">{shortDueDate(task.dueDate)}</span>
              {open ? (
                <span className={cn("text-xs", overdue ? "font-medium text-rose" : daysLeft === 0 ? "text-primary" : "text-muted-foreground")}>
                  · {taskDueLabel(daysLeft)}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
      </PageHeader>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
        {/* Phones: one column — next step, details, people & files, then activity. lg: a main column beside a sticky side column. */}
        <div className="contents lg:col-start-1 lg:row-start-1 lg:block lg:min-w-0 lg:space-y-4">
          <section aria-label="Next step" className={cn("surface overflow-hidden", needsMe && "border-primary/40 tone-primary")}>
            <div className={cn("space-y-4 p-4 sm:p-5", needsMe && "bg-tone/5")}>
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
                    task.status === "REJECTED"
                      ? "tone-rose bg-tone/15 text-tone"
                      : !open
                        ? "tone-emerald bg-tone/15 text-tone"
                        : needsMe
                          ? "bg-tone/15 text-tone"
                          : "bg-muted text-muted-foreground"
                  )}
                >
                  {task.status === "REJECTED" ? (
                    <X className="size-4" />
                  ) : !open ? (
                    <Check className="size-4" />
                  ) : (
                    <TypeIcon className="size-4" strokeWidth={1.75} />
                  )}
                </span>
                <div className="min-w-0">
                  <h2 className="text-heading">{headline}</h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>
                </div>
              </div>

              <Stepper steps={steps} />

              {canAct ? (
                <div className="space-y-2 border-t pt-4">
                  {!needsMe ? <p className="text-xs text-subtle-foreground">You can also act on this as a task manager.</p> : null}
                  <TaskStatusActions taskId={task.id} type={task.type} status={task.status} context={ctx} />
                </div>
              ) : null}
            </div>
          </section>

          <Panel icon={FileText} title="Details">
            {task.description ? (
              <p className="max-w-[72ch] text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-pretty md:text-sm">{task.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No details were added{canEdit ? " — use Edit to add some." : "."}</p>
            )}
          </Panel>

          <Panel
            icon={History}
            title="Activity"
            description={`${task.comments.length} comment${task.comments.length === 1 ? "" : "s"}`}
            className="max-lg:order-last"
          >
            <TaskActivity taskId={task.id} items={activity} canComment={isOwner || canManage} canManage={canManage} />
          </Panel>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
          <section aria-label="People and dates" className="surface space-y-4 p-4 sm:p-5">
            <Person label={isApproval ? "Approver" : "Assigned to"} name={assigneeName} you={isAssignee} />
            <Person label={isApproval ? "Requested by" : "Created by"} name={creatorName} you={isCreator} />
            <DetailList
              className="border-t pt-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
              items={[
                { label: "Created", value: day(task.createdAt) },
                { label: "Due", value: task.dueDate ? shortDueDate(task.dueDate) : "No due date" },
                { label: "Priority", value: PRIORITY_LABELS[task.priority] },
                ...(task.resolvedAt && !open ? [{ label: task.status === "DONE" ? "Completed" : "Decided", value: day(task.resolvedAt) }] : []),
              ]}
            />
          </section>

          <Panel icon={Paperclip} title="Files" description={task.attachments.length ? `${task.attachments.length} attached` : undefined}>
            <AttachmentUploader
              ownerType="task"
              ownerId={task.id}
              canManage={isOwner || canManage}
              attachments={task.attachments.map((a) => ({ id: a.id, fileName: a.fileName, fileUrl: a.fileUrl, fileSize: a.fileSize }))}
            />
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function Person({ label, name, you }: { label: string; name: string | null; you: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {name ? <PersonAvatar name={name} /> : <span aria-hidden className="size-8 shrink-0 rounded-full border border-dashed border-border-strong" />}
      <div className="min-w-0">
        <p className="text-xs text-subtle-foreground">{label}</p>
        <p className="truncate text-sm font-medium">
          {name ?? <span className="font-normal text-muted-foreground">Unassigned — any task manager</span>}
          {you ? <span className="font-normal text-subtle-foreground"> (you)</span> : null}
        </p>
      </div>
    </div>
  );
}

/** The workflow as a row of labelled steps; wraps rather than scrolling on narrow phones. */
function Stepper({ steps }: { steps: TaskStep[] }) {
  return (
    <ol className="grid gap-1 max-[359px]:[grid-template-columns:repeat(3,minmax(0,1fr))]! max-[359px]:gap-y-2.5 sm:gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => (
        <li key={i} className="min-w-0 space-y-1.5" aria-current={s.state === "current" ? "step" : undefined}>
          <span
            aria-hidden
            className={cn(
              "block h-1 rounded-full",
              s.state === "done" && "bg-emerald",
              s.state === "current" && "bg-primary",
              s.state === "rejected" && "bg-rose",
              s.state === "upcoming" && "bg-border-strong"
            )}
          />
          <span
            className={cn(
              "block text-[0.625rem] leading-tight min-[400px]:text-[0.6875rem] sm:text-xs",
              s.state === "current" ? "font-medium text-foreground" : s.state === "rejected" ? "font-medium text-rose" : "text-muted-foreground"
            )}
          >
            {s.label}
            <span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (current)" : ""}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
