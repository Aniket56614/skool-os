import { describe, expect, it } from "vitest";
import { parsePastedMarks } from "./marks-paste";

const students = [
  { id: "a", name: "Asha Rao", rollNumber: "1", admissionNumber: "ADM-101" },
  { id: "b", name: "Vikram Shah", rollNumber: "2", admissionNumber: "ADM-102" },
  { id: "c", name: "Meera Iyer", rollNumber: "3", admissionNumber: "ADM-103" },
];

describe("parsePastedMarks", () => {
  it("applies a single column in list order, with AB and EX", () => {
    const r = parsePastedMarks("72\nAB\nex", students);
    expect(r.mode).toBe("ordered");
    expect(r.values).toEqual({ a: { status: "present", marks: "72" }, b: { status: "absent" }, c: { status: "exempt" } });
  });

  it("skips a header row", () => {
    expect(parsePastedMarks("Marks\n40\n50", students).values).toEqual({ a: { status: "present", marks: "40" }, b: { status: "present", marks: "50" } });
  });

  it("matches by roll number, admission number or name in any order", () => {
    const r = parsePastedMarks("Roll\tMarks\n3\t61\nADM-101\t88\nvikram  shah\tAB", students);
    expect(r.mode).toBe("keyed");
    expect(r.values).toEqual({ c: { status: "present", marks: "61" }, a: { status: "present", marks: "88" }, b: { status: "absent" } });
    expect(r.unmatched).toEqual([]);
  });

  it("reports rows it can't match", () => {
    const r = parsePastedMarks("1\t50\n9\t70", students);
    expect(r.values).toEqual({ a: { status: "present", marks: "50" } });
    expect(r.unmatched).toEqual(["9 70"]);
  });

  it("reads theory and practical for split papers", () => {
    expect(parsePastedMarks("1\t55\t25\n2\t40\t20", students, true).values).toEqual({
      a: { status: "present", marks: "55", practical: "25" },
      b: { status: "present", marks: "40", practical: "20" },
    });
    expect(parsePastedMarks("55\t25", students, true).values).toEqual({ a: { status: "present", marks: "55", practical: "25" } });
  });
});
