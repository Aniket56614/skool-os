import { describe, expect, it } from "vitest";
import { buildClassResults, formatMarks } from "./exam-results";

const subjects = [
  { id: "m", subjectName: "Maths", maxMarks: 100, passingMarks: 33 },
  { id: "e", subjectName: "English", maxMarks: 50, passingMarks: 17 },
];
const student = (id: string) => ({ id, name: id, rollNumber: null, sectionName: "A" });
const mark = (examSubjectId: string, studentId: string, marksObtained: number | null, isAbsent = false) => ({ examSubjectId, studentId, marksObtained, isAbsent });

describe("buildClassResults", () => {
  it("totals, grades and ranks with ties sharing a rank", () => {
    const { results, summary } = buildClassResults(
      subjects,
      [student("a"), student("b"), student("c"), student("d")],
      [
        mark("m", "a", 90), mark("e", "a", 45),
        mark("m", "b", 80), mark("e", "b", 40),
        mark("m", "c", 80), mark("e", "c", 40),
        mark("m", "d", 10), mark("e", "d", 40),
      ]
    );
    const by = Object.fromEntries(results.map((r) => [r.id, r]));
    expect(by.a.totalObtained).toBe(135);
    expect(by.a.percentage).toBeCloseTo(90);
    expect([by.a.rank, by.b.rank, by.c.rank, by.d.rank]).toEqual([1, 2, 2, 4]);
    expect(by.d.passed).toBe(false); // failed maths
    expect(summary).toMatchObject({ students: 4, complete: 4, passed: 3 });
    expect(summary.topper?.id).toBe("a");
  });

  it("leaves students with missing marks unranked and out of the averages", () => {
    const { results, summary, subjectStats } = buildClassResults(subjects, [student("a"), student("b")], [mark("m", "a", 50), mark("e", "a", 25), mark("m", "b", 70)]);
    const b = results.find((r) => r.id === "b")!;
    expect(b.complete).toBe(false);
    expect(b.rank).toBeNull();
    expect(summary.complete).toBe(1);
    expect(subjectStats.m).toMatchObject({ entered: 2, highest: 70, average: 60, passed: 2 });
  });

  it("counts an absence as entered but failed", () => {
    const { results } = buildClassResults(subjects, [student("a")], [mark("m", "a", null, true), mark("e", "a", 50)]);
    expect(results[0]).toMatchObject({ complete: true, passed: false, rank: 1 });
    expect(results[0].cells.m).toMatchObject({ isAbsent: true, entered: true, passed: false });
  });
});

describe("formatMarks", () => {
  it("trims trailing zeros", () => {
    expect([formatMarks(40), formatMarks(92.5), formatMarks(33.25), formatMarks(null)]).toEqual(["40", "92.5", "33.25", "—"]);
  });
});
