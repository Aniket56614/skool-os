"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Pencil, Sparkles, Trash2 } from "lucide-react";
import { deleteReleaseNote, publishReleaseNote, updateReleaseNote, type ReleaseNoteInput } from "@/actions/release-notes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceGroup } from "@/components/shared/choice-group";
import { MetaPill, ROW_FX } from "@/components/platform/platform-ui";
import { cn } from "@/lib/utils";

type Audience = ReleaseNoteInput["audience"];

const AUDIENCES: { value: Audience; label: string; hint: string }[] = [
  { value: "EVERYONE", label: "Everyone", hint: "Staff, parents and students in every school." },
  { value: "STAFF", label: "All staff", hint: "Every staff login, in every school. Not parents or students." },
  { value: "ADMINS", label: "School leaders", hint: "School Admins, Principals and Vice Principals." },
];

const TITLE_MAX = 100;

export type ReleaseNoteRow = { id: string; title: string; body: string; audience: string; meta: string };

/** Write a "What's new" note (shown once to school users), and see or remove recent ones. */
export function ReleaseNotesManager({ notes }: { notes: ReleaseNoteRow[] }) {
  const [values, setValues] = useState<ReleaseNoteInput>({ title: "", body: "", audience: "EVERYONE" });
  /** The published note being corrected in the form, or null when writing a new one. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function resetForm() {
    setEditingId(null);
    setValues({ title: "", body: "", audience: "EVERYONE" });
  }
  const audience = AUDIENCES.find((a) => a.value === values.audience)!;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:divide-x lg:divide-border">
      <form
        className="space-y-4 p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            const r = editingId ? await updateReleaseNote(editingId, values) : await publishReleaseNote(values);
            if (r.error) return void toast.error(r.error);
            toast.success(r.success);
            resetForm();
          });
        }}
      >
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="rn-title">Title</Label>
            <span className={cn("text-xs tabular-nums", values.title.length > TITLE_MAX ? "text-destructive" : "text-subtle-foreground")}>
              {values.title.length}/{TITLE_MAX}
            </span>
          </div>
          <Input
            id="rn-title"
            value={values.title}
            onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))}
            placeholder="e.g. Report cards now print two per page"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="rn-body">What changed</Label>
          <Textarea
            id="rn-body"
            rows={4}
            value={values.body}
            onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))}
            placeholder="One or two short sentences about what's new and where to find it."
          />
        </div>
        <div className="space-y-2">
          <Label id="rn-audience">Who sees it</Label>
          <ChoiceGroup
            label="Who sees it"
            value={values.audience}
            onChange={(audience) => setValues((v) => ({ ...v, audience }))}
            choices={AUDIENCES.map(({ value, label }) => ({ value, label }))}
          />
          <p className="text-xs text-pretty text-muted-foreground">
            {audience.hint} Shown once, the next time each person opens the app. Notes older than 60 days are never shown.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" loading={isPending}>
            {!isPending ? <Sparkles /> : null}
            {editingId ? "Save changes" : "Publish"}
          </Button>
          {editingId ? (
            <Button type="button" size="sm" variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
          ) : null}
        </div>
        {editingId ? <p className="text-xs text-muted-foreground">People who already dismissed this note won&apos;t see it again.</p> : null}
      </form>

      <div className="min-w-0 border-t lg:border-t-0">
        <h3 className="flex items-baseline gap-2 px-4 pt-4 pb-2 text-sm font-medium sm:px-5">
          Published
          {notes.length ? <span className="text-[0.8125rem] font-medium text-subtle-foreground tabular-nums">{notes.length}</span> : null}
        </h3>
        {notes.length === 0 ? (
          <p className="px-4 pb-5 text-sm text-muted-foreground sm:px-5">Nothing published yet. Notes you publish are listed here, newest first.</p>
        ) : (
          <ul className="divide-y divide-border border-t text-sm">
            {notes.map((n) => (
              <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3 sm:px-5", ROW_FX)}>
                <div className="min-w-0 flex-1">
                  <p className="font-medium wrap-anywhere">{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-[0.8125rem] text-pretty text-muted-foreground">{n.body}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle-foreground">
                    <MetaPill>{AUDIENCES.find((a) => a.value === n.audience)?.label ?? n.audience}</MetaPill>
                    {n.meta}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Edit ${n.title}`}
                  title="Edit"
                  disabled={isPending}
                  onClick={() => {
                    setEditingId(n.id);
                    setValues({ title: n.title, body: n.body, audience: n.audience as Audience });
                  }}
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${n.title}`}
                  title="Remove"
                  disabled={isPending}
                  onClick={() =>
                    startTransition(async () => {
                      const r = await deleteReleaseNote(n.id);
                      if (r.error) toast.error(r.error);
                      else {
                        toast.success(r.success);
                        if (editingId === n.id) resetForm();
                      }
                    })
                  }
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
