import "server-only";

import { prisma } from "@/lib/db";
import type { FeeItemStatus, FeePaymentMode, FeeValueType, Prisma } from "@prisma/client";

type MoneyLike = Prisma.Decimal | number | string;

type MoneyItem = {
  amount: MoneyLike;
  concessionAmount: MoneyLike;
  lateFeeAmount: MoneyLike;
  paidAmount: MoneyLike;
};

/**
 * Rupees → whole paise. Compare money in paise: summed floats drift (0.1 + 0.2
 * > 0.3), which would reject a refund of exactly the remaining balance.
 */
export function toPaise(amount: MoneyLike): number {
  return Math.round(Number(amount) * 100);
}

/** The amount actually owed on a fee item once concessions and late fees are applied. */
export function payableAmount(item: MoneyItem): number {
  return Number(item.amount) - Number(item.concessionAmount) + Number(item.lateFeeAmount);
}

/** Remaining balance on a fee item (never negative). */
export function outstandingAmount(item: MoneyItem): number {
  return Math.max(0, toPaise(payableAmount(item)) - toPaise(item.paidAmount)) / 100;
}

/**
 * Status derived purely from paid-vs-payable. Deliberately never returns
 * OVERDUE or WAIVED — those are stamped explicitly by applyLateFees() / a
 * manual waive, and a payment allocation should not silently clear an
 * OVERDUE flag's late fee (it already recomputes status this way per the
 * spec: PENDING/PARTIAL/PAID).
 */
export function computeItemStatus(paidAmount: number, payable: number): FeeItemStatus {
  const paid = toPaise(paidAmount);
  const due = toPaise(payable);
  if (due <= 0 || paid >= due) return "PAID";
  if (paid > 0) return "PARTIAL";
  return "PENDING";
}

/** Resolves a concession's configured value against an item's base amount into a flat rupee amount. */
export function resolveConcessionAmount(itemBaseAmount: number, valueType: FeeValueType, value: number): number {
  const raw = valueType === "PERCENTAGE" ? (itemBaseAmount * value) / 100 : value;
  return Math.min(Math.max(0, raw), itemBaseAmount);
}

/** Resolves a late fee rule's configured value against an item's base amount. Not clamped — a penalty may exceed the base fee. */
export function resolveLateFeeAmount(itemBaseAmount: number, valueType: FeeValueType, value: number): number {
  return valueType === "PERCENTAGE" ? (itemBaseAmount * value) / 100 : value;
}

/**
 * Recomputes an item's status after a concession is granted/revoked. Unlike
 * computeItemStatus() (used for payment allocation, which only ever settles
 * on PENDING/PARTIAL/PAID per spec), this preserves an existing OVERDUE or
 * WAIVED flag rather than silently clearing it when the item is still not
 * fully paid off — only a full payoff forces PAID.
 */
export function deriveStatusAfterAdjustment(
  currentStatus: FeeItemStatus,
  paidAmount: number,
  payable: number
): FeeItemStatus {
  if (toPaise(payable) <= toPaise(paidAmount)) return "PAID";
  if (currentStatus === "OVERDUE" || currentStatus === "WAIVED") return currentStatus;
  return computeItemStatus(paidAmount, payable);
}

export type AllocationTarget = {
  id: string;
  dueDate: Date;
  amount: MoneyLike;
  concessionAmount: MoneyLike;
  lateFeeAmount: MoneyLike;
  paidAmount: MoneyLike;
  status: FeeItemStatus;
};

export type AllocationResult = {
  feeItemId: string;
  amount: number;
  newPaidAmount: number;
  newStatus: FeeItemStatus;
};

/**
 * Allocates an incoming payment across a student's outstanding fee items,
 * oldest due date first. Items already PAID or WAIVED are skipped. Any
 * amount left over once every outstanding item is fully covered (an
 * overpayment / advance) is simply not allocated — the caller still records
 * the full payment amount, it just isn't tied to a specific item.
 */
export function allocatePayment(items: AllocationTarget[], amount: number): AllocationResult[] {
  const sorted = [...items]
    .filter((item) => item.status !== "PAID" && item.status !== "WAIVED")
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  // Work in whole paise so settling an item exactly never leaves a residue.
  let remaining = toPaise(amount);
  const results: AllocationResult[] = [];

  for (const item of sorted) {
    if (remaining <= 0) break;
    const payable = toPaise(payableAmount(item));
    const paid = toPaise(item.paidAmount);
    const outstanding = payable - paid;
    if (outstanding <= 0) continue;

    const allocated = Math.min(remaining, outstanding);
    results.push({
      feeItemId: item.id,
      amount: allocated / 100,
      newPaidAmount: (paid + allocated) / 100,
      newStatus: computeItemStatus((paid + allocated) / 100, payable / 100),
    });
    remaining -= allocated;
  }

  return results;
}

