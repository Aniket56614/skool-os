import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, type FeeItemStatus } from "@prisma/client";
import type { createPrismaMock } from "../../test/prisma-mock";

const db = vi.hoisted(() => ({ current: null as ReturnType<typeof createPrismaMock> | null }));
vi.mock("@/lib/db", async () => {
  const { createPrismaMock } = await import("../../test/prisma-mock");
  db.current = createPrismaMock();
  return { prisma: db.current.prisma };
});

import {
  allocatePayment,
  computeItemStatus,
  computeStudentFeeSummary,
  createAllocatedPayment,
  deriveStatusAfterAdjustment,
  generateFeeItemsForStructure,
  outstandingAmount,
  payableAmount,
  resolveConcessionAmount,
  resolveLateFeeAmount,
  type AllocationTarget,
} from "./fees";

const prisma = () => db.current!.prisma;

function item(overrides: Partial<AllocationTarget> & { id: string; due: string }): AllocationTarget {
  const { due, ...rest } = overrides;
  return {
    dueDate: new Date(`${due}T00:00:00Z`),
    amount: 1000,
    concessionAmount: 0,
    lateFeeAmount: 0,
    paidAmount: 0,
    status: "PENDING",
    ...rest,
  };
}

beforeEach(() => db.current!.reset());

describe("payableAmount / outstandingAmount", () => {
  it("subtracts concessions and adds late fees", () => {
    expect(payableAmount({ amount: 10000, concessionAmount: 1000, lateFeeAmount: 500, paidAmount: 0 })).toBe(9500);
  });

  it("accepts Prisma Decimals and strings as stored in the database", () => {
    const money = {
      amount: new Prisma.Decimal("12500.50"),
      concessionAmount: new Prisma.Decimal("500.25"),
      lateFeeAmount: "100",
      paidAmount: new Prisma.Decimal("2000"),
    };
    expect(payableAmount(money)).toBeCloseTo(12100.25, 2);
    expect(outstandingAmount(money)).toBeCloseTo(10100.25, 2);
  });

  it("reports a fully paid paise-level item as settled, not a tiny float balance", () => {
    expect(outstandingAmount({ amount: 12.99, concessionAmount: 0, lateFeeAmount: 0, paidAmount: 12.989999999999998 })).toBe(0);
    expect(outstandingAmount({ amount: 12.99, concessionAmount: 8.18, lateFeeAmount: 0, paidAmount: 4.81 })).toBe(0);
  });

  it("never reports a negative balance when a student has overpaid", () => {
    expect(outstandingAmount({ amount: 1000, concessionAmount: 0, lateFeeAmount: 0, paidAmount: 1500 })).toBe(0);
  });
});

describe("computeItemStatus", () => {
  it.each<[number, number, FeeItemStatus]>([
    [0, 1000, "PENDING"],
    [1, 1000, "PARTIAL"],
    [999.99, 1000, "PARTIAL"],
    [1000, 1000, "PAID"],
    [1200, 1000, "PAID"],
    [0, 0, "PAID"], // fully covered by a concession
  ])("paid %s of %s → %s", (paid, payable, expected) => {
    expect(computeItemStatus(paid, payable)).toBe(expected);
  });
});

describe("resolveConcessionAmount", () => {
  it("applies a percentage of the base amount", () => {
    expect(resolveConcessionAmount(5000, "PERCENTAGE", 10)).toBe(500);
  });

  it("applies a flat amount", () => {
    expect(resolveConcessionAmount(5000, "FLAT", 750)).toBe(750);
  });

  it("never discounts more than the fee itself", () => {
    expect(resolveConcessionAmount(5000, "FLAT", 6000)).toBe(5000);
    expect(resolveConcessionAmount(5000, "PERCENTAGE", 150)).toBe(5000);
  });

  it("never produces a negative concession", () => {
    expect(resolveConcessionAmount(5000, "FLAT", -100)).toBe(0);
  });
});

describe("resolveLateFeeAmount", () => {
  it("applies a percentage or flat penalty", () => {
    expect(resolveLateFeeAmount(5000, "PERCENTAGE", 5)).toBe(250);
    expect(resolveLateFeeAmount(5000, "FLAT", 200)).toBe(200);
  });

  it("is not capped at the base fee", () => {
    expect(resolveLateFeeAmount(500, "FLAT", 1000)).toBe(1000);
  });
});

describe("deriveStatusAfterAdjustment", () => {
  it("keeps an OVERDUE flag while the item is still unpaid", () => {
    expect(deriveStatusAfterAdjustment("OVERDUE", 0, 900)).toBe("OVERDUE");
    expect(deriveStatusAfterAdjustment("OVERDUE", 300, 900)).toBe("OVERDUE");
  });

  it("keeps a WAIVED flag while the item is still unpaid", () => {
    expect(deriveStatusAfterAdjustment("WAIVED", 0, 900)).toBe("WAIVED");
  });

  it("marks an item PAID once a concession brings payable down to what was paid", () => {
    expect(deriveStatusAfterAdjustment("OVERDUE", 900, 900)).toBe("PAID");
    expect(deriveStatusAfterAdjustment("PARTIAL", 900, 800)).toBe("PAID");
  });

  it("marks PAID when a concession settles a paise-level balance exactly", () => {
    // 12.99 - 8.18 = 4.8100000000000005 in floating point.
    expect(deriveStatusAfterAdjustment("PARTIAL", 4.81, 12.99 - 8.18)).toBe("PAID");
  });

  it("re-opens a PAID item when a concession is revoked", () => {
    expect(deriveStatusAfterAdjustment("PAID", 900, 1000)).toBe("PARTIAL");
    expect(deriveStatusAfterAdjustment("PAID", 0, 1000)).toBe("PENDING");
  });
});

