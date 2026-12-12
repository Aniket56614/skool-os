"use client";

import type { ReactNode } from "react";
import { CheckCheck, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE";

const STATUSES: { value: AttendanceStatus; label: string; tone: Tone }[] = [
  { value: "PRESENT", label: "Present", tone: "emerald" },
  { value: "ABSENT", label: "Absent", tone: "rose" },
  { value: "LATE", label: "Late", tone: "amber" },
  { value: "HALF_DAY", label: "Half day", tone: "blue" },
  { value: "LEAVE", label: "Leave", tone: "violet" },
];

export type RosterPerson = {
  id: string;
  name: string;
  /** Short leading tag, e.g. a roll number. */
  tag?: string | null;
  /** Secondary line under the name, e.g. a designation. */
  meta?: string | null;
};

/**
 * Attendance marking list shared by the student and staff forms. Each person
 * is one row with a five-way segmented picker — under the name on phones,
 * beside it from md — so nothing wraps into a stack or scrolls sideways.
 */
export function AttendanceRoster({
  people,
  statuses,
  onChange,
  onMarkAllPresent,
  onSave,
  isPending,
  noun,
  readOnly = false,
  readOnlyNote,
  readOnlyAction,
  onCancel,
}: {
  people: RosterPerson[];
  statuses: Record<string, AttendanceStatus>;
  onChange: (id: string, status: AttendanceStatus) => void;
  onMarkAllPresent: () => void;
  onSave: () => void;
  isPending: boolean;
  /** Plural, for the save button: "students", "staff". */
  noun: string;
  /** Show the saved register without the picker or save actions. */
  readOnly?: boolean;
  readOnlyNote?: string;
  /** Shown beside the read-only note, e.g. an Edit button. */
  readOnlyAction?: ReactNode;
  /** When editing a saved register: discard changes and return to read-only. */
  onCancel?: () => void;
}) {
  const counts = STATUSES.map((s) => ({ ...s, count: people.filter((p) => statuses[p.id] === s.value).length })).filter(
    (s) => s.count > 0
  );
  const allPresent = people.every((p) => statuses[p.id] === "PRESENT");

  return (
    <div className="space-y-3">
      {/* Live tally + bulk action */}
      <div className="flex items-center justify-between gap-3">
        <ul aria-label="Tally" className="flex min-w-0 flex-wrap items-center gap-1.5">
          {counts.map((s) => (
            <li
              key={s.value}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full bg-tone/12 px-2.5 text-[0.8125rem] font-medium text-tone tabular-nums",
                toneClass(s.tone)
              )}
            >
              <span className="font-semibold">{s.count}</span> {s.label}
            </li>
          ))}
        </ul>
        {readOnly ? null : (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" onClick={onMarkAllPresent} disabled={allPresent}>
              <CheckCheck /> <span className="max-[22rem]:sr-only">All present</span>
            </Button>
            <Button size="sm" onClick={onSave} disabled={isPending} className="max-md:hidden">
              {isPending ? "Saving…" : "Save attendance"}
            </Button>
          </div>
        )}
      </div>

      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {readOnly && readOnlyNote ? (
          <li className="flex min-h-11 items-center justify-between gap-2 bg-muted/30 py-1.5 pr-1.5 pl-3.5 md:pl-4">
            <p className="flex min-w-0 items-center gap-2 text-[0.8125rem] text-muted-foreground">
              <Lock className="size-3.5 shrink-0" /> <span className="truncate">{readOnlyNote}</span>
            </p>
            {readOnlyAction}
          </li>
        ) : null}
        {people.map((p) => {
          const current = statuses[p.id];
          const currentStatus = STATUSES.find((s) => s.value === current);
          const currentTone = currentStatus?.tone ?? "neutral";
          return (
            <li
              key={p.id}
              className={cn(
                "flex px-3.5 md:flex-row md:items-center md:gap-4 md:px-4",
                readOnly ? "items-center gap-3 py-2.5" : "flex-col gap-2.5 py-3"
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {p.tag !== undefined ? (
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full bg-tone/15 text-xs font-semibold text-tone tabular-nums ring-1 ring-tone/30 transition-colors duration-150",
                      toneClass(currentTone)
                    )}
                  >
                    {p.tag ?? "—"}
                  </span>
                ) : null}
                <div className="min-w-0">
                  <p className="truncate text-[0.9375rem] font-medium md:text-sm">{p.name}</p>
                  {p.meta ? <p className="truncate text-[0.8125rem] text-muted-foreground md:text-xs">{p.meta}</p> : null}
                </div>
              </div>

              {readOnly ? (
                <span
                  className={cn(
                    "inline-flex h-6 shrink-0 items-center rounded-full bg-tone/12 px-2.5 text-xs font-medium text-tone",
                    toneClass(currentTone)
                  )}
                >
                  {currentStatus?.label ?? "Not marked"}
                </span>
              ) : (
                <div
                  role="radiogroup"
                  aria-label={`Attendance for ${p.name}`}
                  className="grid grid-cols-5 gap-1 rounded-lg border bg-background/60 p-1 md:flex md:shrink-0"
                >
                  {STATUSES.map((s) => {
                    const active = current === s.value;
                    return (
                      <button
                        key={s.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => onChange(p.id, s.value)}
                        className={cn(
                          "h-9 min-w-0 rounded-md px-0.5 text-[0.6875rem] leading-tight font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 min-[23rem]:text-[0.8125rem] md:h-8 md:px-3",
                          toneClass(s.tone),
                          active
                            ? "bg-tone font-semibold text-background shadow-[inset_0_1px_0_oklch(1_0_0/0.25)]"
                            : "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent"
                        )}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {readOnly ? null : (
        <div className="sticky bottom-[calc(var(--mobile-nav-h)+1rem)] z-10 flex justify-end gap-2 md:static">
          {onCancel ? (
            <Button variant="outline" onClick={onCancel} disabled={isPending} className="max-md:h-11">
              Cancel
            </Button>
          ) : null}
          <Button onClick={onSave} disabled={isPending} className="shadow-overlay max-md:h-11 max-md:flex-1 md:shadow-none">
            {isPending ? "Saving…" : `Save attendance · ${people.length} ${noun}`}
          </Button>
        </div>
      )}
    </div>
  );
}
