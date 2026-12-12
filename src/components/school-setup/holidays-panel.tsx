"use client";

import { useState } from "react";
import { CalendarOff, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { createHoliday, deleteHolidays, renameHolidays } from "@/actions/academic-structure";
import { holidaySchema } from "@/lib/validations/school";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDelete, EditDialog, Field, RowMenu, formatDay, isoDay, plural } from "./setup-ui";
import { cn } from "@/lib/utils";

type Holiday = { id: string; name: string; date: Date };
/** Consecutive days with the same name, shown (and edited) as one break. */
type HolidayBreak = { ids: string[]; name: string; start: Date; end: Date; days: number };
type Draft = { name: string; date: string; endDate: string };

const DAY_MS = 86_400_000;

function toBreaks(holidays: Holiday[]): HolidayBreak[] {
  const sorted = [...holidays].sort((a, b) => a.date.getTime() - b.date.getTime());
  const out: HolidayBreak[] = [];
  for (const h of sorted) {
    const last = out.at(-1);
    if (last && last.name === h.name && h.date.getTime() - last.end.getTime() === DAY_MS) {
      last.ids.push(h.id);
      last.end = h.date;
      last.days += 1;
    } else out.push({ ids: [h.id], name: h.name, start: h.date, end: h.date, days: 1 });
  }
  return out;
}

function daysBetween(fromIso: string, to: Date) {
  return Math.round((to.getTime() - new Date(`${fromIso}T00:00:00Z`).getTime()) / DAY_MS);
}

function rangeLabel(b: HolidayBreak) {
  if (b.days === 1) return formatDay(b.start, { weekday: "long", day: "numeric", month: "long" });
  const sameMonth = b.start.getUTCMonth() === b.end.getUTCMonth();
  const from = formatDay(b.start, sameMonth ? { weekday: "short", day: "numeric" } : { weekday: "short", day: "numeric", month: "short" });
  const to = formatDay(b.end, { weekday: "short", day: "numeric", month: "short" });
  return `${from} – ${to} · ${b.days} days`;
}

function whenLabel(n: number) {
  if (n <= 0) return "Today";
  if (n === 1) return "Tomorrow";
  return `In ${n} days`;
}