export type StudentFeeSummary = {
  total: number;
  paid: number;
  pending: number;
  nextDueDate: Date | null;
};

/** Aggregates a student's fee items for one academic year into totals used by dashboards and the parent view. */
export async function computeStudentFeeSummary(
  schoolId: string,
  studentId: string,
  academicYearId: string
): Promise<StudentFeeSummary> {
  const items = await prisma.studentFeeItem.findMany({
    where: { schoolId, studentId, academicYearId },
  });

  let total = 0;
  let paid = 0;
  let nextDueDate: Date | null = null;

  for (const item of items) {
    const payable = payableAmount(item);
    total += payable;
    paid += Number(item.paidAmount);
    if (item.status !== "PAID" && item.status !== "WAIVED") {
      if (!nextDueDate || item.dueDate < nextDueDate) nextDueDate = item.dueDate;
    }
  }

  return { total, paid, pending: Math.max(0, total - paid), nextDueDate };
}

/**
 * Creates/refreshes StudentFeeItem rows for every active student in a fee
 * structure's class, for that structure's academic year. Idempotent: an
 * existing (studentId, sourceStructureItemId) pair is skipped rather than
 * duplicated, so re-running after adding a new installment only creates the
 * new items.
 */
export async function generateFeeItemsForStructure(
  schoolId: string,
  structureId: string
): Promise<{ created: number; skipped: number }> {
  const structure = await prisma.feeStructure.findFirst({
    where: { id: structureId, schoolId },
    include: { items: true },
  });
  if (!structure) throw new Error("Fee structure not found.");
  if (structure.items.length === 0) return { created: 0, skipped: 0 };

  const students = await prisma.student.findMany({
    where: { schoolId, classId: structure.classId, status: "ACTIVE" },
    select: { id: true },
  });
  if (students.length === 0) return { created: 0, skipped: 0 };

  const existing = await prisma.studentFeeItem.findMany({
    where: {
      schoolId,
      academicYearId: structure.academicYearId,
      studentId: { in: students.map((s) => s.id) },
      sourceStructureItemId: { in: structure.items.map((item) => item.id) },
    },
    select: { studentId: true, sourceStructureItemId: true },
  });
  const existingKeys = new Set(existing.map((e) => `${e.studentId}:${e.sourceStructureItemId}`));

  const toCreate: Prisma.StudentFeeItemCreateManyInput[] = [];
  for (const student of students) {
    for (const item of structure.items) {
      if (existingKeys.has(`${student.id}:${item.id}`)) continue;
      toCreate.push({
        schoolId,
        studentId: student.id,
        academicYearId: structure.academicYearId,
        feeCategoryId: item.feeCategoryId,
        sourceStructureItemId: item.id,
        installmentLabel: item.installmentLabel,
        amount: item.amount,
        dueDate: item.dueDate,
      });
    }
  }

  const totalPossible = students.length * structure.items.length;
  if (toCreate.length === 0) return { created: 0, skipped: totalPossible };

  await prisma.studentFeeItem.createMany({ data: toCreate });
  return { created: toCreate.length, skipped: totalPossible - toCreate.length };
}

/**
 * Creates a payment inside an open transaction, allocates it across the
 * student's outstanding items (oldest due date first) and issues the next
 * sequential receipt. Shared by manual collection and bulk import so both
 * produce identical ledgers and receipt numbers.
 */
export async function createAllocatedPayment(
  tx: Prisma.TransactionClient,
  input: {
    schoolId: string;
    studentId: string;
    academicYearId: string;
    amount: number;
    paymentDate: Date;
    mode: FeePaymentMode;
    referenceNumber?: string | null;
    remarks?: string | null;
    receivedById: string;
    /** Set for online payments: which gateway order/payment this was. */
    gateway?: { provider: string; orderId: string; paymentId: string };
  }
) {
  const outstandingItems = await tx.studentFeeItem.findMany({
    where: {
      schoolId: input.schoolId,
      studentId: input.studentId,
      academicYearId: input.academicYearId,
      status: { in: ["PENDING", "PARTIAL", "OVERDUE"] },
    },
  });
  const allocations = allocatePayment(outstandingItems, input.amount);

  const payment = await tx.feePayment.create({
    data: {
      schoolId: input.schoolId,
      studentId: input.studentId,
      academicYearId: input.academicYearId,
      amount: input.amount,
      paymentDate: input.paymentDate,
      mode: input.mode,
      referenceNumber: input.referenceNumber || null,
      remarks: input.remarks || null,
      receivedById: input.receivedById,
      ...(input.gateway ? { gatewayProvider: input.gateway.provider, gatewayOrderId: input.gateway.orderId, gatewayPaymentId: input.gateway.paymentId } : {}),
    },
  });

  for (const allocation of allocations) {
    await tx.feePaymentAllocation.create({
      data: { paymentId: payment.id, feeItemId: allocation.feeItemId, amount: allocation.amount },
    });
    await tx.studentFeeItem.update({
      where: { id: allocation.feeItemId },
      data: { paidAmount: allocation.newPaidAmount, status: allocation.newStatus },
    });
  }

  const receiptCount = await tx.feeReceipt.count({ where: { schoolId: input.schoolId } });
  const receiptNumber = `RCPT-${input.paymentDate.getFullYear()}-${String(receiptCount + 1).padStart(6, "0")}`;
  const receipt = await tx.feeReceipt.create({ data: { schoolId: input.schoolId, paymentId: payment.id, receiptNumber } });

  return { payment, receipt };
}

