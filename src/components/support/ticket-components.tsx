"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { SupportAccessPolicy, TicketStatus } from "@prisma/client";
import {
  addInternalNote,
  assignTicket,
  closeOwnTicket,
  createTicket,
  decideSupportRequest,
  deleteSavedReply,
  platformReplyToTicket,
  replyToTicket,
  saveSavedReply,
  setSupportAccessPolicy,
  setTicketSlaHours,
  setTicketStatus,
} from "@/actions/support";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PendingAttachmentsField } from "@/components/leave/pending-attachments-field";
import type { PendingAttachment } from "@/lib/validations/attachment";
import { cn } from "@/lib/utils";
import { TICKET_STATUS_LABELS } from "./ticket-thread";

const SELECT_CLASS =
  "h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";


export function NewTicketForm() {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await createTicket({ subject, body, attachments: files });
          if (result.error) return void toast.error(result.error);
          toast.success(result.success);
          router.push(`/help/${result.ticketId}`);
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="ticket-subject">Subject</Label>
        <Input id="ticket-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Can't publish report cards for Class 8" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ticket-body">What&apos;s happening?</Label>
        <Textarea id="ticket-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <PendingAttachmentsField files={files} onChange={setFiles} endpoint="ticketAttachmentUploader" />
      <Button type="submit" size="sm" loading={isPending}>
        Send to support
      </Button>
    </form>
  );
}

export type SavedReplyOption = { id: string; title: string; body: string };

/**
 * Reply box for a ticket thread, from either side. The platform side can also
 * write an internal note (never shown to the school) and drop in a saved reply.
 */
