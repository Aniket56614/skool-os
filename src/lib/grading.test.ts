import { describe, expect, it } from "vitest";
import { DEFAULT_GRADE_BANDS, gradeForPercentage, isPassingGrade, parseGradeBands, summariseReportCard, type ReportCardSubjectInput } from "./grading";

describe("gradeForPercentage", () => {
  it.each([
    [100, "A1"],
    [91, "A1"],
    [90.99, "A2"],
    [81, "A2"],
    [80.5, "B1"],
    [71, "B1"],
    [61, "B2"],
    [51, "C1"],
    [41, "C2"],
    [33, "D"],
    [32.99, "E"],
    [0, "E"],
  ])("%s%% → %s", (percentage, grade) => {
    expect(gradeForPercentage(percentage)).toBe(grade);
  });

  it("treats only E as a failing grade", () => {
    expect(isPassingGrade("D")).toBe(true);
    expect(isPassingGrade("E")).toBe(false);
  });
});

describe("summariseReportCard", () => {
  const subject = (name: string, marksObtained: number | null, extra: Partial<ReportCardSubjectInput> = {}): ReportCardSubjectInput => ({
    subjectName: name,
    maxMarks: 100,
    passingMarks: 33,
    mark: { isAbsent: false, marksObtained },
    ...extra,
  });

  it("totals marks, grades each subject and passes a student who clears every subject", () => {
    const result = summariseReportCard([subject("Maths", 92), subject("Science", 75)]);
    expect(result.rows.map((r) => [r.grade, r.passed])).toEqual([
      ["A1", true],
      ["B1", true],
    ]);
    expect(result.totalObtained).toBe(167);
    expect(result.totalMax).toBe(200);
    expect(result.overallPercentage).toBe(83.5);
    expect(result.overallGrade).toBe("A2");
    expect(result.overallPassed).toBe(true);
  });

  it("fails overall when any one subject is below its passing marks, even with a high average", () => {
    const result = summariseReportCard([subject("Maths", 100), subject("Science", 100), subject("Hindi", 30)]);
    expect(result.overallPercentage).toBeCloseTo(76.67, 2);
    expect(result.overallGrade).toBe("B1");
    expect(result.overallPassed).toBe(false);
  });

  it("uses each subject's own passing marks, not the grade band", () => {
    const result = summariseReportCard([subject("Maths", 38, { passingMarks: 40 })]);
    expect(result.rows[0]).toMatchObject({ grade: "D", passed: false });
    expect(result.overallPassed).toBe(false);
  });

  it("passes a subject scored exactly at the passing mark", () => {
    expect(summariseReportCard([subject("Maths", 33)]).rows[0].passed).toBe(true);
  });

  it("counts an absent subject as zero and a fail", () => {
    const result = summariseReportCard([subject("Maths", 90), { ...subject("Science", null), mark: { isAbsent: true, marksObtained: null } }]);
    expect(result.rows[1]).toMatchObject({ isAbsent: true, entered: true, marksObtained: null, grade: null, passed: false });
    expect(result.totalObtained).toBe(90);
    expect(result.totalMax).toBe(200);
    expect(result.overallPassed).toBe(false);
  });

  it("ignores stray marks on an absent entry", () => {
    const result = summariseReportCard([{ ...subject("Maths", null), mark: { isAbsent: true, marksObtained: 80 } }]);
    expect(result.rows[0].marksObtained).toBeNull();
    expect(result.totalObtained).toBe(0);
  });

  it("treats a subject with no marks entered yet as not passed", () => {
    const result = summariseReportCard([subject("Maths", 90), { ...subject("Science", null), mark: null }]);
    expect(result.rows[1]).toMatchObject({ entered: false, passed: false });
    expect(result.overallPassed).toBe(false);
  });

  it("weights subjects by their max marks", () => {
    const result = summariseReportCard([subject("Maths", 80, { maxMarks: 80 }), subject("Art", 10, { maxMarks: 20, passingMarks: 7 })]);
    expect(result.overallPercentage).toBe(90);
  });

  it("does not pass a report card with no subjects", () => {
    expect(summariseReportCard([])).toMatchObject({ overallPercentage: 0, overallPassed: false });
  });
});

describe("grading policy", () => {
  const paper = (name: string, marks: number | null, extra: Partial<{ isExempt: boolean; maxMarks: number; passingMarks: number }> = {}) => ({
    subjectName: name,
    maxMarks: extra.maxMarks ?? 100,
    passingMarks: extra.passingMarks ?? 33,
    mark: { isAbsent: false, marksObtained: marks, isExempt: extra.isExempt ?? false },
  });

  it("leaves exempt papers out of the total and the pass decision", () => {
    const r = summariseReportCard([paper("Maths", 80), paper("Art", null, { isExempt: true })]);
    expect(r).toMatchObject({ totalObtained: 80, totalMax: 100, overallPassed: true });
    expect(r.rows[1]).toMatchObject({ isExempt: true, passed: true, marksObtained: null });
  });

  it("passes on the overall percentage alone under the aggregate rule", () => {
    const subjects = [paper("Maths", 90), paper("Hindi", 20)];
    expect(summariseReportCard(subjects).overallPassed).toBe(false);
    expect(summariseReportCard(subjects, { bands: DEFAULT_GRADE_BANDS, passRule: "AGGREGATE", passPercent: 40 }).overallPassed).toBe(true);
  });

  it("uses a school's own bands", () => {
    const bands = [
      { min: 75, grade: "Distinction" },
      { min: 0, grade: "Fail", fail: true },
    ];
    expect(gradeForPercentage(80, bands)).toBe("Distinction");
    expect(isPassingGrade("Fail", bands)).toBe(false);
  });

  it("ignores a stored scale that doesn't cover 0%", () => {
    expect(parseGradeBands([{ min: 50, grade: "P" }])).toBeNull();
    expect(parseGradeBands([{ min: 0, grade: "F", fail: true }, { min: 50, grade: "P" }])).toEqual([{ min: 50, grade: "P" }, { min: 0, grade: "F", fail: true }]);
  });
});
