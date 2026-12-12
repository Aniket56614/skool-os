/**
 * Counts working days (inclusive) between two dates, given the school's
 * `workingDays` (0=Sun..6=Sat, matching `Date#getUTCDay()`) and a list of
 * holiday dates to exclude. Used to compute leave-request day counts and
 * timetable day-of-week semantics share the same 0-6 convention.
 */
export function countWorkingDays(
  startDate: Date,
  endDate: Date,
  workingDays: number[],
  holidays: Date[] = []
): number {
  return listWorkingDates(startDate, endDate, workingDays, holidays).length;
}

/** The working dates themselves (UTC midnight), inclusive — what leave approval marks as LEAVE. */
export function listWorkingDates(startDate: Date, endDate: Date, workingDays: number[], holidays: Date[] = []): Date[] {
  const workingDaySet = new Set(workingDays);
  const holidayKeys = new Set(holidays.map((h) => isoDateKey(h)));

  const dates: Date[] = [];
  const cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
  const end = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()));

  while (cursor.getTime() <= end.getTime()) {
    if (workingDaySet.has(cursor.getUTCDay()) && !holidayKeys.has(isoDateKey(cursor))) {
      dates.push(new Date(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

function isoDateKey(d: Date) {
  return d.toISOString().slice(0, 10);
}
