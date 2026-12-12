import { describe, expect, it } from "vitest";
import { canManageLab, timesOverlap } from "./labs";
import { canAccessRoute } from "./route-access";
import { roleCan } from "./rbac";

describe("canManageLab", () => {
  const physics = { inChargeId: "staff-physics" };

  it("lets leadership manage every lab", () => {
    expect(canManageLab({ role: "PRINCIPAL", staffId: null }, physics)).toBe(true);
    expect(canManageLab({ role: "SCHOOL_ADMIN", staffId: "x" }, { inChargeId: null })).toBe(true);
  });

  it("lets a lab assistant or teacher manage only the lab they are in charge of", () => {
    expect(canManageLab({ role: "LAB_ASSISTANT", staffId: "staff-physics" }, physics)).toBe(true);
    expect(canManageLab({ role: "LAB_ASSISTANT", staffId: "staff-bio" }, physics)).toBe(false);
    expect(canManageLab({ role: "TEACHER", staffId: "staff-physics" }, physics)).toBe(true);
    expect(canManageLab({ role: "TEACHER", staffId: "staff-other" }, physics)).toBe(false);
  });

  it("never matches a lab with no in-charge for an unprofiled user", () => {
    expect(canManageLab({ role: "LAB_ASSISTANT", staffId: null }, { inChargeId: null })).toBe(false);
  });

  it("gives the librarian no lab rights", () => {
    expect(canManageLab({ role: "LIBRARIAN", staffId: "staff-physics" }, physics)).toBe(false);
  });
});

describe("timesOverlap", () => {
  it("detects overlapping periods", () => {
    expect(timesOverlap("09:00", "10:00", "09:30", "10:30")).toBe(true);
    expect(timesOverlap("09:00", "12:00", "10:00", "11:00")).toBe(true);
  });

  it("allows back-to-back periods", () => {
    expect(timesOverlap("09:00", "10:00", "10:00", "11:00")).toBe(false);
    expect(timesOverlap("11:00", "12:00", "09:00", "10:00")).toBe(false);
  });
});

describe("library and lab role boundaries", () => {
  it("keeps the librarian inside the library", () => {
    expect(canAccessRoute("LIBRARIAN", "/library")).toBe(true);
    expect(canAccessRoute("LIBRARIAN", "/library/books")).toBe(true);
    for (const path of ["/labs", "/fees", "/transport", "/exams", "/attendance/students", "/staff"]) {
      expect(canAccessRoute("LIBRARIAN", path)).toBe(false);
    }
  });

  it("keeps the lab assistant inside the labs", () => {
    expect(canAccessRoute("LAB_ASSISTANT", "/labs")).toBe(true);
    expect(canAccessRoute("LAB_ASSISTANT", "/labs/abc")).toBe(true);
    for (const path of ["/library", "/fees", "/students", "/transport"]) {
      expect(canAccessRoute("LAB_ASSISTANT", path)).toBe(false);
    }
    expect(roleCan("LAB_ASSISTANT", "labs.manage")).toBe(false);
  });

  it("gives students and parents only their own loans", () => {
    for (const role of ["STUDENT", "PARENT"] as const) {
      expect(canAccessRoute(role, "/library")).toBe(true);
      expect(canAccessRoute(role, "/library/books")).toBe(false);
      expect(roleCan(role, "library.manage")).toBe(false);
    }
  });

  it("lets teachers view and book labs but not run the library", () => {
    expect(roleCan("TEACHER", "labs.book")).toBe(true);
    expect(roleCan("TEACHER", "labs.manage")).toBe(false);
    expect(roleCan("TEACHER", "library.manage")).toBe(false);
  });
});
