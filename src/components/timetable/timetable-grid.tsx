"use client";

import { useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { TimetableSlotDialog, type SlotCell, type StaffOption, type SubjectOption } from "@/components/timetable/timetable-slot-dialog";

type Option = { id: string; label: string };
type Period = { id: string; name: string; order: number; startTime: string; endTime: string; isBreak: boolean };
type Day = { value: number; label: string };
export type DisplayCell = { primary: string; secondary?: string; tertiary?: string };

function toDisplayCell(cell: SlotCell): DisplayCell {
  return { primary: cell.subjectName, secondary: cell.staffName, tertiary: cell.roomName ?? undefined };
}

export function TimetableGrid({
  sectionId,
  days,
  periods,
  cells,
  canManage,
  subjects = [],
  staff = [],
  rooms = [],
}: {
  sectionId: string | null;
  days: Day[];
  periods: Period[];
  /** Editable (section) grids pass SlotCell; read-only teacher/room grids pass a plain DisplayCell. */
  cells: Record<string, SlotCell | DisplayCell>;
  canManage: boolean;
  subjects?: SubjectOption[];
  staff?: StaffOption[];
  rooms?: Option[];
}) {
  const [editing, setEditing] = useState<{ dayOfWeek: number; periodId: string } | null>(null);

  function key(dayOfWeek: number, periodId: string) {
    return `${dayOfWeek}-${periodId}`;
  }

  function display(cell: SlotCell | DisplayCell): DisplayCell {
    return "subjectName" in cell ? toDisplayCell(cell) : cell;
  }

  return (
    <>
      {/* Below xl the 7-column grid can't fit: one card per day, periods listed down. */}
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:hidden">
        {days.map((d) => (
          <section key={d.value} aria-label={d.label} className="overflow-hidden rounded-lg border bg-card">
            <h3 className="border-b bg-surface px-4 py-2.5 text-sm font-semibold">{d.label}</h3>
            <ul className="divide-y">
              {periods.map((period) => {
                if (period.isBreak) {
                  return (
                    <li key={period.id} className="bg-muted/40 px-4 py-2 text-center text-xs font-medium text-muted-foreground">
                      {period.name} ({period.startTime}–{period.endTime})
                    </li>
                  );
                }
                const raw = cells[key(d.value, period.id)];
                const cell = raw ? display(raw) : null;
                const clickable = canManage && sectionId;
                const body = (
                  <>
                    <div className="w-20 shrink-0">
                      <p className="text-xs font-medium">{period.name}</p>
                      <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                        {period.startTime}–{period.endTime}
                      </p>
                    </div>
                    {cell ? (
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-sm font-medium">{cell.primary}</p>
                        {cell.secondary ? <p className="text-xs text-muted-foreground">{cell.secondary}</p> : null}
                        {cell.tertiary ? <p className="text-xs text-muted-foreground">{cell.tertiary}</p> : null}
                      </div>
                    ) : (
                      <span className="flex-1 text-xs text-muted-foreground">{clickable ? "+ Add" : "—"}</span>
                    )}
                  </>
                );
                return (
                  <li key={period.id}>
                    {clickable ? (
                      <button
                        type="button"
                        onClick={() => setEditing({ dayOfWeek: d.value, periodId: period.id })}
                        className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent active:bg-accent"
                      >
                        {body}
                      </button>
                    ) : (
                      <div className="flex items-start gap-3 px-4 py-2.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded-lg border bg-card xl:block">
        <Table mobile="scroll">
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Period</TableHead>
              {days.map((d) => (
                <TableHead key={d.value} className="min-w-28">
                  {d.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {periods.map((period) =>
              period.isBreak ? (
                <TableRow key={period.id}>
                  <TableCell colSpan={days.length + 1} className="bg-muted/40 text-center text-xs font-medium text-muted-foreground">
                    {period.name} ({period.startTime}–{period.endTime})
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={period.id}>
                  <TableCell className="align-top">
                    <p className="font-medium">{period.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {period.startTime}–{period.endTime}
                    </p>
                  </TableCell>
                  {days.map((d) => {
                    const raw = cells[key(d.value, period.id)];
                    const cell = raw ? display(raw) : null;
                    const clickable = canManage && sectionId;
                    return (
                      <TableCell
                        key={d.value}
                        className={cn("align-top whitespace-normal", clickable && "cursor-pointer hover:bg-accent")}
                        onClick={clickable ? () => setEditing({ dayOfWeek: d.value, periodId: period.id }) : undefined}
                      >
                        {cell ? (
                          <div className="space-y-0.5">
                            <p className="text-sm font-medium">{cell.primary}</p>
                            {cell.secondary ? <p className="text-xs text-muted-foreground">{cell.secondary}</p> : null}
                            {cell.tertiary ? <p className="text-xs text-muted-foreground">{cell.tertiary}</p> : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">{clickable ? "+ Add" : "—"}</span>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              )
            )}
          </TableBody>
        </Table>
      </div>

      {canManage && sectionId && editing ? (
        <TimetableSlotDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          sectionId={sectionId}
          dayOfWeek={editing.dayOfWeek}
          periodId={editing.periodId}
          dayLabel={days.find((d) => d.value === editing.dayOfWeek)?.label ?? ""}
          periodLabel={periods.find((p) => p.id === editing.periodId)?.name ?? ""}
          current={(() => {
            const raw = cells[key(editing.dayOfWeek, editing.periodId)];
            return raw && "subjectId" in raw ? raw : null;
          })()}
          subjects={subjects}
          staff={staff}
          rooms={rooms}
        />
      ) : null}
    </>
  );
}
