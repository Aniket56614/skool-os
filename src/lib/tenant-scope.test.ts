import { describe, expect, it } from "vitest";
import { CrossSchoolWriteError, TENANT_MODELS, scopeToSchool } from "./tenant-scope";

const SCHOOL = "school-1";

describe("TENANT_MODELS", () => {
  it("covers models with a required schoolId and leaves out platform-level ones", () => {
    for (const m of ["Student", "Section", "Staff", "FeePayment", "Task", "Homework"]) expect(TENANT_MODELS.has(m)).toBe(true);
    // Optional schoolId (null = platform row) or no schoolId at all.
    for (const m of ["User", "AuditLog", "EmailLog", "School", "PlatformSettings"]) expect(TENANT_MODELS.has(m)).toBe(false);
  });
});

describe("scopeToSchool", () => {
  it("ANDs the school onto a unique lookup, keeping the caller's where", () => {
    expect(scopeToSchool("Student", "findUnique", { where: { id: "stu-1" }, select: { id: true } }, SCHOOL)).toEqual({
      where: { id: "stu-1", AND: [{ schoolId: SCHOOL }] },
      select: { id: true },
    });
  });

  it("keeps an existing AND, whether a list or a single filter", () => {
    expect(scopeToSchool("Student", "findMany", { where: { AND: [{ status: "ACTIVE" }] } }, SCHOOL)).toEqual({
      where: { AND: [{ status: "ACTIVE" }, { schoolId: SCHOOL }] },
    });
    expect(scopeToSchool("Student", "count", { where: { AND: { status: "ACTIVE" } } }, SCHOOL)).toEqual({
      where: { AND: [{ status: "ACTIVE" }, { schoolId: SCHOOL }] },
    });
  });

  it("can't be widened by asking for another school: both filters must match", () => {
    const scoped = scopeToSchool("Student", "findFirst", { where: { schoolId: "school-2" } }, SCHOOL);
    expect(scoped?.where).toEqual({ schoolId: "school-2", AND: [{ schoolId: SCHOOL }] });
  });

  it("scopes calls with no args at all", () => {
    expect(scopeToSchool("Student", "findMany", undefined, SCHOOL)).toEqual({ where: { AND: [{ schoolId: SCHOOL }] } });
  });

  it("scopes updates and deletes, so another school's row is simply not found", () => {
    for (const op of ["update", "updateMany", "delete", "deleteMany", "upsert", "aggregate", "groupBy"]) {
      expect(scopeToSchool("Section", op, { where: { id: "sec-9" }, data: {} }, SCHOOL)?.where).toEqual({ id: "sec-9", AND: [{ schoolId: SCHOOL }] });
    }
  });

  it("allows creating in the user's own school", () => {
    expect(() => scopeToSchool("Task", "create", { data: { schoolId: SCHOOL, title: "x" } }, SCHOOL)).not.toThrow();
    expect(() => scopeToSchool("Task", "create", { data: { school: { connect: { id: SCHOOL } }, title: "x" } }, SCHOOL)).not.toThrow();
    expect(() => scopeToSchool("Task", "createMany", { data: [{ schoolId: SCHOOL }, { schoolId: SCHOOL }] }, SCHOOL)).not.toThrow();
  });

  it("refuses to create in, or move a row to, another school", () => {
    expect(() => scopeToSchool("Task", "create", { data: { schoolId: "school-2" } }, SCHOOL)).toThrow(CrossSchoolWriteError);
    expect(() => scopeToSchool("Task", "create", { data: { school: { connect: { id: "school-2" } } } }, SCHOOL)).toThrow(CrossSchoolWriteError);
    expect(() => scopeToSchool("Task", "createMany", { data: [{ schoolId: SCHOOL }, { schoolId: "school-2" }] }, SCHOOL)).toThrow(CrossSchoolWriteError);
    expect(() => scopeToSchool("Task", "update", { where: { id: "t" }, data: { schoolId: { set: "school-2" } } }, SCHOOL)).toThrow(CrossSchoolWriteError);
    expect(() => scopeToSchool("Task", "upsert", { where: { id: "t" }, create: { schoolId: "school-2" }, update: {} }, SCHOOL)).toThrow(CrossSchoolWriteError);
  });

  it("leaves models that aren't per-school alone", () => {
    const args = { where: { email: "a@b.c" } };
    expect(scopeToSchool("User", "findUnique", args, SCHOOL)).toBe(args);
    expect(scopeToSchool(undefined, "findMany", args, SCHOOL)).toBe(args);
  });
});