export function HolidaysPanel({ holidays, canManage, today }: { holidays: Holiday[]; canManage: boolean; today: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ ids: string[]; name: string } | null>(null);
  const [deleting, setDeleting] = useState<HolidayBreak | null>(null);
  const [showPast, setShowPast] = useState(false);

  const breaks = toBreaks(holidays);
  const upcoming = breaks.filter((b) => isoDay(b.end) >= today);
  const past = breaks.filter((b) => isoDay(b.end) < today).reverse();
  const next = upcoming[0];

  const months = upcoming.reduce<{ key: string; label: string; items: HolidayBreak[] }[]>((acc, b) => {
    const key = isoDay(b.start).slice(0, 7);
    const last = acc.at(-1);
    if (last?.key === key) last.items.push(b);
    else acc.push({ key, label: formatDay(b.start, { month: "long", year: "numeric" }), items: [b] });
    return acc;
  }, []);

  const draftDays =
    draft?.date && draft.endDate && draft.endDate >= draft.date ? daysBetween(draft.date, new Date(`${draft.endDate}T00:00:00Z`)) + 1 : 1;

  const addButton = canManage ? (
    <Button
      size="sm"
      onClick={() => {
        setDraftError(null);
        setDraft({ name: "", date: "", endDate: "" });
      }}
    >
      <Plus /> Add holiday
    </Button>
  ) : null;

  const row = (b: HolidayBreak, isPast = false) => {
    const until = daysBetween(today, b.start);
    const ongoing = until <= 0 && !isPast;
    return (
      <li key={b.ids[0]} className={cn("flex items-center gap-3 px-4 py-2.5 sm:px-5", isPast && "opacity-70")}>
        <div className="flex w-11 shrink-0 flex-col items-center rounded-lg border bg-surface-raised py-1 leading-none">
          <span className="text-[0.625rem] font-semibold tracking-wide text-subtle-foreground uppercase">
            {formatDay(b.start, { month: "short" })}
          </span>
          <span className="mt-0.5 text-base font-semibold tabular-nums">{b.start.getUTCDate()}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{b.name}</p>
          <p className="truncate text-xs text-subtle-foreground">{rangeLabel(b)}</p>
        </div>
        {!isPast && until <= 30 ? (
          <span
            className={cn(
              "hidden h-5 shrink-0 items-center rounded-full px-2 text-[0.6875rem] font-medium xs:inline-flex",
              ongoing || until <= 1 ? "tone-primary bg-tone/12 text-tone" : "bg-muted text-muted-foreground"
            )}
          >
            {ongoing ? (b.days > 1 ? "On now" : "Today") : whenLabel(until)}
          </span>
        ) : null}
        {canManage ? (
          <RowMenu
            label={b.name}
            actions={[
              { label: "Rename", icon: Pencil, onSelect: () => setRenaming({ ids: b.ids, name: b.name }) },
              "separator",
              { label: b.days > 1 ? "Delete break" : "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleting(b) },
            ]}
          />
        ) : null}
      </li>
    );
  };

  return (
    <Panel
      title="Holidays"
      description={
        next
          ? `Next: ${next.name} · ${whenLabel(daysBetween(today, next.start)).toLowerCase()}`
          : "Leave and attendance skip these days automatically."
      }
      action={breaks.length ? addButton : null}
      flush={breaks.length > 0}
    >
      {breaks.length === 0 ? (
        <EmptyState
          icon={CalendarOff}
          title="No holidays added yet"
          description="Add festivals and breaks — a multi-day break is one entry."
          action={addButton}
          bordered={false}
        />
      ) : (
        <div>
          {months.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">No upcoming holidays.</p> : null}
          {months.map((m) => (
            <div key={m.key} className="border-b last:border-b-0">
              <p className="text-label bg-muted/30 px-4 py-2 sm:px-5">{m.label}</p>
              <ul className="divide-y">{m.items.map((b) => row(b))}</ul>
            </div>
          ))}
          {past.length ? (
            <div className="border-t">
              <button
                type="button"
                onClick={() => setShowPast((v) => !v)}
                aria-expanded={showPast}
                className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:bg-accent/50 sm:px-5"
              >
                {showPast ? "Hide past holidays" : `Show ${plural(past.length, "past holiday")}`}
                <ChevronDown className={cn("size-4 transition-transform duration-200", showPast && "rotate-180")} />
              </button>
              {showPast ? <ul className="divide-y border-t">{past.map((b) => row(b, true))}</ul> : null}
            </div>
          ) : null}
        </div>
      )}

      <EditDialog
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title="Add holiday"
        description="For a break that runs several days, set the last day too."
        submitLabel={draftDays > 1 ? `Add ${draftDays}-day break` : "Add holiday"}
        onSubmit={() => {
          if (!draft) return null;
          const parsed = holidaySchema.safeParse({ name: draft.name, date: draft.date, endDate: draft.endDate || undefined });
          if (!parsed.success) {
            setDraftError(draft.date ? (parsed.error.issues[0]?.message ?? "Check the details.") : "Pick a date.");
            return null;
          }
          setDraftError(null);
          return createHoliday(parsed.data);
        }}
      >
        {draft ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name" htmlFor="holiday-name" className="col-span-2">
              <Input id="holiday-name" placeholder="e.g. Diwali" value={draft.name} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label="Date" htmlFor="holiday-date">
              <Input id="holiday-date" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            </Field>
            <Field label="Until (optional)" htmlFor="holiday-end">
              <Input id="holiday-end" type="date" min={draft.date || undefined} value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
            </Field>
            {draftError ? <p className="col-span-2 text-xs text-destructive">{draftError}</p> : null}
          </div>
        ) : null}
      </EditDialog>

      <EditDialog
        open={!!renaming}
        onOpenChange={(o) => !o && setRenaming(null)}
        title="Rename holiday"
        onSubmit={() => (renaming?.name.trim() ? renameHolidays(renaming.ids, renaming.name.trim()) : null)}
      >
        <Field label="Name" htmlFor="holiday-rename" hint={renaming && renaming.ids.length > 1 ? `Applies to all ${renaming.ids.length} days of this break.` : undefined}>
          <Input id="holiday-rename" value={renaming?.name ?? ""} autoFocus onChange={(e) => renaming && setRenaming({ ...renaming, name: e.target.value })} />
        </Field>
      </EditDialog>

      <ConfirmDelete
        target={deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? "holiday"}?`}
        description={deleting && deleting.days > 1 ? `All ${deleting.days} days of this break will be removed.` : "It will count as a normal school day again."}
        action={() => deleteHolidays(deleting!.ids)}
      />
    </Panel>
  );
}
