import { describe, expect, it } from "vitest";
import { generateTimetable, type Slot } from "./generate";

const days = [1, 2, 3, 4, 5, 6];
const periodIds = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

function noTeacherClashes(slots: Slot[]) {
  const seen = new Set<string>();
  for (const s of slots) {
    const k = `${s.staffId}|${s.day}|${s.periodId}`;
    if (seen.has(k)) return false;
    seen.add(k);
  }
  return true;
}

describe("generateTimetable", () => {
  it("fills a full week from the plan with no clashes", () => {
    const plan = [
      { subjectId: "maths", staffId: "rahul", periodsPerWeek: 8 },
      { subjectId: "english", staffId: "priya", periodsPerWeek: 7 },
      { subjectId: "science", staffId: "anita", periodsPerWeek: 7 },
      { subjectId: "hindi", staffId: "meena", periodsPerWeek: 6 },
      { subjectId: "sst", staffId: "suresh", periodsPerWeek: 6 },
      { subjectId: "computer", staffId: "amit", periodsPerWeek: 4 },
      { subjectId: "pe", staffId: "vikram", periodsPerWeek: 4 },
      { subjectId: "art", staffId: "neha", periodsPerWeek: 6 },
    ]; // 48 = 6 days × 8 periods
    const { placed, unplaced } = generateTimetable({ days, periodIds, sections: [{ sectionId: "6a", plan }], existing: [] });

    expect(unplaced).toEqual([]);
    expect(placed).toHaveLength(48);
    expect(new Set(placed.map((s) => `${s.day}|${s.periodId}`)).size).toBe(48);
    // Spread: 8 maths periods over 6 days → at most 2 a day.
    for (const day of days) expect(placed.filter((s) => s.subjectId === "maths" && s.day === day).length).toBeLessThanOrEqual(2);
    // 7 English periods over 6 days: every day gets at least one.
    for (const day of days) expect(placed.some((s) => s.subjectId === "english" && s.day === day)).toBe(true);
  });

  it("never double-books a teacher shared by two sections", () => {
    const plan = (s: string) => [
      { subjectId: "maths", staffId: "rahul", periodsPerWeek: 6 },
      { subjectId: "english", staffId: `eng-${s}`, periodsPerWeek: 6 },
    ];
    const { placed, unplaced } = generateTimetable({
      days,
      periodIds,
      sections: [
        { sectionId: "6a", plan: plan("a") },
        { sectionId: "6b", plan: plan("b") },
      ],
      existing: [],
    });
    expect(unplaced).toEqual([]);
    expect(noTeacherClashes(placed)).toBe(true);
  });

  it("keeps existing slots, counts them towards the plan and avoids teachers' other classes", () => {
    const existing: Slot[] = [
      { sectionId: "6a", day: 1, periodId: "p1", subjectId: "maths", staffId: "rahul" },
      // Rahul teaches 7-B every first period.
      ...days.map((day) => ({ sectionId: "7b", day, periodId: "p1", subjectId: "maths", staffId: "rahul" })),
    ];
    const { placed } = generateTimetable({
      days,
      periodIds,
      sections: [{ sectionId: "6a", plan: [{ subjectId: "maths", staffId: "rahul", periodsPerWeek: 5 }] }],
      existing,
    });
    expect(placed).toHaveLength(4);
    expect(placed.every((s) => s.periodId !== "p1")).toBe(true);
  });

  it("reports what it couldn't place, and why", () => {
    const { unplaced } = generateTimetable({
      days: [1],
      periodIds: ["p1", "p2"],
      sections: [
        {
          sectionId: "6a",
          plan: [
            { subjectId: "maths", staffId: "rahul", periodsPerWeek: 3 },
            { subjectId: "art", staffId: null, periodsPerWeek: 1 },
          ],
        },
      ],
      existing: [],
    });
    expect(unplaced).toEqual(
      expect.arrayContaining([
        { sectionId: "6a", subjectId: "art", missing: 1, reason: "No teacher in the plan" },
        { sectionId: "6a", subjectId: "maths", missing: 1, reason: "No free periods left in this section" },
      ])
    );
  });

  it("is deterministic", () => {
    const input = {
      days,
      periodIds,
      sections: [{ sectionId: "6a", plan: [{ subjectId: "maths", staffId: "rahul", periodsPerWeek: 6 }, { subjectId: "eng", staffId: "priya", periodsPerWeek: 6 }] }],
      existing: [],
    };
    expect(generateTimetable(input)).toEqual(generateTimetable(input));
  });
});