describe("allocatePayment", () => {
  it("settles the oldest due date first, whatever order the items arrive in", () => {
    const items = [item({ id: "mar", due: "2026-03-01" }), item({ id: "jan", due: "2026-01-01" }), item({ id: "feb", due: "2026-02-01" })];
    expect(allocatePayment(items, 1500)).toEqual([
      { feeItemId: "jan", amount: 1000, newPaidAmount: 1000, newStatus: "PAID" },
      { feeItemId: "feb", amount: 500, newPaidAmount: 500, newStatus: "PARTIAL" },
    ]);
  });

  it("skips PAID and WAIVED items", () => {
    const items = [
      item({ id: "paid", due: "2026-01-01", status: "PAID", paidAmount: 1000 }),
      item({ id: "waived", due: "2026-01-15", status: "WAIVED" }),
      item({ id: "open", due: "2026-02-01" }),
    ];
    expect(allocatePayment(items, 1000).map((a) => a.feeItemId)).toEqual(["open"]);
  });

  it("only allocates the remaining balance of a partly paid item", () => {
    const result = allocatePayment([item({ id: "a", due: "2026-01-01", paidAmount: 400, status: "PARTIAL" })], 1000);
    expect(result).toEqual([{ feeItemId: "a", amount: 600, newPaidAmount: 1000, newStatus: "PAID" }]);
  });

  it("uses the payable amount after concessions and late fees", () => {
    const result = allocatePayment(
      [item({ id: "a", due: "2026-01-01", amount: 1000, concessionAmount: 200, lateFeeAmount: 50, status: "OVERDUE" })],
      850
    );
    expect(result).toEqual([{ feeItemId: "a", amount: 850, newPaidAmount: 850, newStatus: "PAID" }]);
  });

  it("never allocates more than is owed (overpayment is left unallocated)", () => {
    const items = [item({ id: "a", due: "2026-01-01" }), item({ id: "b", due: "2026-02-01" })];
    const result = allocatePayment(items, 5000);
    expect(result.reduce((sum, a) => sum + a.amount, 0)).toBe(2000);
    expect(result.every((a) => a.newStatus === "PAID")).toBe(true);
  });

  it("allocates nothing for a zero payment", () => {
    expect(allocatePayment([item({ id: "a", due: "2026-01-01" })], 0)).toEqual([]);
  });

  it("settles paise-level installments exactly without leaving a rounding residue", () => {
    const items = ["a", "b", "c"].map((id, i) => item({ id, due: `2026-0${i + 1}-01`, amount: 333.33 }));
    expect(allocatePayment(items, 999.99).map((a) => a.newStatus)).toEqual(["PAID", "PAID", "PAID"]);
  });

  it("marks a part-paid item PAID when the exact balance is paid (no float residue)", () => {
    // 4.81 + 8.18 = 12.989999999999998 in floating point.
    const result = allocatePayment([item({ id: "a", due: "2026-01-01", amount: 12.99, paidAmount: 4.81, status: "PARTIAL" })], 8.18);
    expect(result).toEqual([{ feeItemId: "a", amount: 8.18, newPaidAmount: 12.99, newStatus: "PAID" }]);
  });

  it("does not mutate the caller's items", () => {
    const items = [item({ id: "b", due: "2026-02-01" }), item({ id: "a", due: "2026-01-01" })];
    const snapshot = structuredClone(items);
    allocatePayment(items, 1500);
    expect(items).toEqual(snapshot);
  });
});

describe("computeStudentFeeSummary", () => {
  it("totals payable and paid, and finds the next unpaid due date", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([
      item({ id: "a", due: "2026-01-01", status: "PAID", paidAmount: 1000 }),
      item({ id: "b", due: "2026-03-01", concessionAmount: 100 }),
      item({ id: "c", due: "2026-02-01", status: "WAIVED" }),
      item({ id: "d", due: "2026-02-15", lateFeeAmount: 50, paidAmount: 200, status: "OVERDUE" }),
    ]);

    const summary = await computeStudentFeeSummary("school-1", "student-1", "year-1");

    expect(summary.total).toBe(1000 + 900 + 1000 + 1050);
    expect(summary.paid).toBe(1200);
    expect(summary.pending).toBe(3950 - 1200);
    expect(summary.nextDueDate).toEqual(new Date("2026-02-15T00:00:00Z"));
    expect(prisma().studentFeeItem.findMany).toHaveBeenCalledWith({
      where: { schoolId: "school-1", studentId: "student-1", academicYearId: "year-1" },
    });
  });
});

