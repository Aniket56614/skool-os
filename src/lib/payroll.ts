import type { AttendanceStatus, PayrollRunStatus } from "@prisma/client";
import type { Tone } from "@/lib/tones";

/** Monthly salary components, in rupees. */
export type SalaryFigures = {
  basic: number;
  da: number;
  hra: number;
  conveyance: number;
  otherAllowance: number;
  pf: number;
  esi: number;
  professionalTax: number;
  tds: number;
  otherDeduction: number;
};

export const EARNING_FIELDS = [
  { key: "basic", label: "Basic pay" },
  { key: "da", label: "Dearness allowance (DA)" },
  { key: "hra", label: "House rent allowance (HRA)" },
  { key: "conveyance", label: "Conveyance" },
  { key: "otherAllowance", label: "Other allowance" },
] as const;

export const DEDUCTION_FIELDS = [
  { key: "pf", label: "Provident fund (PF)" },
  { key: "esi", label: "ESI" },
  { key: "professionalTax", label: "Professional tax" },
  { key: "tds", label: "Income tax (TDS)" },
  { key: "otherDeduction", label: "Other deduction" },
] as const;

export const RUN_STATUS_LABELS: Record<PayrollRunStatus, string> = { DRAFT: "Draft", FINALIZED: "Finalized", PAID: "Paid" };
export const RUN_STATUS_TONES: Record<PayrollRunStatus, Tone> = { DRAFT: "amber", FINALIZED: "blue", PAID: "emerald" };

/** First and last day of a month, as UTC midnight dates (matching @db.Date columns). */
export function monthBounds(year: number, month: number) {
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 0)) };
}

export function monthLabel(year: number, month: number) {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "2026-10" → { year: 2026, month: 10 } */
export function parseMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  return { year, month };
}

export function fixedEarnings(s: SalaryFigures) {
  return s.basic + s.da + s.hra + s.conveyance + s.otherAllowance;
}

type Range = { startDate: Date; endDate: Date };
const key = (d: Date) => d.toISOString().slice(0, 10);
const within = (d: Date, r: Range) => d.getTime() >= r.startDate.getTime() && d.getTime() <= r.endDate.getTime();

/**
 * Loss-of-pay days for one staff member in one month.
 *
 * - Unpaid leave: working days inside an approved leave of an unpaid leave type.
 * - Absences: working days marked ABSENT (or HALF_DAY, counted as 0.5) that no
 *   approved leave covers. Days with no attendance marked count as present, so
 *   a school that doesn't take staff attendance is never docked by accident.
 * - Before joining: working days earlier than the joining date, so someone who
 *   joins mid-month is paid only from their first day. Leave or absences on
 *   those days aren't counted again.
 */
export function lossOfPayDays(input: {
  workingDates: Date[];
  unpaidLeaves: Range[];
  approvedLeaves: Range[];
  attendance: { date: Date; status: AttendanceStatus }[];
  joiningDate?: Date;
}) {
  const joined = input.joiningDate ? Date.UTC(input.joiningDate.getUTCFullYear(), input.joiningDate.getUTCMonth(), input.joiningDate.getUTCDate()) : -Infinity;
  const employed = input.workingDates.filter((d) => d.getTime() >= joined);
  const preJoiningDays = input.workingDates.length - employed.length;
  const working = new Set(employed.map(key));

  let unpaidLeaveDays = 0;
  for (const d of employed) {
    if (input.unpaidLeaves.some((r) => within(d, r))) unpaidLeaveDays += 1;
  }

  let absentDays = 0;
  for (const a of input.attendance) {
    if (!working.has(key(a.date))) continue;
    if (input.approvedLeaves.some((r) => within(a.date, r))) continue;
    if (a.status === "ABSENT") absentDays += 1;
    else if (a.status === "HALF_DAY") absentDays += 0.5;
  }
  return { unpaidLeaveDays, absentDays, preJoiningDays };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One month's pay. Loss of pay is charged per working day against the fixed
 * monthly earnings, rounded to the rupee; statutory deductions are taken in
 * full. Net pay never goes below zero.
 */
export function computePay(s: SalaryFigures, adj: { workingDays: number; lopDays: number; bonus?: number; otherDeduction?: number }) {
  const fixed = fixedEarnings(s);
  const bonus = adj.bonus ?? 0;
  const otherDeduction = adj.otherDeduction ?? s.otherDeduction;
  const lopDays = Math.min(Math.max(adj.lopDays, 0), adj.workingDays);
  const lopDeduction = adj.workingDays > 0 ? Math.round((fixed * lopDays) / adj.workingDays) : 0;
  const grossEarnings = round2(fixed + bonus);
  const totalDeductions = round2(s.pf + s.esi + s.professionalTax + s.tds + otherDeduction + lopDeduction);
  return {
    lopDays,
    lopDeduction,
    otherDeduction,
    bonus,
    grossEarnings,
    totalDeductions,
    netPay: Math.max(0, round2(grossEarnings - totalDeductions)),
  };
}

/** Indian-English words for a rupee amount, for the "amount in words" line on a pay slip. */
export function rupeesInWords(amount: number) {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`);
  const three = (n: number) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${two(n % 100)}` : ""}` : two(n));

  let n = Math.floor(amount);
  const paise = Math.round((amount - n) * 100);
  if (n === 0 && paise === 0) return "Zero Rupees Only";
  const parts: string[] = [];
  for (const [size, name] of [
    [10_000_000, "Crore"],
    [100_000, "Lakh"],
    [1_000, "Thousand"],
  ] as const) {
    if (n >= size) {
      parts.push(`${n >= size * 100 ? three(Math.floor(n / size)) : two(Math.floor(n / size))} ${name}`);
      n %= size;
    }
  }
  if (n > 0) parts.push(three(n));
  const rupees = parts.length ? `${parts.join(" ")} Rupees` : "";
  const p = paise ? `${rupees ? " and " : ""}${two(paise)} Paise` : "";
  return `${rupees}${p} Only`;
}

const dayCount = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} day${n === 1 ? "" : "s"}`;

/** Why a slip has loss of pay, e.g. ["3 days before joining", "1.5 days absent"], plus a note if it was changed by hand. */
export function lopBreakdown(p: { preJoiningDays: number; unpaidLeaveDays: number; absentDays: number; lopDays: number }) {
  const parts: string[] = [];
  if (p.preJoiningDays > 0) parts.push(`${dayCount(p.preJoiningDays)} before joining`);
  if (p.unpaidLeaveDays > 0) parts.push(`${dayCount(p.unpaidLeaveDays)} unpaid leave`);
  if (p.absentDays > 0) parts.push(`${dayCount(p.absentDays)} absent without approved leave`);
  const computed = p.preJoiningDays + p.unpaidLeaveDays + p.absentDays;
  return { parts, adjusted: computed !== p.lopDays };
}
