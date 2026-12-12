"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { deleteTask } from "@/actions/tasks";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { TaskFormDialog, type AssigneeOption, type TaskFormValues } from "@/components/tasks/task-form-dialog";

/** Edit / Delete for the task detail header (creator or task managers). */
export function TaskManageActions({
  task,
  assignees,
  commentCount,
  driversOnly,
}: {
  task: TaskFormValues;
  assignees: AssigneeOption[];
  commentCount: number;
  driversOnly?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteTask(task.id);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Task deleted.");
      router.push("/tasks");
      router.refresh();
    });
  }

  return (
    <>
      <TaskFormDialog
        task={task}
        assignees={assignees}
        driversOnly={driversOnly}
        trigger={
          <Button variant="outline" size="sm">
            <Pencil /> Edit
          </Button>
        }
      />
      <AlertDialog>
        <AlertDialogTrigger render={<Button variant="destructive" size="sm" loading={isPending} />}>
          <Trash2 /> Delete
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this task?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{task.title}&quot; will be removed with its files
              {commentCount > 0 ? ` and ${commentCount} comment${commentCount === 1 ? "" : "s"}` : ""}. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDelete}>
              Delete task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
