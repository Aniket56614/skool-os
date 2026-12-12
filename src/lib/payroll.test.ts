import { describe, expect, it } from "vitest";
import { computePay, lopBreakdown, lossOfPayDays, monthBounds, rupeesInWords, type SalaryFigures } from "./payroll";
import { listWorkingDates } from "./working-days";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const salary: SalaryFigures = { basic: 20000, da: 4000, hra: 5000, conveyance: 1000, otherAllowance: 0, pf: 1800, esi: 0, professionalTax: 200, tds: 0, otherDeduction: 0 };

describe("monthBounds", () => {
  it("covers the whole month, including February in a leap year", () => {
    expect(monthBounds(2028, 2)).toEqual({ start: d("2028-02-01"), end: d("2028-02-29") });
  });
});

describe("lossOfPayDays", () => {
  // October 2026, Mon–Sat school, Gandhi Jayanti (Fri 2 Oct) off: 26 working days.
  const workingDates = listWorkingDates(d("2026-10-01"), d("2026-10-31"), [1, 2, 3, 4, 5, 6], [d("2026-10-02")]);

  it("counts working days of unpaid leave, skipping Sundays and holidays", () => {
    const unpaid = [{ startDate: d("2026-10-01"), endDate: d("2026-10-05") }]; // Thu–Mon: Thu, Sat, Mon (Fri holiday, Sun off)
    expect(workingDates).toHaveLength(26);
    expect(lossOfPayDays({ workingDates, unpaidLeaves: unpaid, approvedLeaves: unpaid, attendance: [] })).toEqual({ unpaidLeaveDays: 3, absentDays: 0, preJoiningDays: 0 });
  });

  it("charges absences and half days, but not days covered by approved (paid) leave", () => {
    const paidLeave = [{ startDate: d("2026-10-12"), endDate: d("2026-10-13") }];
    const attendance = [
      { date: d("2026-10-07"), status: "ABSENT" as const },
      { date: d("2026-10-08"), status: "HALF_DAY" as const },
      { date: d("2026-10-12"), status: "ABSENT" as const }, // on approved leave
      { date: d("2026-10-09"), status: "PRESENT" as const },
    ];
    expect(lossOfPayDays({ workingDates, unpaidLeaves: [], approvedLeaves: paidLeave, attendance })).toEqual({ unpaidLeaveDays: 0, absentDays: 1.5, preJoiningDays: 0 });
  });

  it("doesn't pay working days before a mid-month joining date, nor count leave or absences on them", () => {
    const unpaid = [{ startDate: d("2026-10-12"), endDate: d("2026-10-16") }]; // Mon–Fri
    const attendance = [
      { date: d("2026-10-13"), status: "ABSENT" as const }, // before joining: already unpaid
      { date: d("2026-10-21"), status: "ABSENT" as const },
    ];
    // Joins Thu 15 Oct: 1, 3, 5–10, 12–14 = 11 working days before that.
    expect(lossOfPayDays({ workingDates, unpaidLeaves: unpaid, approvedLeaves: unpaid, attendance, joiningDate: d("2026-10-15") })).toEqual({ preJoiningDays: 11, unpaidLeaveDays: 2, absentDays: 1 });
  });

  it("treats a joining date before the month as a full month", () => {
    expect(lossOfPayDays({ workingDates, unpaidLeaves: [], approvedLeaves: [], attendance: [], joiningDate: d("2024-06-01") }).preJoiningDays).toBe(0);
  });

  it("ignores absences recorded on a non-working day", () => {
    expect(lossOfPayDays({ workingDates, unpaidLeaves: [], approvedLeaves: [], attendance: [{ date: d("2026-10-04"), status: "ABSENT" }] }).absentDays).toBe(0);
  });
});

describe("computePay", () => {
  it("pays the full month when there is no loss of pay", () => {
    expect(computePay(salary, { workingDays: 25, lopDays: 0 })).toMatchObject({ grossEarnings: 30000, lopDeduction: 0, totalDeductions: 2000, netPay: 28000 });
  });

  it("deducts loss of pay per working day, rounded to the rupee", () => {
    // 30000 / 26 * 1.5 = 1730.77 → 1731
    expect(computePay(salary, { workingDays: 26, lopDays: 1.5 })).toMatchObject({ lopDeduction: 1731, totalDeductions: 3731, netPay: 26269 });
  });

  it("adds a bonus and overrides the month's other deduction", () => {
    expect(computePay(salary, { workingDays: 25, lopDays: 0, bonus: 500, otherDeduction: 1000 })).toMatchObject({ grossEarnings: 30500, totalDeductions: 3000, netPay: 27500 });
  });

  it("never charges more days than were worked and never goes negative", () => {
    const pay = computePay(salary, { workingDays: 25, lopDays: 40 });
    expect(pay.lopDays).toBe(25);
    expect(pay.lopDeduction).toBe(30000);
    expect(pay.netPay).toBe(0);
  });
});

describe("rupeesInWords", () => {
  it.each([
    [0, "Zero Rupees Only"],
    [28000, "Twenty Eight Thousand Rupees Only"],
    [126269, "One Lakh Twenty Six Thousand Two Hundred Sixty Nine Rupees Only"],
    [10050000.5, "One Crore Fifty Thousand Rupees and Fifty Paise Only"],
  ])("%s → %s", (n, words) => {
    expect(rupeesInWords(n)).toBe(words);
  });
});

describe("lopBreakdown", () => {
  it("explains each source of loss of pay and flags a hand adjustment", () => {
    expect(lopBreakdown({ preJoiningDays: 11, unpaidLeaveDays: 1, absentDays: 0.5, lopDays: 12.5 })).toEqual({
      parts: ["11 days before joining", "1 day unpaid leave", "0.5 days absent without approved leave"],
      adjusted: false,
    });
    expect(lopBreakdown({ preJoiningDays: 0, unpaidLeaveDays: 0, absentDays: 2, lopDays: 1 }).adjusted).toBe(true);
  });
});
