import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ notifyGuardiansOfStudents: vi.fn() }));

import {
  applyLateFees,
  completeFeeRefund,
  grantConcession,
  importFeePayments,
  importOpeningBalances,
  recordFeePayment,
  recordFeeRefund,
  rejectFeeRefund,
  revokeConcession,
} from "./fees";

const prisma = () => actionEnv.db.prisma;

beforeEach(() => {
  actionEnv.db.reset();
  actionEnv.session = sessionFor("ACCOUNTANT");
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

type RefundRow = { id: string; amount: number; status: "PENDING" | "COMPLETED" | "REJECTED" };

function paymentWithRefunds(amount: number, refunds: RefundRow[]) {
  return { id: "pay-1", schoolId: "school-1", studentId: "student-1", amount, refunds };
}

describe("recordFeeRefund", () => {
  const request = { paymentId: "pay-1", amount: 500, reason: "Duplicate payment" };

  it("records a pending refund within the refundable amount", async () => {
    prisma().feePayment.findFirst.mockResolvedValue(paymentWithRefunds(1000, []));
    prisma().feeRefund.create.mockResolvedValue({ id: "ref-1" });

    const result = await recordFeeRefund(request);

    expect(result).toEqual({ success: "Refund requested.", refundId: "ref-1" });
    expect(prisma().feeRefund.create).toHaveBeenCalledWith({
      data: { schoolId: "school-1", paymentId: "pay-1", amount: 500, reason: "Duplicate payment" },
    });
  });

  it("counts pending refunds so two requests cannot together exceed the payment", async () => {
    prisma().feePayment.findFirst.mockResolvedValue(paymentWithRefunds(1000, [{ id: "r1", amount: 600, status: "PENDING" }]));

    const result = await recordFeeRefund(request);

    expect(result.error).toMatch(/exceeds the amount still refundable/);
    expect(prisma().feeRefund.create).not.toHaveBeenCalled();
  });

  it("counts completed refunds and ignores rejected ones", async () => {
    prisma().feePayment.findFirst.mockResolvedValue(
      paymentWithRefunds(1000, [
        { id: "r1", amount: 500, status: "COMPLETED" },
        { id: "r2", amount: 900, status: "REJECTED" },
      ])
    );
    prisma().feeRefund.create.mockResolvedValue({ id: "ref-2" });

    expect(await recordFeeRefund(request)).toMatchObject({ success: "Refund requested." });
    expect(await recordFeeRefund({ ...request, amount: 500.01 })).toMatchObject({ error: expect.any(String) });
  });

  it("allows refunding exactly the remaining paise-level balance", async () => {
    prisma().feePayment.findFirst.mockResolvedValue(paymentWithRefunds(0.3, [{ id: "r1", amount: 0.1, status: "COMPLETED" }]));
    prisma().feeRefund.create.mockResolvedValue({ id: "ref-2" });

    expect(await recordFeeRefund({ ...request, amount: 0.2 })).toMatchObject({ success: "Refund requested." });
  });

  it("only looks up payments in the caller's school", async () => {
    prisma().feePayment.findFirst.mockResolvedValue(null);

    expect(await recordFeeRefund(request)).toEqual({ error: "Payment not found." });
    expect(prisma().feePayment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "pay-1", schoolId: "school-1" } })
    );
  });

  it.each(["TEACHER", "PARENT", "STUDENT"] as const)("is forbidden for a %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(recordFeeRefund(request)).rejects.toThrow("You do not have permission to do that.");
    expect(prisma().feeRefund.create).not.toHaveBeenCalled();
  });

  it("rejects invalid input before touching the database", async () => {
    expect(await recordFeeRefund({ ...request, amount: -5 })).toHaveProperty("error");
    expect(prisma().feePayment.findFirst).not.toHaveBeenCalled();
  });
});

