import { describe, expect, it } from "vitest";
import { buildFinalResults, parseWeights } from "./final-results";

const weights = [
  { examId: "ut", weight: 20 },
  { examId: "hy", weight: 30 },
  { examId: "an", weight: 50 },
];
const p = (examId: string, studentId: string, percentage: number, complete = true) => ({ examId, studentId, percentage, complete });

describe("buildFinalResults", () => {
  it("weights each exam's percentage, grades, ranks and promotes", () => {
    const rows = buildFinalResults(
      ["a", "b"],
      weights,
      [p("ut", "a", 90), p("hy", "a", 80), p("an", "a", 70), p("ut", "b", 20), p("hy", "b", 30), p("an", "b", 30)]
    );
    const [a, b] = rows;
    expect(a.weighted).toBeCloseTo(18 + 24 + 35);
    expect(a).toMatchObject({ grade: "B1", complete: true, promoted: true, rank: 1 });
    expect(b.weighted).toBeCloseTo(4 + 9 + 15);
    expect(b).toMatchObject({ promoted: false, rank: 2 });
  });

  it("counts a missing exam as 0 and leaves the student unranked", () => {
    const [a] = buildFinalResults(["a"], weights, [p("ut", "a", 90), p("hy", "a", 80), p("an", "a", 60, false)]);
    expect(a.weighted).toBeCloseTo(18 + 24);
    expect(a.perExam.an).toBeNull();
    expect(a).toMatchObject({ complete: false, promoted: false, rank: null });
  });
});

describe("parseWeights", () => {
  it("drops malformed entries", () => {
    expect(parseWeights([{ examId: "x", weight: 40 }, { examId: 3 }, null])).toEqual([{ examId: "x", weight: 40 }]);
    expect(parseWeights("nope")).toEqual([]);
  });
});