export function TicketReplyForm({
  ticketId,
  side,
  savedReplies = [],
}: {
  ticketId: string;
  side: "school" | "platform";
  savedReplies?: SavedReplyOption[];
}) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [resolve, setResolve] = useState(false);
  const [internal, setInternal] = useState(false);
  const [isPending, startTransition] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result =
            side === "school"
              ? await replyToTicket(ticketId, body, files)
              : internal
                ? await addInternalNote(ticketId, body, files)
                : await platformReplyToTicket(ticketId, body, resolve ? "RESOLVED" : "WAITING_ON_SCHOOL", files);
          if (result.error) return void toast.error(result.error);
          setBody("");
          setFiles([]);
          toast.success(result.success);
        });
      }}
    >
      {side === "platform" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="radiogroup" aria-label="Message type" className="inline-flex rounded-lg border p-0.5 text-sm">
            {[
              { value: false, label: "Reply to school" },
              { value: true, label: "Internal note" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={internal === o.value}
                onClick={() => setInternal(o.value)}
                className={cn(
                  "rounded-md px-3 py-1 font-medium transition-colors",
                  internal === o.value ? "bg-primary/12 text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
          {savedReplies.length > 0 && !internal ? (
            <select
              aria-label="Insert a saved reply"
              className={SELECT_CLASS}
              value=""
              onChange={(e) => {
                const reply = savedReplies.find((r) => r.id === e.target.value);
                if (reply) setBody((b) => (b.trim() ? `${b.trimEnd()}\n\n${reply.body}` : reply.body));
              }}
            >
              <option value="">Insert saved reply…</option>
              {savedReplies.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}
      <Label htmlFor="ticket-reply" className="sr-only">
        {internal ? "Internal note" : "Reply"}
      </Label>
      <Textarea
        id="ticket-reply"
        rows={4}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={internal ? "Only Super Admins see this note…" : "Write a reply…"}
        className={cn(internal && "border-dashed")}
      />
      <PendingAttachmentsField files={files} onChange={setFiles} endpoint="ticketAttachmentUploader" />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={isPending} disabled={body.trim().length < 2}>
          {internal ? "Add note" : "Send reply"}
        </Button>
        {side === "platform" && !internal ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={resolve} onChange={(e) => setResolve(e.target.checked)} className="accent-primary" />
            Mark resolved
          </label>
        ) : null}
      </div>
    </form>
  );
}

export function CloseTicketButton({ ticketId }: { ticketId: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      loading={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await closeOwnTicket(ticketId);
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        })
      }
    >
      Close ticket
    </Button>
  );
}

export function TicketStatusSelect({ ticketId, status }: { ticketId: string; status: TicketStatus }) {
  const [isPending, startTransition] = useTransition();
  return (
    <select
      aria-label="Ticket status"
      className={SELECT_CLASS}
      value={status}
      disabled={isPending}
      onChange={(e) =>
        startTransition(async () => {
          const result = await setTicketStatus(ticketId, e.target.value as TicketStatus);
          if (result.error) toast.error(result.error);
        })
      }
    >
      {(Object.keys(TICKET_STATUS_LABELS) as TicketStatus[]).map((s) => (
        <option key={s} value={s}>
          {TICKET_STATUS_LABELS[s]}
        </option>
      ))}
    </select>
  );
}

const POLICY_OPTIONS: { value: SupportAccessPolicy; label: string; hint: string }[] = [
  { value: "ALLOWED", label: "Allowed", hint: "Platform support can sign in to help, and every session is listed below." },
  { value: "APPROVAL_REQUIRED", label: "Ask us first", hint: "Support must request access and an admin here approves it each time." },
  { value: "DISABLED", label: "Off", hint: "Platform support can never sign in to this school." },
];

export function SupportAccessPolicyForm({ policy }: { policy: SupportAccessPolicy }) {
  const [value, setValue] = useState(policy);
  const [isPending, startTransition] = useTransition();
  return (
    <div className="space-y-2">
      {POLICY_OPTIONS.map((o) => (
        <label key={o.value} className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm has-checked:border-primary">
          <input
            type="radio"
            name="support-policy"
            className="mt-0.5 accent-primary"
            checked={value === o.value}
            disabled={isPending}
            onChange={() => {
              setValue(o.value);
              startTransition(async () => {
                const result = await setSupportAccessPolicy(o.value);
                if (result.error) {
                  toast.error(result.error);
                  setValue(policy);
                } else toast.success(result.success);
              });
            }}
          />
          <span>
            <span className="font-medium">{o.label}</span>
            <span className="block text-xs text-muted-foreground">{o.hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

export function SupportRequestActions({ requestId }: { requestId: string }) {
  const [isPending, startTransition] = useTransition();
  const decide = (approve: boolean) =>
    startTransition(async () => {
      const result = await decideSupportRequest(requestId, approve);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  return (
    <div className="flex gap-2">
      <Button size="sm" disabled={isPending} onClick={() => decide(true)}>
        Approve
      </Button>
      <Button size="sm" variant="outline" disabled={isPending} onClick={() => decide(false)}>
        Deny
      </Button>
    </div>
  );
}

/** Who's looking after a ticket (platform side). */
export function TicketAssignSelect({
  ticketId,
  assigneeId,
  people,
}: {
  ticketId: string;
  assigneeId: string | null;
  people: { id: string; name: string }[];
}) {
  const [isPending, startTransition] = useTransition();
  return (
    <select
      aria-label="Assigned to"
      className={SELECT_CLASS}
      value={assigneeId ?? ""}
      disabled={isPending}
      onChange={(e) =>
        startTransition(async () => {
          const result = await assignTicket(ticketId, e.target.value || null);
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        })
      }
    >
      <option value="">Unassigned</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/** Add, edit and remove the saved replies support can insert into a ticket. */
export function SavedRepliesManager({ replies }: { replies: SavedReplyOption[] }) {
  const [editing, setEditing] = useState<SavedReplyOption | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [isPending, startTransition] = useTransition();

  function edit(reply: SavedReplyOption | null) {
    setEditing(reply);
    setTitle(reply?.title ?? "");
    setBody(reply?.body ?? "");
  }

  return (
    <div className="space-y-4">
      {replies.length > 0 ? (
        <ul className="divide-y rounded-lg border text-sm">
          {replies.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className="font-medium">{r.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{r.body}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="ghost" onClick={() => edit(r)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isPending}
                  onClick={() =>
                    startTransition(async () => {
                      const result = await deleteSavedReply(r.id);
                      if (result.error) toast.error(result.error);
                      else {
                        toast.success(result.success);
                        if (editing?.id === r.id) edit(null);
                      }
                    })
                  }
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No saved replies yet. Add answers you give often.</p>
      )}
      <form
        className="space-y-3 border-t pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            const result = await saveSavedReply(editing?.id ?? null, { title, body });
            if (result.error) return void toast.error(result.error);
            toast.success(result.success);
            edit(null);
          });
        }}
      >
        <p className="text-label">{editing ? `Editing "${editing.title}"` : "New saved reply"}</p>
        <div className="space-y-2">
          <Label htmlFor="saved-reply-title">Name</Label>
          <Input id="saved-reply-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. How to reset a teacher's password" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="saved-reply-body">Reply</Label>
          <Textarea id="saved-reply-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm" loading={isPending}>
            {editing ? "Save changes" : "Add reply"}
          </Button>
          {editing ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => edit(null)}>
              Cancel
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

/** The response-time target: tickets waiting on support longer than this are flagged. */
export function SlaHoursForm({ hours }: { hours: number }) {
  const [value, setValue] = useState(String(hours));
  const [isPending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await setTicketSlaHours(Number(value));
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="sla-hours">Reply within (hours)</Label>
        <Input id="sla-hours" type="number" min={1} max={336} className="w-28" value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      <Button type="submit" size="sm" variant="outline" loading={isPending} disabled={Number(value) === hours}>
        Save
      </Button>
    </form>
  );
}
