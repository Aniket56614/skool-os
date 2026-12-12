import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());

import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";
import { auditRows, diffFields, recordAudit } from "./audit";

const actor = sessionFor("ACCOUNTANT");

describe("diffFields", () => {
  it("keeps only the fields whose value changed", () => {
    const diff = diffFields(
      { id: "x", status: "PENDING", amount: 500, updatedAt: new Date("2026-01-01") },
      { id: "x", status: "PAID", amount: 500, updatedAt: new Date("2026-02-01") }
    );
    expect(diff).toEqual({ previousValue: { status: "PENDING" }, newValue: { status: "PAID" }, changed: true });
  });

  it("treats a Decimal from the database and the same number from a form as equal", () => {
    const diff = diffFields({ amount: new Prisma.Decimal("1500.00") }, { amount: 1500 });
    expect(diff.changed).toBe(false);
  });

  it("stores Decimals as numbers", () => {
    const diff = diffFields({ paidAmount: new Prisma.Decimal("100.50") }, { paidAmount: new Prisma.Decimal("600.50") });
    expect(diff.newValue).toEqual({ paidAmount: 600.5 });
  });

  it("records that a password changed without storing either hash", () => {
    const diff = diffFields({ passwordHash: "old-hash" }, { passwordHash: "new-hash" });
    expect(diff.previousValue).toEqual({ passwordHash: "[redacted]" });
    expect(diff.newValue).toEqual({ passwordHash: "[redacted]" });
  });

  it("ignores included relations", () => {
    const diff = diffFields(
      { name: "A", guardians: [{ id: "g1" }], class: { name: "5" } },
      { name: "B", guardians: [{ id: "g2" }], class: { name: "6" } }
    );
    expect(Object.keys(diff.newValue)).toEqual(["name"]);
  });
});

describe("auditRows", () => {
  it("stamps the actor, their school and any View As impersonator", () => {
    const [row] = auditRows(
      { ...actor, impersonatorId: "super-1" },
      { action: "CREATE", entityType: "FeeCategory", entityId: "c1", entityLabel: "Tuition", after: { name: "Tuition" } }
    );
    expect(row).toMatchObject({
      schoolId: "school-1",
      userId: "user-1",
      userName: "Test User",
      userRole: "ACCOUNTANT",
      impersonatorId: "super-1",
      action: "CREATE",
      entityType: "FeeCategory",
      entityId: "c1",
      entityLabel: "Tuition",
      newValue: { name: "Tuition" },
    });
    expect(row.previousValue).toBeUndefined();
  });

  it("drops an update that changed nothing", () => {
    expect(auditRows(actor, { action: "UPDATE", entityType: "Student", before: { status: "ACTIVE" }, after: { status: "ACTIVE" } })).toEqual([]);
  });

  it("keeps a described update that has no before/after", () => {
    expect(auditRows(actor, { action: "UPDATE", entityType: "User", description: "Password reset" })).toHaveLength(1);
  });

  it("keeps only the deleted record's values on DELETE", () => {
    const [row] = auditRows(actor, { action: "DELETE", entityType: "Holiday", before: { name: "Diwali" } });
    expect(row.previousValue).toEqual({ name: "Diwali" });
    expect(row.newValue).toBeUndefined();
  });
});

describe("recordAudit", () => {
  it("writes through the transaction client it is given", async () => {
    const tx = { auditLog: { createMany: vi.fn().mockResolvedValue({ count: 1 }) } };
    await recordAudit(actor, { action: "CREATE", entityType: "Exam", after: { name: "Mid-term" } }, tx);
    expect(tx.auditLog.createMany).toHaveBeenCalledTimes(1);
  });

  it("lets a failure inside a transaction propagate so the change rolls back", async () => {
    const tx = { auditLog: { createMany: vi.fn().mockRejectedValue(new Error("db down")) } };
    await expect(recordAudit(actor, { action: "CREATE", entityType: "Exam" }, tx)).rejects.toThrow("db down");
  });

  it("logs rather than throws when a write outside a transaction fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    actionEnv.db.prisma.auditLog.createMany.mockRejectedValue(new Error("db down"));
    await expect(recordAudit(actor, { action: "CREATE", entityType: "Exam" })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("skips the write entirely when nothing changed", async () => {
    actionEnv.db.reset();
    await recordAudit(actor, { action: "UPDATE", entityType: "Exam", before: { name: "A" }, after: { name: "A" } });
    expect(actionEnv.db.prisma.auditLog.createMany).not.toHaveBeenCalled();
  });
});
