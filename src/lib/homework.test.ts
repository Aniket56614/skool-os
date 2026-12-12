import { describe, expect, it } from "vitest";
import { daysUntil, dueLabel, schoolTodayKey, submissionStatus } from "./homework";

const due = new Date("2026-10-14T00:00:00.000Z"); // a Postgres DATE

describe("homework due dates", () => {
  it("uses the school's calendar day, not UTC", () => {
    // 20:00 UTC on the 13th is already the 14th in IST.
    expect(schoolTodayKey("Asia/Kolkata", new Date("2026-10-13T20:00:00Z"))).toBe("2026-10-14");
    expect(daysUntil(due, "2026-10-14")).toBe(0);
    expect(daysUntil(due, "2026-10-12")).toBe(2);
    expect(daysUntil(due, "2026-10-16")).toBe(-2);
  });

  it("labels relative due dates", () => {
    expect(dueLabel(0)).toBe("Due today");
    expect(dueLabel(1)).toBe("Due tomorrow");
    expect(dueLabel(-1)).toBe("Was due yesterday");
    expect(dueLabel(-3)).toBe("Was due 3 days ago");
  });

  it("counts any time on the due day as on time", () => {
    expect(submissionStatus(null, due)).toBe("PENDING");
    expect(submissionStatus(new Date("2026-10-14T17:00:00Z"), due)).toBe("SUBMITTED"); // 22:30 IST on the 14th
    expect(submissionStatus(new Date("2026-10-14T19:00:00Z"), due)).toBe("LATE"); // 00:30 IST on the 15th
  });
});
