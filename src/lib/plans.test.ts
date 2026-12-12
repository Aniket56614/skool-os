import { describe, expect, it } from "vitest";
import { blockedByPlan, roleCan } from "@/lib/rbac";
import { effectiveModules, effectivePlan, modulesForPlan, planAllows, schoolLimits, type SchoolSubscription } from "@/lib/plans";

const school = (over: Partial<SchoolSubscription> = {}): SchoolSubscription => ({
  plan: "STANDARD",
  planExpiresAt: null,
  extraModules: [],
  disabledModules: [],
  ...over,
});
const NOW = new Date("2026-10-15T00:00:00Z");

describe("school plans", () => {
  it("leaves core modules on every plan", () => {
    expect(planAllows("BASIC", "students.manage")).toBe(true);
    expect(planAllows("BASIC", "fees.collect")).toBe(true);
    expect(planAllows("BASIC", "attendance.student.mark")).toBe(true);
  });

  it("unlocks modules plan by plan", () => {
    expect(planAllows("BASIC", "exams.view")).toBe(false);
    expect(planAllows("STANDARD", "exams.view")).toBe(true);
    expect(planAllows("STANDARD", "payroll.manage")).toBe(false);
    expect(planAllows("ADVANCED", "payroll.manage")).toBe(true);
  });

  it("each plan includes the plans below it", () => {
    expect(modulesForPlan("BASIC").length).toBeLessThan(modulesForPlan("STANDARD").length);
    expect(modulesForPlan("STANDARD").length).toBeLessThan(modulesForPlan("ADVANCED").length);
  });
});

describe("effective modules", () => {
  it("adds extras and removes disabled modules", () => {
    const modules = effectiveModules(school({ extraModules: ["payroll"], disabledModules: ["library"] }), NOW);
    expect(modules).toContain("payroll");
    expect(modules).toContain("exams");
    expect(modules).not.toContain("library");
    expect(modules).not.toContain("ai");
  });

  it("drops a lapsed plan, and its extras, to Basic", () => {
    const lapsed = school({ plan: "ADVANCED", planExpiresAt: new Date("2026-10-01"), extraModules: ["payroll"] });
    expect(effectivePlan(lapsed, NOW)).toBe("BASIC");
    expect(effectiveModules(lapsed, NOW)).toEqual([]);
  });

  it("keeps the plan until it expires", () => {
    expect(effectivePlan(school({ planExpiresAt: new Date("2026-11-01") }), NOW)).toBe("STANDARD");
  });

  it("uses plan default limits unless the school overrides them", () => {
    expect(schoolLimits(school({ plan: "BASIC" }), NOW)).toEqual({ students: 500, staff: 50, storageMb: 2048 });
    expect(schoolLimits(school({ plan: "BASIC", maxStudents: 800, maxStorageMb: 5000 }), NOW)).toMatchObject({ students: 800, storageMb: 5000 });
    expect(schoolLimits(school({ plan: "ADVANCED" }), NOW)).toEqual({ students: null, staff: null, storageMb: 51200 });
  });
});

describe("roleCan with a school's modules", () => {
  const basic = effectiveModules(school({ plan: "BASIC" }), NOW);
  const standard = effectiveModules(school(), NOW);

  it("does not restrict users without a school", () => {
    expect(roleCan({ role: "PRINCIPAL", modules: null }, "payroll.manage")).toBe(true);
    expect(roleCan("PRINCIPAL", "payroll.manage")).toBe(true);
  });

  it("never grants what the role lacks", () => {
    expect(roleCan({ role: "TEACHER", modules: effectiveModules(school({ plan: "ADVANCED" }), NOW) }, "payroll.manage")).toBe(false);
    expect(blockedByPlan({ role: "TEACHER", modules: basic }, "payroll.manage")).toBe(false);
  });

  it("limits a role to its school's modules", () => {
    expect(roleCan({ role: "PRINCIPAL", modules: basic }, "library.view")).toBe(false);
    expect(blockedByPlan({ role: "PRINCIPAL", modules: basic }, "library.view")).toBe(true);
    expect(roleCan({ role: "PRINCIPAL", modules: standard }, "library.view")).toBe(true);
    expect(roleCan({ role: "PRINCIPAL", modules: basic }, "students.manage")).toBe(true);
  });
});

describe("platform roles", () => {
  it("limits Super Admins to their platform role", () => {
    expect(roleCan({ role: "SUPER_ADMIN", platformRole: "SUPPORT" }, "platform.support")).toBe(true);
    expect(roleCan({ role: "SUPER_ADMIN", platformRole: "SUPPORT" }, "platform.billing")).toBe(false);
    expect(roleCan({ role: "SUPER_ADMIN", platformRole: "BILLING" }, "platform.editSchools")).toBe(false);
    expect(roleCan({ role: "SUPER_ADMIN", platformRole: null }, "platform.team")).toBe(true);
  });

  it("never gives school roles platform permissions", () => {
    expect(roleCan({ role: "SCHOOL_ADMIN", platformRole: "OWNER" }, "platform.manageSchools")).toBe(false);
  });
});
