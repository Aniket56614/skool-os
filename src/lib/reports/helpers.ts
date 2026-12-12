import type { AttendanceStatus } from "@prisma/client";
import type { CellScale, ChartPoint, KpiDelta, Signal } from "./types";

export function parseDate(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Start (inclusive) and end (exclusive) of a "YYYY-MM" month, in UTC. */
export function parseMonth(value: string | undefined): { start: Date; end: Date; label: string } | null {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null;
  const [y, m] = value.split("-").map(Number);
  if (m < 1 || m > 12) return null;
  const start = new Date(Date.UTC(y, m - 1, 1));
  return {
    start,
    end: new Date(Date.UTC(y, m, 1)),
    label: start.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
  };
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayUtc(): Date {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}

export const DAY_MS = 86_400_000;

export function addDaysUtc(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}

export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

/** Inclusive [from, to] range from params, defaulting to the current month so far. */
export function dateRange(params: Record<string, string>): { from: Date; to: Date } {
  const today = todayUtc();
  const from = parseDate(params.from) ?? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const to = parseDate(params.to) ?? today;
  return from <= to ? { from, to } : { from: to, to: from };
}

/** The equally long range that ends the day before `from` — the comparison period. */
export function previousRange({ from, to }: { from: Date; to: Date }): { from: Date; to: Date } {
  const len = daysBetween(from, to) + 1;
  return { from: addDaysUtc(from, -len), to: addDaysUtc(from, -1) };
}

export function shortDay(d: Date): string {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function longDay(d: Date): string {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function rangeLabel({ from, to }: { from: Date; to: Date }): string {
  return isoDay(from) === isoDay(to) ? longDay(from) : `${shortDay(from)} – ${longDay(to)}`;
}

/** Every day in [from, to], capped so a year-long range stays cheap. */
export function eachDay(from: Date, to: Date, cap = 400): Date[] {
  const days: Date[] = [];
  for (let d = from; d <= to && days.length < cap; d = addDaysUtc(d, 1)) days.push(d);
  return days;
}

/**
 * Splits a range into chart buckets — days for up to ~6 weeks, then weeks
 * (starting Monday), then months — so a column chart never has hundreds of bars.
 */
export function bucketer({ from, to }: { from: Date; to: Date }) {
  const span = daysBetween(from, to) + 1;
  const unit: "day" | "week" | "month" = span <= 45 ? "day" : span <= 190 ? "week" : "month";
  const keyOf = (d: Date): string => {
    if (unit === "day") return isoDay(d);
    if (unit === "month") return isoDay(d).slice(0, 7);
    return isoDay(addDaysUtc(d, -((d.getUTCDay() + 6) % 7)));
  };
  const buckets: { key: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const d of eachDay(from, to, 800)) {
    const key = keyOf(d);
    if (seen.has(key)) continue;
    seen.add(key);
    const start = unit === "day" ? d : unit === "month" ? new Date(`${key}-01T00:00:00Z`) : new Date(`${key}T00:00:00Z`);
    buckets.push({
      key,
      label:
        unit === "month"
          ? start.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" })
          : unit === "week"
            ? `Wk of ${shortDay(start)}`
            : shortDay(start),
    });
  }
  return { unit, keyOf, buckets };
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function percent(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

export function money(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

/** ₹1.2L / ₹3.4Cr style for headline figures. */
export function moneyCompact(amount: number): string {
  const a = Math.abs(amount);
  if (a >= 1e7) return `₹${round1(amount / 1e7)}Cr`;
  if (a >= 1e5) return `₹${round1(amount / 1e5)}L`;
  if (a >= 1e3) return `₹${round1(amount / 1e3)}K`;
  return money(amount);
}

export function pctText(v: number | null): string {
  return v === null ? "—" : `${v}%`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

export function fullName(p: { firstName: string; lastName: string }): string {
  return `${p.firstName} ${p.lastName}`;
}

/** Change in percentage points between two rates. */
export function deltaPts(cur: number | null, prev: number | null, comparison: string, higherIsBetter = true): KpiDelta | undefined {
  if (cur === null || prev === null) return undefined;
  const diff = round1(cur - prev);
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  return {
    label: `${diff > 0 ? "+" : ""}${diff} pts`,
    direction,
    good: direction === "flat" ? null : (direction === "up") === higherIsBetter,
    comparison,
  };
}

/** Relative change between two amounts or counts. */
export function deltaRel(cur: number, prev: number, comparison: string, higherIsBetter: boolean | null = true): KpiDelta | undefined {
  if (prev === 0 && cur === 0) return { label: "No change", direction: "flat", good: null, comparison };
  if (prev === 0) return { label: "New", direction: "up", good: higherIsBetter, comparison };
  const diff = round1(((cur - prev) / prev) * 100);
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  return {
    label: `${diff > 0 ? "+" : ""}${diff}%`,
    direction,
    good: direction === "flat" || higherIsBetter === null ? null : (direction === "up") === higherIsBetter,
    comparison,
  };
}

export function signalFor(value: number | null, scale: CellScale): Signal {
  if (value === null) return "neutral";
  const hib = scale.higherIsBetter ?? true;
  if (hib ? value >= scale.good : value <= scale.good) return "good";
  if (hib ? value >= scale.warn : value <= scale.warn) return "warn";
  return "bad";
}

/** Attendance bands used across the attendance reports. */
export const ATTENDANCE_SCALE: CellScale = { good: 90, warn: 75 };

export function attendanceStanding(pct: number | null): string {
  const s = signalFor(pct, ATTENDANCE_SCALE);
  return s === "good" ? "Regular" : s === "warn" ? "Watch" : s === "bad" ? "At risk" : "—";
}

export type AttendanceCounts = Record<AttendanceStatus, number> & { marked: number };

export function emptyCounts(): AttendanceCounts {
  return { PRESENT: 0, ABSENT: 0, LATE: 0, HALF_DAY: 0, LEAVE: 0, marked: 0 };
}

export function addCount(counts: AttendanceCounts, status: AttendanceStatus, n: number) {
  counts[status] += n;
  counts.marked += n;
}

/** Daily present-% series plus the weekday with the weakest attendance. */
export function dailyAttendance(
  days: Date[],
  grouped: { date: Date; status: AttendanceStatus; _count: number }[]
): { points: ChartPoint[]; weakest: { day: string; pct: number; avg: number } | null } {
  const byDay = new Map<string, AttendanceCounts>();
  for (const g of grouped) {
    const k = isoDay(g.date);
    const c = byDay.get(k) ?? emptyCounts();
    addCount(c, g.status, g._count);
    byDay.set(k, c);
  }
  const points: ChartPoint[] = [];
  const weekday = new Map<number, { present: number; marked: number }>();
  for (const d of days) {
    const c = byDay.get(isoDay(d));
    if (!c?.marked) continue; // holidays and weekends stay off the line
    points.push({ label: shortDay(d), value: percent(c.PRESENT, c.marked), hint: `${c.PRESENT} of ${c.marked} present` });
    const w = weekday.get(d.getUTCDay()) ?? { present: 0, marked: 0 };
    w.present += c.PRESENT;
    w.marked += c.marked;
    weekday.set(d.getUTCDay(), w);
  }

  let weakest: { day: string; pct: number; avg: number } | null = null;
  // Ignore weekdays with only a handful of marks (a stray Saturday/Sunday entry is not a pattern).
  const typical = [...weekday.values()].reduce((s, w) => s + w.marked, 0) / Math.max(weekday.size, 1);
  const regular = [...weekday.entries()].filter(([, w]) => w.marked >= typical * 0.4);
  if (regular.length >= 3) {
    const totals = regular.reduce((a, [, w]) => ({ p: a.p + w.present, m: a.m + w.marked }), { p: 0, m: 0 });
    const avg = percent(totals.p, totals.m) ?? 0;
    for (const [d, w] of regular) {
      const pct = percent(w.present, w.marked) ?? 0;
      if (!weakest || pct < weakest.pct) weakest = { day: WEEKDAYS[d], pct, avg };
    }
  }
  return { points, weakest };
}

/** Sorts the entries of a tally map by value, largest first. */
export function ranked<K>(map: Map<K, number>): [K, number][] {
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

export function bump<K>(map: Map<K, number>, key: K, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}
