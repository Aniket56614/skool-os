"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { BellRing, Check, Mail, Pencil, Phone, Pin, PinOff, Plus, RotateCcw, Star, Trash2, X } from "lucide-react";
import {
  addSchoolNote,
  deleteSchoolContact,
  deleteSchoolNote,
  saveSchoolContact,
  setNoteFollowUp,
  setSchoolTags,
  updateSchoolNote,
  type SchoolContactInput,
} from "@/actions/platform-schools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PhoneInput } from "@/components/ui/phone-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Result = { error?: string; success?: string };

function useRun() {
  const [isPending, startTransition] = useTransition();
  const run = (action: () => Promise<Result>, after?: () => void) =>
    startTransition(async () => {
      const result = await action();
      if (result.error) return void toast.error(result.error);
      if (result.success) toast.success(result.success);
      after?.();
    });
  return { isPending, run };
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

/** The school's platform tags, editable in place. `suggestions` are tags other schools already use. */
export function SchoolTagsEditor({ schoolId, tags, suggestions }: { schoolId: string; tags: string[]; suggestions: string[] }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const { isPending, run } = useRun();
  const save = (next: string[]) => run(() => setSchoolTags(schoolId, next), () => setDraft(""));
  const listId = `tag-suggestions-${schoolId}`;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-1 pl-2 text-xs font-medium">
          {t}
          <button
            type="button"
            disabled={isPending}
            onClick={() => save(tags.filter((x) => x !== t))}
            aria-label={`Remove tag ${t}`}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      {adding ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const tag = draft.trim().toLowerCase();
            if (!tag) return setAdding(false);
            save([...tags, tag]);
          }}
        >
          <Input
            autoFocus
            list={listId}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
            placeholder="Tag"
            aria-label="New tag"
            className="h-7 w-32 text-xs"
          />
          <datalist id={listId}>
            {suggestions.filter((s) => !tags.includes(s)).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <Button type="submit" size="sm" variant="ghost" className="h-7 px-2" loading={isPending}>
            Add
          </Button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-border-strong hover:text-foreground"
        >
          <Plus className="size-3" /> Tag
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export type NoteItem = {
  id: string;
  body: string;
  pinned: boolean;
  authorName: string;
  when: string;
  edited: boolean;
  /** Follow-up date as yyyy-mm-dd, and how it reads ("Today", "20 Oct"). */
  remindOn: string | null;
  remindLabel: string | null;
  /** The follow-up date has come (today or earlier) and it isn't done. */
  due: boolean;
  done: boolean;
};

export function SchoolNotes({ schoolId, notes, today }: { schoolId: string; notes: NoteItem[]; today: string }) {
  const [body, setBody] = useState("");
  const [remindOn, setRemindOn] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const { isPending, run } = useRun();

  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addSchoolNote(schoolId, body, remindOn || null),
            () => {
              setBody("");
              setRemindOn("");
            }
          );
        }}
      >
        <Label htmlFor="school-note" className="sr-only">
          New note
        </Label>
        <Textarea
          id="school-note"
          rows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Calls, agreements, follow-ups… Only Super Admins see these."
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" loading={isPending} disabled={body.trim().length < 2}>
            Add note
          </Button>
          <label className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
            <BellRing className="size-3.5" aria-hidden /> Remind me on
            <Input type="date" min={today} value={remindOn} onChange={(e) => setRemindOn(e.target.value)} className="h-8 w-40" aria-label="Remind me on" />
          </label>
        </div>
      </form>
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className={cn("rounded-lg border p-3 text-sm", n.pinned && "border-primary/40 bg-primary/5")}>
              {editing?.id === n.id ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => updateSchoolNote(n.id, { body: editing.body }), () => setEditing(null));
                  }}
                >
                  <Textarea rows={3} value={editing.body} onChange={(e) => setEditing({ id: n.id, body: e.target.value })} aria-label="Edit note" />
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" loading={isPending}>
                      Save
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="whitespace-pre-line wrap-anywhere">{n.body}</p>
                  <FollowUp note={n} today={today} />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {n.pinned ? <span className="font-medium text-primary">Pinned · </span> : null}
                      {n.authorName} · {n.when}
                      {n.edited ? " · edited" : ""}
                    </p>
                    <div className="flex gap-0.5">
                      <IconButton label={n.pinned ? "Unpin" : "Pin"} disabled={isPending} onClick={() => run(() => updateSchoolNote(n.id, { pinned: !n.pinned }))}>
                        {n.pinned ? <PinOff /> : <Pin />}
                      </IconButton>
                      <IconButton label="Edit" onClick={() => setEditing({ id: n.id, body: n.body })}>
                        <Pencil />
                      </IconButton>
                      <IconButton label="Delete" disabled={isPending} onClick={() => run(() => deleteSchoolNote(n.id))}>
                        <Trash2 />
                      </IconButton>
                    </div>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A note's follow-up: due / upcoming / done, with Done, Move and Clear; or "Remind me" when it has none. */
