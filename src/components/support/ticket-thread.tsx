import { format } from "date-fns";
import { Lock, Paperclip } from "lucide-react";
import type { TicketStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/tones";

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Waiting on support",
  WAITING_ON_SCHOOL: "Waiting on school",
  RESOLVED: "Resolved",
};

export const TICKET_TONES: Record<TicketStatus, Tone> = { OPEN: "blue", WAITING_ON_SCHOOL: "violet", RESOLVED: "neutral" };

type ThreadMessage = {
  id: string;
  authorName: string;
  fromPlatform: boolean;
  /** Only ever loaded for the platform side. */
  isInternal?: boolean;
  body: string;
  createdAt: Date;
  attachments?: { id: string; fileName: string; fileUrl: string }[];
};

/**
 * A ticket's messages, oldest first. Platform replies are highlighted for
 * whichever side is reading; internal notes (platform side only) are marked.
 */
export function TicketThread({ messages, viewer }: { messages: ThreadMessage[]; viewer: "school" | "platform" }) {
  return (
    <ol className="space-y-3">
      {messages.map((m) => {
        const mine = viewer === "platform" ? m.fromPlatform : !m.fromPlatform;
        return (
          <li
            key={m.id}
            className={cn(
              "rounded-lg border p-3 text-sm",
              m.isInternal ? "tone-violet border-dashed border-tone/40 bg-tone/5" : mine ? "bg-muted/40" : "tone-blue bg-tone/5"
            )}
          >
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {m.fromPlatform && viewer === "school" ? "Platform support" : m.authorName}
                {m.fromPlatform && viewer === "platform" && !m.isInternal ? " (support)" : ""}
                {m.isInternal ? (
                  <span className="ml-2 inline-flex items-center gap-1 font-medium text-tone">
                    <Lock className="size-3" aria-hidden /> Internal note
                  </span>
                ) : null}
              </span>
              <span>{format(m.createdAt, "d MMM yyyy, h:mm a")}</span>
            </p>
            <p className="mt-1.5 whitespace-pre-line wrap-anywhere">{m.body}</p>
            {m.attachments?.length ? (
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {m.attachments.map((a) => (
                  <li key={a.id}>
                    <a
                      href={a.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-xs text-primary hover:underline"
                    >
                      <Paperclip className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{a.fileName}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