describe("completeFeeRefund", () => {
  function pendingRefund(amount: number, paymentAmount: number, otherRefunds: RefundRow[] = []) {
    const self: RefundRow = { id: "ref-1", amount, status: "PENDING" };
    return {
      ...self,
      paymentId: "pay-1",
      payment: paymentWithRefunds(paymentAmount, [self, ...otherRefunds]),
    };
  }

  it("marks a payment PARTIALLY_REFUNDED when some of it is refunded", async () => {
    prisma().feeRefund.findFirst.mockResolvedValue(pendingRefund(400, 1000));
    prisma().feeRefund.update.mockResolvedValue({ id: "ref-1", amount: 400 });

    expect(await completeFeeRefund("ref-1")).toEqual({ success: "Refund marked as completed." });
    expect(prisma().feeRefund.update).toHaveBeenCalledWith({
      where: { id: "ref-1" },
      data: expect.objectContaining({ status: "COMPLETED", processedById: "user-1" }),
    });
    expect(prisma().feePayment.update).toHaveBeenCalledWith({ where: { id: "pay-1" }, data: { status: "PARTIALLY_REFUNDED" } });
  });

  it("marks a payment REFUNDED once completed refunds reach the full amount", async () => {
    prisma().feeRefund.findFirst.mockResolvedValue(pendingRefund(600, 1000, [{ id: "r0", amount: 400, status: "COMPLETED" }]));
    prisma().feeRefund.update.mockResolvedValue({ id: "ref-1", amount: 600 });

    await completeFeeRefund("ref-1");

    expect(prisma().feePayment.update).toHaveBeenCalledWith({ where: { id: "pay-1" }, data: { status: "REFUNDED" } });
  });

  it("marks a payment REFUNDED when paise-level refunds add up to the full amount", async () => {
    prisma().feeRefund.findFirst.mockResolvedValue(pendingRefund(0.2, 0.3, [{ id: "r0", amount: 0.1, status: "COMPLETED" }]));
    prisma().feeRefund.update.mockResolvedValue({ id: "ref-1", amount: 0.2 });

    expect(await completeFeeRefund("ref-1")).toEqual({ success: "Refund marked as completed." });
    expect(prisma().feePayment.update).toHaveBeenCalledWith({ where: { id: "pay-1" }, data: { status: "REFUNDED" } });
  });

  it("refuses to complete a refund that would exceed the payment", async () => {
    prisma().feeRefund.findFirst.mockResolvedValue(pendingRefund(700, 1000, [{ id: "r0", amount: 400, status: "COMPLETED" }]));

    expect((await completeFeeRefund("ref-1")).error).toMatch(/exceed the payment amount/);
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it.each(["COMPLETED", "REJECTED"] as const)("refuses to re-process a %s refund", async (status) => {
    prisma().feeRefund.findFirst.mockResolvedValue({ ...pendingRefund(100, 1000), status });

    expect(await completeFeeRefund("ref-1")).toEqual({ error: "This refund has already been processed." });
    expect(prisma().feePayment.update).not.toHaveBeenCalled();
  });
});

describe("rejectFeeRefund", () => {
  it("rejects a pending refund without touching the payment", async () => {
    prisma().feeRefund.findFirst.mockResolvedValue({ id: "ref-1", status: "PENDING", payment: { studentId: "student-1" } });

    expect(await rejectFeeRefund("ref-1")).toEqual({ success: "Refund rejected." });
    expect(prisma().feeRefund.update).toHaveBeenCalledWith({
      where: { id: "ref-1" },
      data: expect.objectContaining({ status: "REJECTED" }),
    });
    expect(prisma().feePayment.update).not.toHaveBeenCalled();
  });

  it("refuses to reject a refund that was already completed", async () => {
    prisma().feeRefund.findFirst.mockResolvedValue({ id: "ref-1", status: "COMPLETED", payment: { studentId: "student-1" } });
    expect(await rejectFeeRefund("ref-1")).toEqual({ error: "This refund has already been processed." });
    expect(prisma().feeRefund.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

describe("recordFeePayment", () => {
  const input = { studentId: "student-1", academicYearId: "year-1", amount: 1500, paymentDate: "2026-06-15T14:30:00Z", mode: "CASH" as const };

  it("records, allocates and receipts the payment in one transaction", async () => {
    prisma().student.findFirst.mockResolvedValue({ id: "student-1" });
    prisma().academicYear.findFirst.mockResolvedValue({ id: "year-1" });
    prisma().studentFeeItem.findMany.mockResolvedValue([
      { id: "jan", dueDate: new Date("2026-01-01"), amount: 1000, concessionAmount: 0, lateFeeAmount: 0, paidAmount: 0, status: "PENDING" },
      { id: "feb", dueDate: new Date("2026-02-01"), amount: 1000, concessionAmount: 0, lateFeeAmount: 0, paidAmount: 0, status: "PENDING" },
    ]);
    prisma().feePayment.create.mockResolvedValue({ id: "pay-1" });
    prisma().feeReceipt.count.mockResolvedValue(0);
    prisma().feeReceipt.create.mockResolvedValue({ id: "rcpt-1" });

    const result = await recordFeePayment(input);

    expect(result).toEqual({ success: "Payment recorded.", paymentId: "pay-1", receiptId: "rcpt-1" });
    expect(prisma().$transaction).toHaveBeenCalledTimes(1);
    expect(prisma().feePayment.create.mock.calls[0][0].data).toMatchObject({
      amount: 1500,
      paymentDate: new Date("2026-06-15T00:00:00Z"),
      receivedById: "user-1",
    });
    expect(prisma().studentFeeItem.update.mock.calls.map((c: [{ data: object }]) => c[0].data)).toEqual([
      { paidAmount: 1000, status: "PAID" },
      { paidAmount: 500, status: "PARTIAL" },
    ]);
  });

  it("records who collected the payment in the audit log", async () => {
    prisma().student.findFirst.mockResolvedValue({ id: "student-1", firstName: "Asha", lastName: "Rao" });
    prisma().academicYear.findFirst.mockResolvedValue({ id: "year-1" });
    prisma().studentFeeItem.findMany.mockResolvedValue([
      { id: "jan", dueDate: new Date("2026-01-01"), amount: 2000, concessionAmount: 0, lateFeeAmount: 0, paidAmount: 0, status: "PENDING" },
    ]);
    prisma().feePayment.create.mockResolvedValue({ id: "pay-1", amount: 1500 });
    prisma().feeReceipt.count.mockResolvedValue(0);
    prisma().feeReceipt.create.mockResolvedValue({ id: "rcpt-1", receiptNumber: "RCPT-2026-000001" });

    await recordFeePayment(input);

    expect(prisma().auditLog.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: "user-1",
          userRole: "ACCOUNTANT",
          action: "CREATE",
          entityType: "FeePayment",
          entityId: "pay-1",
          entityLabel: "RCPT-2026-000001 — Asha Rao",
          description: "Collected ₹1,500 by CASH",
        }),
      ],
    });
  });

  it("refuses a student from another school without writing anything", async () => {
    prisma().student.findFirst.mockResolvedValue(null);

    expect(await recordFeePayment(input)).toEqual({ error: "Student not found." });
    expect(prisma().student.findFirst).toHaveBeenCalledWith({ where: { id: "student-1", schoolId: "school-1" } });
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("rejects a zero amount", async () => {
    expect(await recordFeePayment({ ...input, amount: 0 })).toHaveProperty("error");
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("is forbidden for a teacher", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(recordFeePayment(input)).rejects.toThrow("permission");
  });
});

// ---------------------------------------------------------------------------
// Concessions
// ---------------------------------------------------------------------------

describe("grantConcession", () => {
  const baseItem = {
    id: "item-1",
    studentId: "student-1",
    amount: 10000,
    lateFeeAmount: 0,
    paidAmount: 0,
    status: "PENDING",
    concessions: [] as { concessionId: string; amount: number }[],
  };

  function setup(item: Partial<typeof baseItem>, concession: { valueType: "FLAT" | "PERCENTAGE"; value: number }) {
    prisma().studentFeeItem.findFirst.mockResolvedValue({ ...baseItem, ...item });
    prisma().feeConcession.findFirst.mockResolvedValue({ id: "conc-1", ...concession });
  }
  const itemUpdate = () => prisma().studentFeeItem.update.mock.calls[0][0];

  it("records a percentage concession and lowers the payable amount", async () => {
    setup({}, { valueType: "PERCENTAGE", value: 25 });

    expect(await grantConcession({ feeItemId: "item-1", concessionId: "conc-1" })).toEqual({ success: "Concession granted." });
    expect(prisma().studentFeeItemConcession.create.mock.calls[0][0].data).toMatchObject({ amount: 2500, grantedById: "user-1" });
    expect(itemUpdate()).toEqual({ where: { id: "item-1" }, data: { concessionAmount: 2500, status: "PENDING" } });
  });

  it("caps stacked concessions at the fee amount", async () => {
    setup({ concessions: [{ concessionId: "other", amount: 8000 }] }, { valueType: "FLAT", value: 5000 });

    await grantConcession({ feeItemId: "item-1", concessionId: "conc-1" });

    expect(itemUpdate().data).toEqual({ concessionAmount: 10000, status: "PAID" });
  });

  it("marks the item PAID when the concession covers the unpaid balance", async () => {
    setup({ paidAmount: 7000, status: "PARTIAL" }, { valueType: "FLAT", value: 3000 });
    await grantConcession({ feeItemId: "item-1", concessionId: "conc-1" });
    expect(itemUpdate().data.status).toBe("PAID");
  });

  it("keeps an item OVERDUE if a balance remains", async () => {
    setup({ status: "OVERDUE", lateFeeAmount: 500 }, { valueType: "FLAT", value: 1000 });
    await grantConcession({ feeItemId: "item-1", concessionId: "conc-1" });
    expect(itemUpdate().data).toEqual({ concessionAmount: 1000, status: "OVERDUE" });
  });

  it("refuses to grant the same concession twice on one item", async () => {
    setup({ concessions: [{ concessionId: "conc-1", amount: 1000 }] }, { valueType: "FLAT", value: 1000 });

    expect((await grantConcession({ feeItemId: "item-1", concessionId: "conc-1" })).error).toMatch(/already been granted/);
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("is forbidden for a teacher", async () => {
    actionEnv.session = sessionFor("TEACHER");
    await expect(grantConcession({ feeItemId: "item-1", concessionId: "conc-1" })).rejects.toThrow("permission");
  });
});

describe("revokeConcession", () => {
  it("removes the grant and re-opens a fee item it had settled", async () => {
    prisma().studentFeeItemConcession.findFirst.mockResolvedValue({
      id: "grant-1",
      feeItemId: "item-1",
      amount: 2000,
      concession: { name: "Sibling discount" },
      feeItem: {
        studentId: "student-1",
        installmentLabel: "Term 1",
        amount: 10000,
        lateFeeAmount: 0,
        paidAmount: 8000,
        status: "PAID",
        concessions: [
          { id: "grant-1", amount: 2000 },
          { id: "grant-2", amount: 500 },
        ],
      },
    });

    expect(await revokeConcession("grant-1")).toEqual({ success: "Concession revoked." });
    expect(prisma().studentFeeItemConcession.delete).toHaveBeenCalledWith({ where: { id: "grant-1" } });
    expect(prisma().studentFeeItem.update).toHaveBeenCalledWith({
      where: { id: "item-1" },
      data: { concessionAmount: 500, status: "PARTIAL" },
    });
  });
});

// ---------------------------------------------------------------------------
// Late fees
// ---------------------------------------------------------------------------

describe("applyLateFees", () => {
  const candidate = (id: string, dueDate: string, amount = 5000) => ({ id, dueDate: new Date(`${dueDate}T00:00:00Z`), amount });

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-09-27T09:00:00Z"), toFake: ["Date"] });
  });

  it("stamps a late fee and OVERDUE only on items past their grace period", async () => {
    prisma().lateFeeRule.findFirst.mockResolvedValue({ gracePeriodDays: 5, valueType: "PERCENTAGE", value: 2 });
    prisma().studentFeeItem.findMany.mockResolvedValue([
      candidate("well-past", "2026-09-01"),
      candidate("grace-ended-yesterday", "2026-09-21"),
      candidate("last-day-of-grace", "2026-09-22"),
      candidate("not-due", "2026-10-10"),
    ]);

    const result = await applyLateFees();

    expect(result).toMatchObject({ affected: 2 });
    expect(prisma().studentFeeItem.update.mock.calls.map((c: [object]) => c[0])).toEqual([
      { where: { id: "well-past" }, data: { lateFeeAmount: 100, status: "OVERDUE" } },
      { where: { id: "grace-ended-yesterday" }, data: { lateFeeAmount: 100, status: "OVERDUE" } },
    ]);
  });

  it("only considers unpaid items that do not already carry a late fee (idempotent)", async () => {
    prisma().lateFeeRule.findFirst.mockResolvedValue({ gracePeriodDays: 0, valueType: "FLAT", value: 100 });
    prisma().studentFeeItem.findMany.mockResolvedValue([]);

    await applyLateFees();

    expect(prisma().studentFeeItem.findMany).toHaveBeenCalledWith({
      where: { schoolId: "school-1", status: { in: ["PENDING", "PARTIAL"] }, lateFeeAmount: 0 },
    });
    expect(prisma().$transaction).not.toHaveBeenCalled();
  });

  it("does nothing without an active rule", async () => {
    prisma().lateFeeRule.findFirst.mockResolvedValue(null);
    expect(await applyLateFees()).toEqual({ error: "No active late fee rule is configured." });
    expect(prisma().studentFeeItem.findMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

describe("importFeePayments", () => {
  const currentYear = { id: "year-cur", name: "2026-27" };
  const pastYear = { id: "year-past", name: "2025-26" };
  const row = { row: 2, admissionNumber: "ADM001", amount: "1,000", paymentDate: "15-06-2026", mode: "upi" };

  beforeEach(() => {
    prisma().academicYear.findFirst.mockResolvedValue(currentYear);
    prisma().academicYear.findMany.mockResolvedValue([currentYear, pastYear]);
    prisma().student.findMany.mockResolvedValue([{ id: "student-1", admissionNumber: "ADM001" }]);
    prisma().feePayment.findFirst.mockResolvedValue(null);
    prisma().feePayment.create.mockResolvedValue({ id: "pay-1" });
    prisma().feeReceipt.count.mockResolvedValue(0);
    prisma().feeReceipt.create.mockResolvedValue({ id: "rcpt-1" });
    prisma().feeCategory.upsert.mockResolvedValue({ id: "cat-past" });
  });

  const openItem = { id: "item-1", dueDate: new Date("2026-04-01"), amount: 5000, concessionAmount: 0, lateFeeAmount: 0, paidAmount: 0, status: "PENDING" };

  it("imports a current-year payment against existing dues", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([openItem]);

    expect(await importFeePayments([row])).toEqual({ imported: 1, skipped: [] });
    expect(prisma().feePayment.create.mock.calls[0][0].data).toMatchObject({ amount: 1000, mode: "UPI", academicYearId: "year-cur" });
    expect(prisma().studentFeeItem.update).toHaveBeenCalledWith({ where: { id: "item-1" }, data: { paidAmount: 1000, status: "PARTIAL" } });
  });

  it("rejects a current-year payment larger than what the student owes", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([{ ...openItem, amount: 500 }]);

    const result = await importFeePayments([row]);

    expect(result.imported).toBe(0);
    expect(result.skipped[0].reason).toMatch(/more than the ₹500 due/);
    expect(prisma().feePayment.create).not.toHaveBeenCalled();
  });

  it("creates the missing fee for a past-year receipt so it settles fully", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([]);
    prisma().studentFeeItem.create.mockResolvedValue({});

    expect(await importFeePayments([{ ...row, academicYear: "2025-26" }])).toEqual({ imported: 1, skipped: [] });
    expect(prisma().studentFeeItem.create.mock.calls[0][0].data).toMatchObject({
      academicYearId: "year-past",
      feeCategoryId: "cat-past",
      amount: 1000,
    });
  });

  it("skips a row that was already imported", async () => {
    prisma().feePayment.findFirst.mockResolvedValue({ id: "existing" });

    const result = await importFeePayments([row]);

    expect(result).toEqual({ imported: 0, skipped: [{ row: 2, reason: "Already imported (same student, date, amount and mode)" }] });
    expect(prisma().feePayment.create).not.toHaveBeenCalled();
  });

  it("reports bad rows without stopping the rest", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([openItem]);

    const result = await importFeePayments([
      { ...row, row: 2, admissionNumber: "NOPE" },
      { ...row, row: 3, amount: "-5" },
      { ...row, row: 4, paymentDate: "31-02-2026" },
      { ...row, row: 5, mode: "barter" },
      { ...row, row: 6 },
    ]);

    expect(result.imported).toBe(1);
    expect(result.skipped.map((s) => s.row)).toEqual([2, 3, 4, 5]);
  });

  it("refuses a future-dated payment", async () => {
    const result = await importFeePayments([{ ...row, paymentDate: "01-01-2099" }]);
    expect(result.skipped[0].reason).toMatch(/future/);
  });
});

describe("importOpeningBalances", () => {
  beforeEach(() => {
    prisma().academicYear.findFirst.mockResolvedValue({ id: "year-cur" });
    prisma().student.findMany.mockResolvedValue([{ id: "student-1", admissionNumber: "ADM001" }]);
    prisma().feeCategory.findMany.mockResolvedValue([{ id: "cat-prev", name: "Previous Dues" }]);
  });

  const row = { row: 2, admissionNumber: "adm001", amount: "2,500", dueDate: "01-04-2026" };

  it("creates a custom fee item for each carried-in balance", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([]);

    expect(await importOpeningBalances([row])).toEqual({ imported: 1, skipped: [] });
    expect(prisma().studentFeeItem.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        studentId: "student-1",
        feeCategoryId: "cat-prev",
        amount: 2500,
        installmentLabel: "Opening balance",
        isCustom: true,
        dueDate: new Date("2026-04-01T00:00:00Z"),
      }),
    ]);
  });

  it("does not double-charge when the same file is imported again", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([
      { studentId: "student-1", feeCategoryId: "cat-prev", installmentLabel: "Opening Balance", amount: "2500" },
    ]);

    const result = await importOpeningBalances([row]);

    expect(result.imported).toBe(0);
    expect(result.skipped[0].reason).toMatch(/Already imported/);
    expect(prisma().studentFeeItem.createMany).not.toHaveBeenCalled();
  });

  it("does not double-charge a duplicated row within one file", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([]);

    const result = await importOpeningBalances([row, { ...row, row: 3 }]);

    expect(result.imported).toBe(1);
    expect(result.skipped).toEqual([{ row: 3, reason: expect.stringMatching(/Already imported/) }]);
  });

  it("ignores blank amounts and rejects unknown named categories", async () => {
    prisma().studentFeeItem.findMany.mockResolvedValue([]);

    const result = await importOpeningBalances([
      { ...row, amount: "" },
      { ...row, row: 3, category: "Tution" },
    ]);

    expect(result.imported).toBe(0);
    expect(result.skipped).toEqual([{ row: 3, reason: 'Fee category "Tution" not found' }]);
  });
});
