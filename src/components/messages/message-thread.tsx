"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteMessage, sendMessage } from "@/actions/messages";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { Trash2 } from "lucide-react";

export type MessageItem = {
  id: string;
  senderName: string;
  body: string;
  createdAt: string;
  isMine: boolean;
};

export function MessageThread({
  studentId,
  recipientId,
  recipientName,
  messages,
}: {
  studentId: string;
  recipientId: string | null;
  recipientName: string;
  messages: MessageItem[];
}) {
  const [body, setBody] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleDelete(id: string) {
    if (!window.confirm("Delete this message? It's removed for both of you.")) return;
    startTransition(async () => {
      const result = await deleteMessage(id);
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Message deleted.");
    });
  }

  function handleSend() {
    if (!body.trim() || !recipientId) return;
    startTransition(async () => {
      const result = await sendMessage({ studentId, recipientId, body });
      if (result.error) toast.error(result.error);
      else {
        toast.success("Message sent.");
        setBody("");
      }
    });
  }

  return (
    <div className="space-y-4">
      {messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">No messages yet. Say hello to {recipientName}.</p>
      ) : (
        <div className="space-y-3">
          {messages.map((m) => (
            <div key={m.id} className={cn("flex gap-3", m.isMine && "flex-row-reverse")}>
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback className="text-xs">{m.senderName[0]?.toUpperCase()}</AvatarFallback>
              </Avatar>
              <div
                className={cn(
                  "min-w-0 max-w-[80%] rounded-lg border p-3 text-sm",
                  m.isMine ? "bg-primary/10 border-primary/20" : "bg-card"
                )}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-medium">{m.senderName}</span>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    {m.createdAt}
                    {m.isMine ? (
                      <button
                        type="button"
                        aria-label="Delete message"
                        title="Delete"
                        disabled={isPending}
                        onClick={() => handleDelete(m.id)}
                        className="rounded p-1 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ) : null}
                  </span>
                </div>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {recipientId ? (
        <div className="space-y-2">
          <Textarea
            rows={2}
            placeholder={`Message ${recipientName}…`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <Button size="sm" disabled={isPending || !body.trim()} onClick={handleSend}>
            {isPending ? "Sending…" : "Send"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No teacher is assigned to this class yet.</p>
      )}
    </div>
  );
}
