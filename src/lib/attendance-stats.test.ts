import { describe, expect, it } from "vitest";
import type { AttendanceStatus } from "@prisma/client";
import { computeAttendancePercentage, computeMonthlySummary, findFrequentAbsentees } from "./attendance-stats";

const records = (...statuses: AttendanceStatus[]) => statuses.map((status) => ({ status }));

describe("computeAttendancePercentage", () => {
  it("returns null when nothing has been marked", () => {
    expect(computeAttendancePercentage([])).toBeNull();
  });

  it("counts PRESENT and LATE as full days, HALF_DAY as half, ABSENT and LEAVE as zero", () => {
    expect(computeAttendancePercentage(records("PRESENT", "LATE", "HALF_DAY", "ABSENT"))).toBe(62.5);
    expect(computeAttendancePercentage(records("LEAVE", "PRESENT"))).toBe(50);
  });

  it("rounds to one decimal place", () => {
    expect(computeAttendancePercentage(records("PRESENT", "PRESENT", "ABSENT"))).toBe(66.7);
  });
});

describe("computeMonthlySummary", () => {
  it("counts each status", () => {
    const summary = computeMonthlySummary(records("PRESENT", "PRESENT", "ABSENT", "LEAVE"));
    expect(summary.counts).toEqual({ PRESENT: 2, ABSENT: 1, LATE: 0, HALF_DAY: 0, LEAVE: 1 });
    expect(summary.totalMarked).toBe(4);
    expect(summary.percentage).toBe(50);
  });
});

describe("findFrequentAbsentees", () => {
  const person = (id: string, ...statuses: AttendanceStatus[]) => ({ id, records: records(...statuses) });

  it("flags three or more absences, or attendance under 75%", () => {
    const flagged = findFrequentAbsentees([
      person("fine", "PRESENT", "PRESENT", "PRESENT", "ABSENT"),
      person("absent3", ...Array<AttendanceStatus>(20).fill("PRESENT"), "ABSENT", "ABSENT", "ABSENT"),
      person("lowPct", "PRESENT", "LEAVE", "LEAVE"),
      person("noRecords"),
    ]);
    expect(flagged.map((p) => [p.id, p.absenceCount, p.percentage])).toEqual([
      ["absent3", 3, 87],
      ["lowPct", 0, 33.3],
    ]);
  });

  it("does not flag exactly 75%", () => {
    expect(findFrequentAbsentees([person("edge", "PRESENT", "PRESENT", "PRESENT", "ABSENT")])).toEqual([]);
  });

  it("honours custom thresholds", () => {
    const flagged = findFrequentAbsentees([person("a", "ABSENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT")], {
      minAbsences: 1,
      minPercentage: 0,
    });
    expect(flagged).toHaveLength(1);
  });
});