describe("generateFeeItemsForStructure", () => {
  const structure = {
    id: "struct-1",
    classId: "class-1",
    academicYearId: "year-1",
    items: [
      { id: "si-1", feeCategoryId: "cat-1", installmentLabel: "Term 1", amount: 5000, dueDate: new Date("2026-04-10") },
      { id: "si-2", feeCategoryId: "cat-1", installmentLabel: "Term 2", amount: 5000, dueDate: new Date("2026-10-10") },
    ],
  };

  it("creates one item per active student per installment, skipping ones that already exist", async () => {
    prisma().feeStructure.findFirst.mockResolvedValue(structure);
    prisma().student.findMany.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
    prisma().studentFeeItem.findMany.mockResolvedValue([{ studentId: "s1", sourceStructureItemId: "si-1" }]);

    const result = await generateFeeItemsForStructure("school-1", "struct-1");

    expect(result).toEqual({ created: 3, skipped: 1 });
    const { data } = prisma().studentFeeItem.createMany.mock.calls[0][0];
    expect(data.map((d: { studentId: string; sourceStructureItemId: string }) => `${d.studentId}:${d.sourceStructureItemId}`)).toEqual([
      "s1:si-2",
      "s2:si-1",
      "s2:si-2",
    ]);
    expect(data[0]).toMatchObject({ schoolId: "school-1", academicYearId: "year-1", amount: 5000 });
    expect(prisma().student.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { schoolId: "school-1", classId: "class-1", status: "ACTIVE" } })
    );
  });

  it("is idempotent: re-running creates nothing", async () => {
    prisma().feeStructure.findFirst.mockResolvedValue(structure);
    prisma().student.findMany.mockResolvedValue([{ id: "s1" }]);
    prisma().studentFeeItem.findMany.mockResolvedValue([
      { studentId: "s1", sourceStructureItemId: "si-1" },
      { studentId: "s1", sourceStructureItemId: "si-2" },
    ]);

    expect(await generateFeeItemsForStructure("school-1", "struct-1")).toEqual({ created: 0, skipped: 2 });
    expect(prisma().studentFeeItem.createMany).not.toHaveBeenCalled();
  });

  it("refuses a structure from another school", async () => {
    prisma().feeStructure.findFirst.mockResolvedValue(null);
    await expect(generateFeeItemsForStructure("school-1", "struct-x")).rejects.toThrow("Fee structure not found.");
    expect(prisma().feeStructure.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "struct-x", schoolId: "school-1" } })
    );
  });
});

describe("createAllocatedPayment", () => {
  const input = {
    schoolId: "school-1",
    studentId: "student-1",
    academicYearId: "year-1",
    amount: 1500,
    paymentDate: new Date("2026-06-15T00:00:00Z"),
    mode: "UPI" as const,
    referenceNumber: "",
    remarks: undefined,
    receivedById: "user-1",
  };

  it("records the full payment, allocates it oldest-first and updates each item", async () => {
    const tx = prisma();
    tx.studentFeeItem.findMany.mockResolvedValue([item({ id: "feb", due: "2026-02-01" }), item({ id: "jan", due: "2026-01-01" })]);
    tx.feePayment.create.mockResolvedValue({ id: "pay-1" });
    tx.feeReceipt.count.mockResolvedValue(41);
    tx.feeReceipt.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "rcpt-1", ...data }));

    const { payment, receipt } = await createAllocatedPayment(tx, input);

    expect(payment.id).toBe("pay-1");
    expect(tx.feePayment.create.mock.calls[0][0].data).toMatchObject({ amount: 1500, mode: "UPI", referenceNumber: null, remarks: null });
    expect(tx.feePaymentAllocation.create.mock.calls.map((c: [{ data: object }]) => c[0].data)).toEqual([
      { paymentId: "pay-1", feeItemId: "jan", amount: 1000 },
      { paymentId: "pay-1", feeItemId: "feb", amount: 500 },
    ]);
    expect(tx.studentFeeItem.update.mock.calls.map((c: [object]) => c[0])).toEqual([
      { where: { id: "jan" }, data: { paidAmount: 1000, status: "PAID" } },
      { where: { id: "feb" }, data: { paidAmount: 500, status: "PARTIAL" } },
    ]);
    expect(receipt).toMatchObject({ schoolId: "school-1", paymentId: "pay-1", receiptNumber: "RCPT-2026-000042" });
  });

  it("only considers this student's open items for this school and year", async () => {
    const tx = prisma();
    tx.studentFeeItem.findMany.mockResolvedValue([]);
    tx.feePayment.create.mockResolvedValue({ id: "pay-1" });
    tx.feeReceipt.count.mockResolvedValue(0);

    await createAllocatedPayment(tx, input);

    expect(tx.studentFeeItem.findMany).toHaveBeenCalledWith({
      where: {
        schoolId: "school-1",
        studentId: "student-1",
        academicYearId: "year-1",
        status: { in: ["PENDING", "PARTIAL", "OVERDUE"] },
      },
    });
    expect(tx.feeReceipt.count).toHaveBeenCalledWith({ where: { schoolId: "school-1" } });
  });
});
