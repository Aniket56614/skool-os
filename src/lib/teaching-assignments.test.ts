import { describe, expect, it } from "vitest";
import { canTeach, sectionsFor } from "./teaching-assignments";

const a = { classSectionIds: ["sec-own"], pairs: [["sec-1", "maths"], ["sec-2", "science"]] as [string, string][] };

describe("teaching assignments", () => {
  it("lets a class teacher set any subject in their own section", () => {
    expect(canTeach(a, "sec-own", "art")).toBe(true);
  });

  it("only allows timetabled section + subject pairs elsewhere", () => {
    expect(canTeach(a, "sec-1", "maths")).toBe(true);
    expect(canTeach(a, "sec-1", "science")).toBe(false);
    expect(canTeach(a, "sec-9", "maths")).toBe(false);
  });

  it("narrows sections to the chosen subject", () => {
    expect([...sectionsFor(a, "maths")].sort()).toEqual(["sec-1", "sec-own"]);
    expect([...sectionsFor(a)].sort()).toEqual(["sec-1", "sec-2", "sec-own"]);
  });
});