export type FeeLedgerFilters = { q: string; classId: string; sectionId: string; dues: string };

export type FeeLedgerRow = {
  id: string;
  name: string;
  admissionNumber: string;
  className: string;
  photoUrl: string | null;
  payable: number;
  paid: number;
  outstanding: number;
  overdue: boolean;
};

/** Reads the /fees ledger filters from URL params ("ALL" = unfiltered). */
export function parseFeeLedgerFilters(get: (key: string) => string | null | undefined): FeeLedgerFilters {
  return {
    q: (get("q") ?? "").trim(),
    classId: get("classId") || "ALL",
    sectionId: get("sectionId") || "ALL",
    dues: get("dues") || "ALL",
  };
}

/**
 * Every matching student's fee position for an academic year, largest balance
 * first. Covers active students plus anyone else with fee items that year;
 * waived items owe nothing. Shared by the /fees page and its export.
 */
export async function buildStudentFeeLedger(
  schoolId: string,
  academicYearId: string,
  { q, classId, sectionId, dues }: FeeLedgerFilters
): Promise<FeeLedgerRow[]> {
  // "Aarav Sharma" should match first + last name typed together.
  const [firstWord, ...restWords] = q.split(/\s+/);
  const nameMatch: Prisma.StudentWhereInput[] = [
    { firstName: { contains: q, mode: "insensitive" } },
    { lastName: { contains: q, mode: "insensitive" } },
    { admissionNumber: { contains: q, mode: "insensitive" } },
    ...(restWords.length
      ? [
          {
            firstName: { contains: firstWord, mode: "insensitive" as const },
            lastName: { contains: restWords.join(" "), mode: "insensitive" as const },
          },
        ]
      : []),
  ];

  const studentWhere: Prisma.StudentWhereInput = {
    schoolId,
    AND: [
      { OR: [{ status: "ACTIVE" }, { feeItems: { some: { academicYearId } } }] },
      ...(q ? [{ OR: nameMatch }] : []),
    ],
    ...(classId !== "ALL" ? { classId } : {}),
    ...(sectionId !== "ALL" ? { sectionId } : {}),
  };

  const [feeGroups, students] = await Promise.all([
    prisma.studentFeeItem.groupBy({
      by: ["studentId", "status"],
      where: { schoolId, academicYearId, student: studentWhere },
      _sum: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true },
    }),
    prisma.student.findMany({
      where: studentWhere,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        photoUrl: true,
        class: { select: { name: true } },
        section: { select: { name: true } },
      },
    }),
  ]);

  const balances = new Map<string, { payable: number; paid: number; overdue: boolean }>();
  for (const g of feeGroups) {
    const b = balances.get(g.studentId) ?? { payable: 0, paid: 0, overdue: false };
    if (g.status !== "WAIVED") {
      b.payable += Number(g._sum.amount ?? 0) - Number(g._sum.concessionAmount ?? 0) + Number(g._sum.lateFeeAmount ?? 0);
      b.paid += Number(g._sum.paidAmount ?? 0);
    }
    if (g.status === "OVERDUE") b.overdue = true;
    balances.set(g.studentId, b);
  }

  return students
    .map((s) => {
      const b = balances.get(s.id) ?? { payable: 0, paid: 0, overdue: false };
      return {
        id: s.id,
        name: `${s.firstName} ${s.lastName}`,
        admissionNumber: s.admissionNumber,
        className: `${s.class.name}-${s.section.name}`,
        photoUrl: s.photoUrl,
        ...b,
        outstanding: Math.max(0, b.payable - b.paid),
      };
    })
    .filter((r) => {
      if (dues === "DUE") return r.outstanding > 0;
      if (dues === "OVERDUE") return r.overdue && r.outstanding > 0;
      if (dues === "CLEAR") return r.payable > 0 && r.outstanding <= 0;
      return true;
    })
    // Largest balance first; alphabetical among equal balances (e.g. everyone paid up).
    .sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
}
