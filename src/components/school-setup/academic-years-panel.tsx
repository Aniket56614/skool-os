"use client";

import { useState } from "react";
import { CalendarRange, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { createAcademicYear, deleteAcademicYear, setCurrentAcademicYear, updateAcademicYear } from "@/actions/school";
import { academicYearSchema } from "@/lib/validations/school";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDelete, EditDialog, Field, RowMenu, formatDay, isoDay, useSetupAction } from "./setup-ui";

type AcademicYear = { id: string; name: string; startDate: Date; endDate: Date; isActive: boolean };
type Draft = { id?: string; name: string; startDate: string; endDate: string };

const DAY_MS = 86_400_000;

/** The session after the latest one, or the April–March session we're in. */
function suggestNext(years: AcademicYear[], today: string): Draft {
  const latest = years.reduce<AcademicYear | null>((a, y) => (!a || y.endDate > a.endDate ? y : a), null);
  let start: Date;
  if (latest) start = new Date(latest.endDate.getTime() + DAY_MS);
  else {
    const t = new Date(`${today}T00:00:00Z`);
    start = new Date(Date.UTC(t.getUTCMonth() >= 3 ? t.getUTCFullYear() : t.getUTCFullYear() - 1, 3, 1));
  }
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate()) - DAY_MS);
  return { name: `${start.getUTCFullYear()}-${end.getUTCFullYear()}`, startDate: isoDay(start), endDate: isoDay(end) };
}

function phase(year: AcademicYear, today: string) {
  if (isoDay(year.endDate) < today) return "Ended";
  if (isoDay(year.startDate) > today) return "Upcoming";
  return "In progress";
}

export function AcademicYearsPanel({ years, canManage, today }: { years: AcademicYear[]; canManage: boolean; today: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [deleting, setDeleting] = useState<AcademicYear | null>(null);
  const { isPending, run } = useSetupAction();

  function openNew() {
    setErrors({});
    setDraft(suggestNext(years, today));
  }

  function openEdit(y: AcademicYear) {
    setErrors({});
    setDraft({ id: y.id, name: y.name, startDate: isoDay(y.startDate), endDate: isoDay(y.endDate) });
  }

  function submit() {
    if (!draft) return null;
    const parsed = academicYearSchema.safeParse(draft);
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as keyof Draft] ??= issue.message;
      setErrors(next);
      return null;
    }
    setErrors({});
    return draft.id ? updateAcademicYear(draft.id, parsed.data) : createAcademicYear(parsed.data);
  }

  const addButton = canManage ? (
    <Button size="sm" onClick={openNew}>
      <Plus /> Add year
    </Button>
  ) : null;

  return (
    <Panel title="Academic years" description="The current session scopes fees, exams, timetables and leave." action={years.length ? addButton : null} flush={years.length > 0}>
      {years.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="No academic years yet"
          description="Add your first session — most of the app is organised by it."
          action={addButton}
          bordered={false}
        />
      ) : (
        <ul className="divide-y">
          {years.map((year) => {
            const status = phase(year, today);
            const total = year.endDate.getTime() - year.startDate.getTime();
            const elapsed = new Date(`${today}T00:00:00Z`).getTime() - year.startDate.getTime();
            const pct = Math.min(100, Math.max(0, Math.round((elapsed / total) * 100)));
            return (
              <li key={year.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold tabular-nums">{year.name}</p>
                    {year.isActive ? (
                      <span className="tone-primary inline-flex h-5 items-center gap-1 rounded-full bg-tone/12 px-2 text-[0.6875rem] font-medium text-tone">
                        <Star className="size-3 fill-current" /> Current
                      </span>
                    ) : (
                      <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-[0.6875rem] font-medium text-subtle-foreground">{status}</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-subtle-foreground tabular-nums">
                    {formatDay(year.startDate)} – {formatDay(year.endDate)}
                  </p>
                  {year.isActive && status === "In progress" ? (
                    <div className="mt-2 flex max-w-xs items-center gap-2.5">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="animate-grow-x h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[0.6875rem] text-subtle-foreground tabular-nums">{pct}% through</span>
                    </div>
                  ) : null}
                </div>
                {canManage ? (
                  <div className="flex items-center gap-1">
                    {!year.isActive ? (
                      <Button variant="outline" size="sm" disabled={isPending} onClick={() => run(() => setCurrentAcademicYear(year.id))}>
                        Make current
                      </Button>
                    ) : null}
                    <RowMenu
                      label={year.name}
                      actions={[
                        { label: "Edit", icon: Pencil, onSelect: () => openEdit(year) },
                        "separator",
                        { label: "Delete", icon: Trash2, destructive: true, disabled: year.isActive, onSelect: () => setDeleting(year) },
                      ]}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <EditDialog
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title={draft?.id ? "Edit academic year" : "Add academic year"}
        description={draft?.id ? undefined : "We've filled in the next session — adjust if your dates differ."}
        submitLabel={draft?.id ? "Save" : "Add year"}
        onSubmit={submit}
      >
        {draft ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name" htmlFor="year-name" error={errors.name} className="col-span-2">
              <Input id="year-name" placeholder="2026-2027" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label="Starts" htmlFor="year-start" error={errors.startDate}>
              <Input id="year-start" type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
            </Field>
            <Field label="Ends" htmlFor="year-end" error={errors.endDate}>
              <Input id="year-end" type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
            </Field>
          </div>
        ) : null}
      </EditDialog>

      <ConfirmDelete
        target={deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? "academic year"}?`}
        description="Only a year with no fees, exams or timetable attached can be deleted — useful for fixing a mistake."
        action={() => deleteAcademicYear(deleting!.id)}
      />
    </Panel>
  );
}
