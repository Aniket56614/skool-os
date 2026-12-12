"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Pencil, Send, Trash2 } from "lucide-react";
import { addTaskComment, deleteTaskComment, updateTaskComment } from "@/actions/tasks";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

export type TaskActivityItem =
  | { kind: "comment"; id: string; at: number; atLabel: string; author: string; isMe: boolean; body: string }
  | { kind: "event"; id: string; at: number; atLabel: string; actor: string; text: string; tone: Tone };

/**
 * One feed for everything that happened to a task: status changes and edits
 * (from the change audit) interleaved with the conversation, oldest first,
 * with the composer at the bottom where the conversation continues.
 */
export function TaskActivity({
  taskId,
  items,
  canComment,
  canManage = false,
}: {
  taskId: string;
  items: TaskActivityItem[];
  canComment: boolean;
  /** Task managers may remove anyone's comment; everyone else only their own. */
  canManage?: boolean;
}) {
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function saveEdit() {
    if (!editing || !editing.body.trim()) return;
    startTransition(async () => {
      const result = await updateTaskComment(editing.id, editing.body);
      if (result.error) toast.error(result.error);
      else setEditing(null);
    });
  }

  function remove(id: string) {
    if (!window.confirm("Delete this comment?")) return;
    startTransition(async () => {
      const result = await deleteTaskComment(id);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  function post() {
    if (!body.trim() || isPending) return;
    startTransition(async () => {
      const result = await addTaskComment({ taskId, body });
      if (result.error) toast.error(result.error);
      else setBody("");
    });
  }

  return (
    <div className="space-y-4">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[0.9375rem] before:w-px before:bg-border">
          {items.map((item) =>
            item.kind === "event" ? (
              <li key={item.id} className="relative flex items-center gap-3 pl-0.5">
                <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center", toneClass(item.tone))}>
                  <span className="size-2.5 rounded-full bg-tone ring-4 ring-card" />
                </span>
                <p className="min-w-0 text-[0.8125rem] text-muted-foreground">
                  <span className="font-medium text-foreground">{item.actor}</span> {item.text}
                  <span className="text-subtle-foreground"> · {item.atLabel}</span>
                </p>
              </li>
            ) : (
              <li key={item.id} className="relative flex gap-3">
                <PersonAvatar name={item.author} className="relative ring-4 ring-card" />
                <div className={cn("min-w-0 flex-1 rounded-lg border px-3 py-2.5", item.isMe ? "bg-primary/5" : "bg-muted/30")}>
                  <p className="mb-0.5 flex flex-wrap items-baseline gap-x-2 text-xs">
                    <span className="font-medium text-foreground">{item.isMe ? "You" : item.author}</span>
                    <span className="text-subtle-foreground">{item.atLabel}</span>
                    {editing?.id !== item.id && (item.isMe || canManage) ? (
                      <span className="ml-auto flex items-center gap-0.5">
                        {item.isMe ? (
                          <button
                            type="button"
                            aria-label="Edit comment"
                            title="Edit"
                            disabled={isPending}
                            onClick={() => setEditing({ id: item.id, body: item.body })}
                            className="rounded p-1 text-subtle-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                          >
                            <Pencil className="size-3" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label="Delete comment"
                          title="Delete"
                          disabled={isPending}
                          onClick={() => remove(item.id)}
                          className="rounded p-1 text-subtle-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </span>
                    ) : null}
                  </p>
                  {editing?.id === item.id ? (
                    <div className="space-y-2">
                      <Textarea
                        rows={2}
                        maxLength={1000}
                        aria-label="Edit comment"
                        value={editing.body}
                        onChange={(e) => setEditing({ id: item.id, body: e.target.value })}
                      />
                      <div className="flex gap-2">
                        <Button type="button" size="sm" loading={isPending} disabled={!editing.body.trim()} onClick={saveEdit}>
                          Save
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm whitespace-pre-wrap text-pretty break-words">{item.body}</p>
                  )}
                </div>
              </li>
            )
          )}
        </ol>
      )}

      {canComment ? (
        <form
          className="space-y-2 border-t pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            post();
          }}
        >
          <Textarea
            rows={2}
            maxLength={1000}
            placeholder="Write a comment…"
            aria-label="Comment"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                post();
              }
            }}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="hidden text-xs text-subtle-foreground sm:inline">Ctrl + Enter to send</span>
            <Button type="submit" size="sm" loading={isPending} disabled={!body.trim()} className="ml-auto">
              <Send /> Comment
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
