import { describe, expect, it } from "vitest";
import { addDays, dayKey, dayRange, displayTime, parseDay, schoolToday, timeToMinutes, weekStartOf } from "./school-day";
import { sessionIncludes, slotTimes } from "./ptm";
import { overallRating, parseRatings } from "./observations";
import { CONDUCT_CATEGORIES, defaultPoints } from "./conduct";
import { CO_SCHOLASTIC_GRADE_SET } from "./co-scholastic";
import { modulesAllow, effectiveModules } from "./plans";
import { roleCan } from "./rbac";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("school-day", () => {
  it("uses the school's (IST) calendar day, not the server's UTC day", () => {
    // 19:00 UTC on the 16th is 00:30 IST on the 17th.
    expect(dayKey(schoolToday(new Date("2026-10-16T19:00:00Z")))).toBe("2026-10-17");
    expect(dayKey(schoolToday(new Date("2026-10-16T10:00:00Z")))).toBe("2026-10-16");
  });

  it("parses only real calendar days", () => {
    expect(parseDay("2026-10-16")?.toISOString()).toBe("2026-10-16T00:00:00.000Z");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("16/10/2026")).toBeNull();
    expect(parseDay("")).toBeNull();
  });

  it("finds the Monday of a week", () => {
    expect(dayKey(weekStartOf(d("2026-10-16")))).toBe("2026-10-12"); // Friday
    expect(dayKey(weekStartOf(d("2026-10-12")))).toBe("2026-10-12"); // Monday
    expect(dayKey(weekStartOf(d("2026-10-18")))).toBe("2026-10-12"); // Sunday belongs to the week before
  });

  it("formats ranges and times", () => {
    expect(dayRange(d("2026-10-16"), d("2026-10-16"))).toBe("16 Oct");
    expect(dayRange(d("2026-10-16"), d("2026-10-18"))).toBe("16 – 18 Oct");
    expect(dayRange(d("2026-10-30"), d("2026-11-02"))).toBe("30 Oct – 2 Nov");
    expect(displayTime("14:05")).toBe("2:05 pm");
    expect(displayTime("00:30")).toBe("12:30 am");
    expect(timeToMinutes("25:00")).toBeNull();
    expect(dayKey(addDays(d("2026-12-31"), 1))).toBe("2027-01-01");
  });
});

describe("PTM slots", () => {
  it("fits whole slots inside the window", () => {
    expect(slotTimes("09:00", "09:35", 10)).toEqual(["09:00", "09:10", "09:20"]);
    expect(slotTimes("09:00", "09:05", 10)).toEqual([]);
    expect(slotTimes("bad", "10:00", 10)).toEqual([]);
  });

  it("treats an empty section list as the whole school", () => {
    expect(sessionIncludes({ sectionIds: [] }, "s1")).toBe(true);
    expect(sessionIncludes({ sectionIds: ["s2"] }, "s1")).toBe(false);
  });
});

describe("observations", () => {
  it("keeps only valid 1–4 ratings and averages them", () => {
    const r = parseRatings({ planning: 4, knowledge: 3, engagement: 9, bogus: 2 });
    expect(r).toEqual({ planning: 4, knowledge: 3 });
    expect(overallRating(r)).toBe(4); // 3.5 rounds up
    expect(overallRating({})).toBe(0);
  });
});

describe("conduct", () => {
  it("scores merits up and concerns down by severity", () => {
    expect(defaultPoints("MERIT", "LOW")).toBe(2);
    expect(defaultPoints("CONCERN", "LOW")).toBe(-1);
    expect(defaultPoints("CONCERN", "HIGH")).toBe(-5);
  });

  it("has distinct category keys within each kind", () => {
    for (const list of Object.values(CONDUCT_CATEGORIES)) expect(new Set(list.map((c) => c.value)).size).toBe(list.length);
  });

  it("grades co-scholastic areas A–E only", () => {
    expect([...CO_SCHOLASTIC_GRADE_SET].join("")).toBe("ABCDE");
  });
});

describe("new modules and permissions", () => {
  it("puts calendar and promotion in every plan, PTM/conduct/teaching from Standard", () => {
    const basic = effectiveModules({ plan: "BASIC", planExpiresAt: null, extraModules: [], disabledModules: [] });
    expect(modulesAllow(basic, "calendar.view")).toBe(true);
    expect(modulesAllow(basic, "promotions.manage")).toBe(true);
    expect(modulesAllow(basic, "ptm.book")).toBe(false);
    expect(modulesAllow(basic, "conduct.record")).toBe(false);
    const standard = effectiveModules({ plan: "STANDARD", planExpiresAt: null, extraModules: [], disabledModules: [] });
    expect(modulesAllow(standard, "lessonPlans.write")).toBe(true);
  });

  it("gives each role only its side of the new workflows", () => {
    expect(roleCan("PRINCIPAL", "approvals.view")).toBe(true);
    expect(roleCan("TEACHER", "approvals.view")).toBe(false);
    expect(roleCan("TEACHER", "lessonPlans.write")).toBe(true);
    expect(roleCan("TEACHER", "lessonPlans.review")).toBe(false);
    expect(roleCan("TEACHER", "conduct.manage")).toBe(false);
    expect(roleCan("PARENT", "ptm.book")).toBe(true);
    expect(roleCan("PARENT", "conduct.record")).toBe(false);
    expect(roleCan("STUDENT", "requests.raise")).toBe(false);
    expect(roleCan("ACCOUNTANT", "promotions.manage")).toBe(false);
  });
});
