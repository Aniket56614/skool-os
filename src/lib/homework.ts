/**
 * Due-date maths for homework. `dueDate` is a Postgres DATE (stored as UTC
 * midnight), so "today" must be the school's calendar day (IST), not the
 * server's — otherwise late-evening views drift a day.
 */
const DAY_MS = 86_400_000;

export function schoolTodayKey(timeZone = "Asia/Kolkata", now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Whole days from today to the due date: 0 = today, 1 = tomorrow, -2 = two days ago. */
export function daysUntil(dueDate: Date, todayKey = schoolTodayKey()): number {
  return Math.round((Date.parse(dateKey(dueDate)) - Date.parse(todayKey)) / DAY_MS);
}

export function dueLabel(daysLeft: number): string {
  if (daysLeft === 0) return "Due today";
  if (daysLeft === 1) return "Due tomorrow";
  if (daysLeft > 1) return `Due in ${daysLeft} days`;
  if (daysLeft === -1) return "Was due yesterday";
  return `Was due ${-daysLeft} days ago`;
}

/** "Mon, 14 Oct" — formatted in UTC so the stored DATE never shifts a day. */
export function shortDueDate(dueDate: Date): string {
  return dueDate.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** Parts for a calendar-tile date block. */
export function dueDateParts(dueDate: Date): { day: string; month: string } {
  return {
    day: String(dueDate.getUTCDate()),
    month: dueDate.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }),
  };
}

export type SubmissionStatus = "PENDING" | "SUBMITTED" | "LATE";

export function submissionStatus(submittedAt: Date | null | undefined, dueDate: Date): SubmissionStatus {
  if (!submittedAt) return "PENDING";
  // Submitting any time on the due day (school time) counts as on time.
  return schoolTodayKey("Asia/Kolkata", submittedAt) > dateKey(dueDate) ? "LATE" : "SUBMITTED";
}
