import { describe, expect, it } from "vitest";
import { addDays, availableCopies, classesLabel, matchClasses, overdueDays, suggestedFine } from "./library";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("library rules", () => {
  it("counts whole days late, never negative", () => {
    expect(overdueDays(d("2026-10-10"), d("2026-10-13"))).toBe(3);
    expect(overdueDays(d("2026-10-10"), new Date("2026-10-10T18:30:00Z"))).toBe(0);
    expect(overdueDays(d("2026-10-15"), d("2026-10-11"))).toBe(0);
  });

  it("charges the per-day fine only for late days", () => {
    expect(suggestedFine(d("2026-10-10"), 2.5, d("2026-10-14"))).toBe(10);
    expect(suggestedFine(d("2026-10-10"), 0, d("2026-10-20"))).toBe(0);
    expect(suggestedFine(d("2026-10-20"), 5, d("2026-10-10"))).toBe(0);
  });

  it("adds loan days to a UTC calendar day", () => {
    expect(addDays(new Date("2026-10-11T22:00:00Z"), 14)).toEqual(d("2026-10-25"));
  });

  it("never reports negative availability", () => {
    expect(availableCopies(3, 1)).toBe(2);
    expect(availableCopies(1, 2)).toBe(0);
  });
});

describe("book classes", () => {
  it("reads naturally wherever a book's class is shown", () => {
    expect(classesLabel([])).toBe("All classes");
    expect(classesLabel([{ name: "Class 5", order: 4 }, { name: "Class 4", order: 3 }])).toBe("Class 4, 5");
    expect(classesLabel([{ name: "Nursery", order: 0 }, { name: "Class 1", order: 1 }])).toBe("Nursery, Class 1");
  });

  const classes = [
    { id: "n", name: "Nursery" },
    { id: "c4", name: "Class 4" },
    { id: "c10", name: "Class 10" },
  ];

  it("matches spreadsheet class names loosely", () => {
    expect(matchClasses("Class 4; class 10", classes)).toEqual({ ids: ["c4", "c10"], unknown: [] });
    expect(matchClasses("4, 10, nursery", classes)).toEqual({ ids: ["c4", "c10", "n"], unknown: [] });
    expect(matchClasses("Class 7", classes)).toEqual({ ids: [], unknown: ["Class 7"] });
  });

  it("treats blank or All as every class", () => {
    expect(matchClasses("", classes)).toEqual({ ids: [], unknown: [] });
    expect(matchClasses("All classes", classes)).toEqual({ ids: [], unknown: [] });
  });
});
