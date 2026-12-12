"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { deleteHomework } from "@/actions/homework";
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

/** Edit / Delete for the homework detail header. */
export function HomeworkActions({ homeworkId, title, submittedCount }: { homeworkId: string; title: string; submittedCount: number }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteHomework(homeworkId);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Homework deleted.");
      router.push("/homework");
      router.refresh();
    });
  }

  return (
    <>
      <Button asChild variant="outline" size="sm">
        <Link href={`/homework/${homeworkId}/edit`}>
          <Pencil /> Edit
        </Link>
      </Button>
      <AlertDialog>
        <AlertDialogTrigger render={<Button variant="destructive" size="sm" loading={isPending} />}>
          <Trash2 /> Delete
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this homework?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{title}&quot; will be removed with its attachments
              {submittedCount > 0 ? ` and ${submittedCount} submission${submittedCount === 1 ? "" : "s"}, including any feedback` : ""}. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
