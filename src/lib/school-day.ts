import { schoolTodayKey } from "@/lib/homework";

/**
 * Calendar-day helpers for Postgres DATE columns, which arrive as UTC
 * midnight. Everything here works on "YYYY-MM-DD" keys and UTC dates so a
 * late-evening request in India never drifts into the next day.
 */
const DAY_MS = 86_400_000;

/** Today in the school's time zone, as a UTC-midnight Date (what a DATE column holds). */
export function schoolToday(now = new Date()): Date {
  return new Date(`${schoolTodayKey("Asia/Kolkata", now)}T00:00:00Z`);
}

export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "2026-10-16" → Date, or null for anything that isn't a real calendar day. */
export function parseDay(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
  const d = new Date(`${value.trim()}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || dayKey(d) !== value.trim() ? null : d;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Monday of the week containing `date`. */
export function weekStartOf(date: Date): Date {
  const dow = date.getUTCDay();
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}

/** "16 Oct 2026" */
export function longDay(date: Date): string {
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "16 Oct" or "16 – 18 Oct" or "30 Oct – 2 Nov". */
export function dayRange(start: Date, end: Date): string {
  if (dayKey(start) === dayKey(end)) return start.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const sameMonth = start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear();
  const from = start.toLocaleDateString("en-IN", sameMonth ? { day: "numeric", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  const to = end.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${from} – ${to}`;
}

/** "HH:mm" → minutes since midnight, or null. */
export function timeToMinutes(value: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

export function minutesToTime(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** "14:30" → "2:30 pm" */
export function displayTime(value: string | null | undefined): string {
  const mins = timeToMinutes(value);
  if (mins === null) return value ?? "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