function FollowUp({ note, today }: { note: NoteItem; today: string }) {
  const [picking, setPicking] = useState(false);
  const [date, setDate] = useState(note.remindOn ?? "");
  const { isPending, run } = useRun();
  if (picking) {
    return (
      <form
        className="mt-2 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setNoteFollowUp(note.id, { remindOn: date || null }), () => setPicking(false));
        }}
      >
        <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="h-8 w-40" aria-label="Follow up on" autoFocus />
        <Button type="submit" size="sm" loading={isPending} disabled={!date}>
          Set
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setPicking(false)}>
          Cancel
        </Button>
      </form>
    );
  }
  if (!note.remindOn) {
    return (
      <button type="button" onClick={() => setPicking(true)} className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <BellRing className="size-3.5" aria-hidden /> Remind me
      </button>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
          note.done ? "text-muted-foreground line-through" : note.due ? "tone-rose border-tone/30 bg-tone/10 text-tone" : "bg-muted/40"
        )}
      >
        <BellRing className="size-3" aria-hidden />
        {note.done ? "Followed up" : note.due ? `Follow up ${note.remindLabel === "Today" ? "today" : `since ${note.remindLabel}`}` : `Follow up ${note.remindLabel}`}
      </span>
      {note.done ? (
        <IconButton label="Reopen" disabled={isPending} onClick={() => run(() => setNoteFollowUp(note.id, { done: false }))}>
          <RotateCcw />
        </IconButton>
      ) : (
        <>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={isPending} onClick={() => run(() => setNoteFollowUp(note.id, { done: true }))}>
            <Check /> Done
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPicking(true)}>
            Move
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={isPending} onClick={() => run(() => setNoteFollowUp(note.id, { remindOn: null }))}>
            Clear
          </Button>
        </>
      )}
    </div>
  );
}

function IconButton({ label, children, ...props }: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50 [&_svg]:size-3.5"
      {...props}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

export type ContactItem = { id: string; name: string; title: string | null; phone: string | null; email: string | null; notes: string | null; isPrimary: boolean };

const EMPTY_CONTACT: SchoolContactInput = { name: "", title: "", phone: "", email: "", notes: "", isPrimary: false };

export function SchoolContacts({ schoolId, contacts }: { schoolId: string; contacts: ContactItem[] }) {
  const [dialog, setDialog] = useState<{ id: string | null; values: SchoolContactInput } | null>(null);
  const { isPending, run } = useRun();
  const set = (key: keyof SchoolContactInput, value: string | boolean) => setDialog((d) => (d ? { ...d, values: { ...d.values, [key]: value } } : d));

  return (
    <div className="space-y-3">
      {contacts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No contacts yet. Add the principal, owner or accounts person you deal with.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {contacts.map((c) => (
            <li key={c.id} className="rounded-lg border p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-medium">
                    {c.name}
                    {c.isPrimary ? <Star className="size-3.5 fill-primary text-primary" aria-label="Primary contact" /> : null}
                  </p>
                  {c.title ? <p className="text-xs text-muted-foreground">{c.title}</p> : null}
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <IconButton
                    label="Edit"
                    onClick={() =>
                      setDialog({
                        id: c.id,
                        values: { name: c.name, title: c.title ?? "", phone: c.phone ?? "", email: c.email ?? "", notes: c.notes ?? "", isPrimary: c.isPrimary },
                      })
                    }
                  >
                    <Pencil />
                  </IconButton>
                  <IconButton label="Remove" disabled={isPending} onClick={() => run(() => deleteSchoolContact(c.id))}>
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
              <div className="mt-2 space-y-1 text-[0.8125rem]">
                {c.phone ? (
                  <a href={`tel:${c.phone}`} className="flex items-center gap-1.5 text-primary hover:underline">
                    <Phone className="size-3.5" aria-hidden /> {c.phone}
                  </a>
                ) : null}
                {c.email ? (
                  <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 text-primary hover:underline wrap-anywhere">
                    <Mail className="size-3.5 shrink-0" aria-hidden /> {c.email}
                  </a>
                ) : null}
                {c.notes ? <p className="text-muted-foreground">{c.notes}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="outline" onClick={() => setDialog({ id: null, values: EMPTY_CONTACT })}>
        <Plus /> Add contact
      </Button>

      <Dialog open={!!dialog} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog?.id ? "Edit contact" : "Add contact"}</DialogTitle>
            <DialogDescription>Someone at the school the platform team deals with. Only Super Admins see this.</DialogDescription>
          </DialogHeader>
          {dialog ? (
            <form
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => saveSchoolContact(schoolId, dialog.id, dialog.values), () => setDialog(null));
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="contact-name">Name</Label>
                <Input id="contact-name" value={dialog.values.name} onChange={(e) => set("name", e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contact-title">Role</Label>
                <Input id="contact-title" value={dialog.values.title ?? ""} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Principal, Trustee" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contact-phone">Phone</Label>
                <PhoneInput id="contact-phone" value={dialog.values.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contact-email">Email</Label>
                <Input id="contact-email" type="email" value={dialog.values.email ?? ""} onChange={(e) => set("email", e.target.value)} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="contact-notes">Notes</Label>
                <Input id="contact-notes" value={dialog.values.notes ?? ""} onChange={(e) => set("notes", e.target.value)} placeholder="e.g. Best reached after 4pm" />
              </div>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="accent-primary" checked={dialog.values.isPrimary} onChange={(e) => set("isPrimary", e.target.checked)} />
                Primary contact
              </label>
              <DialogFooter className="sm:col-span-2">
                <Button type="submit" loading={isPending}>
                  {dialog.id ? "Save contact" : "Add contact"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
