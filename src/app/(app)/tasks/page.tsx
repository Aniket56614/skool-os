import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { canCreateTasks, taskAssigneeOptions } from "@/lib/task-assignees";
import { personName, withProfileNames } from "@/lib/user-display";
import { daysUntil, schoolTodayKey, shortDueDate } from "@/lib/homework";
import { isTaskOpen, needsViewer, taskStatusLabel } from "@/lib/tasks";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { TaskBoard, type TaskListItem, type TaskScope } from "@/components/tasks/task-board";
import { TaskFormDialog } from "@/components/tasks/task-form-dialog";
import { Button } from "@/components/ui/button";
import { ClipboardList, Plus } from "lucide-react";

const SCOPES: TaskScope[] = ["needs", "mine", "created", "all"];

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const session = await requirePermission("tasks.viewOwn");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "tasks.manage");
  // The transport desk can create tasks too, but only for drivers.
  const canCreate = canCreateTasks(session);
  const todayKey = schoolTodayKey();

  const [tasks, assignees] = await Promise.all([
    prisma.task.findMany({
      where: canManage ? { schoolId } : { schoolId, OR: [{ assignedToId: session.userId }, { createdById: session.userId }] },
      include: { createdBy: withProfileNames, assignedTo: withProfileNames, _count: { select: { comments: true, attachments: true } } },
      orderBy: { createdAt: "desc" },
    }),
    canCreate ? taskAssigneeOptions(session, schoolId) : Promise.resolve([]),
  ]);

  const items: TaskListItem[] = tasks.map((t) => {
    const ctx = { isAssignee: t.assignedToId === session.userId, isCreator: t.createdById === session.userId, canManage };
    const open = isTaskOpen(t.status);
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      type: t.type,
      status: t.status,
      statusLabel: taskStatusLabel(t.type, t.status),
      priority: t.priority,
      open,
      daysLeft: t.dueDate ? daysUntil(t.dueDate, todayKey) : null,
      dueDateLabel: t.dueDate ? shortDueDate(t.dueDate) : null,
      createdAt: t.createdAt.getTime(),
      resolvedAt: t.resolvedAt?.getTime() ?? null,
      resolvedDaysAgo: !open && t.resolvedAt ? -daysUntil(t.resolvedAt, todayKey) : null,
      creatorName: personName(t.createdBy),
      assigneeId: t.assignedToId,
      assigneeName: t.assignedTo ? personName(t.assignedTo) : null,
      commentCount: t._count.comments,
      attachmentCount: t._count.attachments,
      ...ctx,
      needsMe: needsViewer(t.type, t.status, { ...ctx, hasAssignee: !!t.assignedToId }),
    };
  });

  // Land on what's waiting on the viewer; if nothing is, show the whole list.
  const requested = (await searchParams).view;
  const initialScope: TaskScope = SCOPES.includes(requested as TaskScope)
    ? (requested as TaskScope)
    : items.some((i) => i.needsMe)
      ? "needs"
      : canManage
        ? "all"
        : "mine";

  const newTask = canCreate ? (
    <TaskFormDialog
      assignees={assignees}
      driversOnly={!canManage}
      trigger={
        <Button size="sm">
          <Plus className="h-4 w-4" /> New task
        </Button>
      }
    />
  ) : undefined;

  return (
    <div>
      <PageHeader
        icon={ClipboardList}
        title="Tasks & Approvals"
        description={
          canManage
            ? "Work and requests across the school — what's waiting on you comes first."
            : canCreate
              ? "Tasks you've given drivers, and work assigned to you."
              : "Work and requests assigned to you."
        }
        actions={newTask}
      />

      {items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No tasks yet"
          description={
            canManage
              ? "Assign a piece of work, or send a request for someone to approve."
              : canCreate
                ? "Give a driver a task — a vehicle wash, a document to renew, a route change to note."
              : "When someone assigns you a task or an approval, it will show up here."
          }
          action={newTask}
        />
      ) : (
        <TaskBoard items={items} canManage={canManage} initialScope={initialScope} />
      )}
    </div>
  );
}
