import { describe, expect, it } from "vitest";
import { countWorkingDays, listWorkingDates } from "./working-days";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const MON_TO_SAT = [1, 2, 3, 4, 5, 6];

describe("countWorkingDays", () => {
  it("counts both ends inclusively and skips non-working weekdays", () => {
    // Mon 2026-09-21 .. Sun 2026-09-27
    expect(countWorkingDays(d("2026-09-21"), d("2026-09-27"), MON_TO_SAT)).toBe(6);
    expect(countWorkingDays(d("2026-09-21"), d("2026-09-27"), [1, 2, 3, 4, 5])).toBe(5);
  });

  it("excludes holidays", () => {
    expect(countWorkingDays(d("2026-09-21"), d("2026-09-27"), MON_TO_SAT, [d("2026-09-23")])).toBe(5);
  });

  it("counts a single working day", () => {
    expect(countWorkingDays(d("2026-09-21"), d("2026-09-21"), MON_TO_SAT)).toBe(1);
  });

  it("ignores the time of day on the inputs", () => {
    expect(countWorkingDays(new Date("2026-09-21T18:30:00Z"), new Date("2026-09-22T01:00:00Z"), MON_TO_SAT)).toBe(2);
  });

  it("returns 0 when the end is before the start", () => {
    expect(countWorkingDays(d("2026-09-25"), d("2026-09-21"), MON_TO_SAT)).toBe(0);
  });
});

describe("listWorkingDates", () => {
  it("lists each working date at UTC midnight, skipping off days and holidays", () => {
    // Fri 2026-09-25 .. Tue 2026-09-29, Sunday off, Monday a holiday
    const dates = listWorkingDates(d("2026-09-25"), d("2026-09-29"), MON_TO_SAT, [d("2026-09-28")]);
    expect(dates.map((x) => x.toISOString().slice(0, 10))).toEqual(["2026-09-25", "2026-09-26", "2026-09-29"]);
  });
});
