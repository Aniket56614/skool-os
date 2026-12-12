"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { notifyGuardiansOfStudents } from "@/lib/notifications";
import { revalidatePath } from "next/cache";
import {
  createAllocatedPayment,
  deriveStatusAfterAdjustment,
  outstandingAmount,
  generateFeeItemsForStructure,
  resolveConcessionAmount,
  resolveLateFeeAmount,
  toPaise,
} from "@/lib/fees";
import {
  addStructureItemSchema,
  customFeeItemSchema,
  feeCategorySchema,
  feeCategoryUpdateSchema,
  feeConcessionSchema,
  feeConcessionUpdateSchema,
  feeStructureNameSchema,
  feeStructureSchema,
  studentFeeItemEditSchema,
  grantConcessionSchema,
  lateFeeRuleSchema,
  lateFeeRuleUpdateSchema,
  recordPaymentSchema,
  recordRefundSchema,
  type AddStructureItemFormInput,
  type CustomFeeItemFormInput,
  type FeeCategoryInput,
  type FeeCategoryUpdateInput,
  type FeeConcessionUpdateInput,
  type LateFeeRuleUpdateInput,
  type StudentFeeItemEditInput,
  type FeeConcessionInput,
  type FeeStructureFormInput,
  type GrantConcessionInput,
  type LateFeeRuleInput,
  type RecordPaymentFormInput,
  type RecordRefundInput,
} from "@/lib/validations/fee";
import { parseAmount, parseImportDate, parsePaymentMode, todayUtc, type ImportResult, type ImportSkip } from "@/lib/import";
import type { Prisma } from "@prisma/client";
import { auditRows, personLabel, recordAudit, type AuditChange } from "@/lib/audit";
import type { ActionResult } from "./auth";

const FEES_SETUP_PATH = "/fees/setup";

// ---------------------------------------------------------------------------
// Fee categories
// ---------------------------------------------------------------------------

export async function createFeeCategory(input: FeeCategoryInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = feeCategorySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const exists = await prisma.feeCategory.findUnique({
    where: { schoolId_name: { schoolId: session.schoolId, name: parsed.data.name } },
  });
  if (exists) return { error: "A fee category with this name already exists." };

  const category = await prisma.feeCategory.create({
    data: { schoolId: session.schoolId, name: parsed.data.name, description: parsed.data.description || null },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "FeeCategory",
    entityId: category.id,
    entityLabel: category.name,
    after: category,
  });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Fee category added." };
}

export async function deleteFeeCategory(id: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const category = await prisma.feeCategory.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!category) return { error: "Fee category not found." };

  const [structureItemCount, feeItemCount] = await Promise.all([
    prisma.feeStructureItem.count({ where: { feeCategoryId: id } }),
    prisma.studentFeeItem.count({ where: { feeCategoryId: id } }),
  ]);
  if (structureItemCount > 0 || feeItemCount > 0) {
    return { error: "Cannot delete: this category is used by existing fee structures or fee items." };
  }

  await prisma.feeCategory.delete({ where: { id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "FeeCategory",
    entityId: id,
    entityLabel: category.name,
    before: category,
  });
  revalidatePath(FEES_SETUP_PATH);
  return { success: "Fee category removed." };
}

/** Renames a category or retires it: an inactive category stays on existing fees but leaves the pickers. */
export async function updateFeeCategory(id: string, input: FeeCategoryUpdateInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = feeCategoryUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const category = await prisma.feeCategory.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!category) return { error: "Fee category not found." };
  const clash = await prisma.feeCategory.findFirst({ where: { schoolId: session.schoolId, name: parsed.data.name, id: { not: id } } });
  if (clash) return { error: "A fee category with this name already exists." };

  const updated = await prisma.feeCategory.update({
    where: { id },
    data: { name: parsed.data.name, description: parsed.data.description || null, isActive: parsed.data.isActive },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "FeeCategory", entityId: id, entityLabel: updated.name, before: category, after: updated });

  revalidatePath(FEES_SETUP_PATH);
  revalidatePath("/fees", "layout");
  return { success: "Fee category updated." };
}

// ---------------------------------------------------------------------------
// Fee concessions (discounts / scholarships)
// ---------------------------------------------------------------------------

export async function createFeeConcession(input: FeeConcessionInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = feeConcessionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const exists = await prisma.feeConcession.findUnique({
    where: { schoolId_name: { schoolId: session.schoolId, name: parsed.data.name } },
  });
  if (exists) return { error: "A concession with this name already exists." };

  const concession = await prisma.feeConcession.create({
    data: {
      schoolId: session.schoolId,
      name: parsed.data.name,
      type: parsed.data.type,
      valueType: parsed.data.valueType,
      value: parsed.data.value,
      description: parsed.data.description || null,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "FeeConcession",
    entityId: concession.id,
    entityLabel: concession.name,
    after: concession,
  });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Concession added." };
}

export async function deleteFeeConcession(id: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const concession = await prisma.feeConcession.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!concession) return { error: "Concession not found." };

  const inUse = await prisma.studentFeeItemConcession.count({ where: { concessionId: id } });
  if (inUse > 0) return { error: `Cannot delete: ${inUse} student fee item(s) already have this concession granted.` };

  await prisma.feeConcession.delete({ where: { id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "FeeConcession",
    entityId: id,
    entityLabel: concession.name,
    before: concession,
  });
  revalidatePath(FEES_SETUP_PATH);
  return { success: "Concession removed." };
}

/** Edits a concession. Amounts already granted to students keep the value they were granted at. */
export async function updateFeeConcession(id: string, input: FeeConcessionUpdateInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = feeConcessionUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const concession = await prisma.feeConcession.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!concession) return { error: "Concession not found." };
  const clash = await prisma.feeConcession.findFirst({ where: { schoolId: session.schoolId, name: parsed.data.name, id: { not: id } } });
  if (clash) return { error: "A concession with this name already exists." };

  const updated = await prisma.feeConcession.update({
    where: { id },
    data: {
      name: parsed.data.name,
      type: parsed.data.type,
      valueType: parsed.data.valueType,
      value: parsed.data.value,
      description: parsed.data.description || null,
      isActive: parsed.data.isActive,
    },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "FeeConcession", entityId: id, entityLabel: updated.name, before: concession, after: updated });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Concession updated." };
}

// ---------------------------------------------------------------------------
// Late fee rules
// ---------------------------------------------------------------------------

export async function createLateFeeRule(input: LateFeeRuleInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = lateFeeRuleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const rule = await prisma.lateFeeRule.create({
    data: {
      schoolId: session.schoolId,
      name: parsed.data.name,
      gracePeriodDays: parsed.data.gracePeriodDays,
      valueType: parsed.data.valueType,
      value: parsed.data.value,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "LateFeeRule",
    entityId: rule.id,
    entityLabel: rule.name,
    after: rule,
  });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Late fee rule added." };
}

export async function deleteLateFeeRule(id: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const rule = await prisma.lateFeeRule.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!rule) return { error: "Late fee rule not found." };

  await prisma.lateFeeRule.delete({ where: { id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "LateFeeRule",
    entityId: id,
    entityLabel: rule.name,
    before: rule,
  });
  revalidatePath(FEES_SETUP_PATH);
  return { success: "Late fee rule removed." };
}

/** Edits a late fee rule. Late fees already applied are not recalculated. */
export async function updateLateFeeRule(id: string, input: LateFeeRuleUpdateInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = lateFeeRuleUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const rule = await prisma.lateFeeRule.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!rule) return { error: "Late fee rule not found." };

  const updated = await prisma.lateFeeRule.update({
    where: { id },
    data: {
      name: parsed.data.name,
      gracePeriodDays: parsed.data.gracePeriodDays,
      valueType: parsed.data.valueType,
      value: parsed.data.value,
      isActive: parsed.data.isActive,
    },
  });
  await recordAudit(session, { action: "UPDATE", entityType: "LateFeeRule", entityId: id, entityLabel: updated.name, before: rule, after: updated });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Late fee rule updated." };
}

// ---------------------------------------------------------------------------
// Fee structures (class-wise, per academic year) & their installments
// ---------------------------------------------------------------------------

export async function createFeeStructure(input: FeeStructureFormInput): Promise<ActionResult & { structureId?: string }> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = feeStructureSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const [cls, year, categories] = await Promise.all([
    prisma.schoolClass.findFirst({ where: { id: data.classId, schoolId } }),
    prisma.academicYear.findFirst({ where: { id: data.academicYearId, schoolId } }),
    prisma.feeCategory.findMany({ where: { schoolId, id: { in: data.items.map((i) => i.feeCategoryId) } } }),
  ]);
  if (!cls) return { error: "Class not found." };
  if (!year) return { error: "Academic year not found." };
  if (categories.length !== new Set(data.items.map((i) => i.feeCategoryId)).size) {
    return { error: "One or more fee categories are invalid." };
  }

  const existing = await prisma.feeStructure.findUnique({
    where: { schoolId_academicYearId_classId: { schoolId, academicYearId: data.academicYearId, classId: data.classId } },
  });
  if (existing) return { error: "A fee structure already exists for this class and academic year." };

  const structure = await prisma.feeStructure.create({
    data: {
      schoolId,
      classId: data.classId,
      academicYearId: data.academicYearId,
      name: data.name,
      items: {
        create: data.items.map((item) => ({
          feeCategoryId: item.feeCategoryId,
          installmentLabel: item.installmentLabel,
          amount: item.amount,
          dueDate: item.dueDate,
        })),
      },
    },
  });
  const total = data.items.reduce((sum, item) => sum + item.amount, 0);
  await recordAudit(session, {
    action: "CREATE",
    entityType: "FeeStructure",
    entityId: structure.id,
    entityLabel: `${structure.name} (${cls.name}, ${year.name})`,
    after: structure,
    description: `${data.items.length} installment(s) totalling ₹${total.toLocaleString("en-IN")}`,
  });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Fee structure created.", structureId: structure.id };
}

export async function addFeeStructureItem(structureId: string, input: AddStructureItemFormInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = addStructureItemSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const structure = await prisma.feeStructure.findFirst({ where: { id: structureId, schoolId } });
  if (!structure) return { error: "Fee structure not found." };
  const category = await prisma.feeCategory.findFirst({ where: { id: data.feeCategoryId, schoolId } });
  if (!category) return { error: "Fee category not found." };

  const item = await prisma.feeStructureItem.create({
    data: {
      feeStructureId: structureId,
      feeCategoryId: data.feeCategoryId,
      installmentLabel: data.installmentLabel,
      amount: data.amount,
      dueDate: data.dueDate,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "FeeStructureItem",
    entityId: item.id,
    entityLabel: `${structure.name} — ${category.name} (${item.installmentLabel})`,
    after: item,
  });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Installment added." };
}

export async function renameFeeStructure(structureId: string, name: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = feeStructureNameSchema.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid name." };

  const structure = await prisma.feeStructure.findFirst({ where: { id: structureId, schoolId: session.schoolId } });
  if (!structure) return { error: "Fee structure not found." };
  if (structure.name === parsed.data) return { success: "Fee structure renamed." };

  const updated = await prisma.feeStructure.update({ where: { id: structureId }, data: { name: parsed.data } });
  await recordAudit(session, { action: "UPDATE", entityType: "FeeStructure", entityId: structureId, entityLabel: updated.name, before: structure, after: updated });

  revalidatePath(FEES_SETUP_PATH);
  return { success: "Fee structure renamed." };
}

/**
 * Edits an installment. Student fee items already generated from it follow the
 * change only while untouched (pending, nothing paid, no concession or late
 * fee); anything a payment or adjustment has touched keeps its amount.
 */
export async function updateFeeStructureItem(itemId: string, input: AddStructureItemFormInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = addStructureItemSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const item = await prisma.feeStructureItem.findFirst({ where: { id: itemId, feeStructure: { schoolId } }, include: { feeStructure: true } });
  if (!item) return { error: "Installment not found." };
  const category = await prisma.feeCategory.findFirst({ where: { id: data.feeCategoryId, schoolId } });
  if (!category) return { error: "Fee category not found." };

  const fields = { feeCategoryId: data.feeCategoryId, installmentLabel: data.installmentLabel, amount: data.amount, dueDate: data.dueDate };
  const [updated, followed] = await prisma.$transaction([
    prisma.feeStructureItem.update({ where: { id: itemId }, data: fields }),
    prisma.studentFeeItem.updateMany({
      where: { schoolId, sourceStructureItemId: itemId, status: "PENDING", paidAmount: 0, concessionAmount: 0, lateFeeAmount: 0 },
      data: fields,
    }),
  ]);
  const { feeStructure, ...before } = item;
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "FeeStructureItem",
    entityId: itemId,
    entityLabel: `${feeStructure.name} — ${category.name} (${updated.installmentLabel})`,
    before,
    after: updated,
    description: followed.count > 0 ? `Updated ${followed.count} unpaid student fee item(s) to match` : undefined,
  });

  revalidatePath(FEES_SETUP_PATH);
  revalidatePath("/fees", "layout");
  return { success: followed.count > 0 ? `Installment updated, along with ${followed.count} unpaid student fee item(s).` : "Installment updated." };
}

export async function deleteFeeStructureItem(itemId: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const item = await prisma.feeStructureItem.findFirst({
    where: { id: itemId, feeStructure: { schoolId } },
    include: { feeStructure: true },
  });
  if (!item) return { error: "Installment not found." };

  await prisma.feeStructureItem.delete({ where: { id: itemId } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "FeeStructureItem",
    entityId: itemId,
    entityLabel: `${item.feeStructure.name} — ${item.installmentLabel}`,
    before: item,
  });
  revalidatePath(FEES_SETUP_PATH);
  return { success: "Installment removed." };
}

export async function deleteFeeStructure(structureId: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const structure = await prisma.feeStructure.findFirst({ where: { id: structureId, schoolId } });
  if (!structure) return { error: "Fee structure not found." };

  await prisma.feeStructure.delete({ where: { id: structureId } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "FeeStructure",
    entityId: structureId,
    entityLabel: structure.name,
    before: structure,
  });
  revalidatePath(FEES_SETUP_PATH);
  return { success: "Fee structure removed." };
}

/** Generates/refreshes StudentFeeItem rows for every active student in a structure's class. Idempotent. */
export async function generateFeeItems(structureId: string): Promise<ActionResult & { created?: number }> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const structure = await prisma.feeStructure.findFirst({ where: { id: structureId, schoolId } });
  if (!structure) return { error: "Fee structure not found." };

  const result = await generateFeeItemsForStructure(schoolId, structureId);
  if (result.created > 0) {
    await recordAudit(session, {
      action: "CREATE",
      entityType: "StudentFeeItem",
      entityLabel: structure.name,
      description: `Generated ${result.created} student fee item(s) from fee structure "${structure.name}"`,
    });
  }

  revalidatePath(FEES_SETUP_PATH);
  revalidatePath("/fees");
  return { success: `Generated ${result.created} fee item(s) (${result.skipped} already existed).`, created: result.created };
}

// ---------------------------------------------------------------------------
// Student-specific (custom) fee items
// ---------------------------------------------------------------------------

export async function addCustomFeeItem(input: CustomFeeItemFormInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = customFeeItemSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const [student, year, category] = await Promise.all([
    prisma.student.findFirst({ where: { id: data.studentId, schoolId } }),
    prisma.academicYear.findFirst({ where: { id: data.academicYearId, schoolId } }),
    prisma.feeCategory.findFirst({ where: { id: data.feeCategoryId, schoolId } }),
  ]);
  if (!student) return { error: "Student not found." };
  if (!year) return { error: "Academic year not found." };
  if (!category) return { error: "Fee category not found." };

  const feeItem = await prisma.studentFeeItem.create({
    data: {
      schoolId,
      studentId: data.studentId,
      academicYearId: data.academicYearId,
      feeCategoryId: data.feeCategoryId,
      installmentLabel: data.installmentLabel,
      amount: data.amount,
      dueDate: data.dueDate,
      remarks: data.remarks || null,
      isCustom: true,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "StudentFeeItem",
    entityId: feeItem.id,
    entityLabel: `${personLabel(student)} — ${category.name} (${feeItem.installmentLabel})`,
    after: feeItem,
  });

  revalidatePath(`/fees/students/${data.studentId}`);
  return { success: "Fee item added." };
}

/**
 * A student's fee line can be corrected or removed only while no money has
 * been recorded against it: payments are allocated to lines, and changing a
 * paid line would make receipts disagree with the ledger (refund instead).
 */
async function findUnpaidFeeItem(schoolId: string, itemId: string) {
  const item = await prisma.studentFeeItem.findFirst({
    where: { id: itemId, schoolId },
    include: { student: true, feeCategory: true, _count: { select: { allocations: true } } },
  });
  if (!item) return { error: "Fee item not found." } as const;
  if (Number(item.paidAmount) > 0 || item._count.allocations > 0) {
    return { error: "Money has been recorded against this fee, so it can't be changed. Record a refund or grant a concession instead." } as const;
  }
  return { item } as const;
}

export async function updateStudentFeeItem(itemId: string, input: StudentFeeItemEditInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = studentFeeItemEditSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const found = await findUnpaidFeeItem(session.schoolId, itemId);
  if ("error" in found) return { error: found.error };
  const { item } = found;
  if (data.amount < Number(item.concessionAmount)) {
    return { error: `The amount can't be less than the ₹${Number(item.concessionAmount).toLocaleString("en-IN")} concession already granted on it.` };
  }

  const { student, feeCategory, _count, ...before } = item;
  const updated = await prisma.studentFeeItem.update({
    where: { id: itemId },
    data: {
      installmentLabel: data.installmentLabel,
      amount: data.amount,
      dueDate: data.dueDate,
      remarks: data.remarks || null,
      // A late fee already charged keeps the item overdue; otherwise the next late-fee run decides again.
      ...(Number(item.lateFeeAmount) > 0 ? {} : { status: "PENDING" as const }),
    },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "StudentFeeItem",
    entityId: itemId,
    entityLabel: `${personLabel(student)} — ${feeCategory.name} (${updated.installmentLabel})`,
    before,
    after: updated,
  });

  revalidatePath(`/fees/students/${item.studentId}`);
  return { success: "Fee item updated." };
}

export async function deleteStudentFeeItem(itemId: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const found = await findUnpaidFeeItem(session.schoolId, itemId);
  if ("error" in found) return { error: found.error };
  const { item } = found;

  // Concessions granted on the line go with it (cascade).
  await prisma.studentFeeItem.delete({ where: { id: itemId } });
  const { student, feeCategory, _count, ...before } = item;
  await recordAudit(session, {
    action: "DELETE",
    entityType: "StudentFeeItem",
    entityId: itemId,
    entityLabel: `${personLabel(student)} — ${feeCategory.name} (${item.installmentLabel})`,
    before,
  });

  revalidatePath(`/fees/students/${item.studentId}`);
  return {
    success: item.sourceStructureItemId
      ? "Fee item removed. Generating items from its fee structure again will add it back."
      : "Fee item removed.",
  };
}

// ---------------------------------------------------------------------------
// Concessions granted on a specific student's fee item
// ---------------------------------------------------------------------------

export async function grantConcession(input: GrantConcessionInput): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = grantConcessionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const [item, concession] = await Promise.all([
    prisma.studentFeeItem.findFirst({ where: { id: data.feeItemId, schoolId }, include: { concessions: true } }),
    prisma.feeConcession.findFirst({ where: { id: data.concessionId, schoolId } }),
  ]);
  if (!item) return { error: "Fee item not found." };
  if (!concession) return { error: "Concession not found." };
  if (item.concessions.some((c) => c.concessionId === data.concessionId)) {
    return { error: "This concession has already been granted on this fee item." };
  }

  const grantedAmount = resolveConcessionAmount(Number(item.amount), concession.valueType, Number(concession.value));
  const existingTotal = item.concessions.reduce((sum, c) => sum + Number(c.amount), 0);
  const newTotal = Math.min(Number(item.amount), existingTotal + grantedAmount);
  const payable = Number(item.amount) - newTotal + Number(item.lateFeeAmount);
  const newStatus = deriveStatusAfterAdjustment(item.status, Number(item.paidAmount), payable);

  await prisma.$transaction([
    prisma.studentFeeItemConcession.create({
      data: {
        schoolId,
        feeItemId: data.feeItemId,
        concessionId: data.concessionId,
        amount: grantedAmount,
        grantedById: session.userId,
        remarks: data.remarks || null,
      },
    }),
    prisma.studentFeeItem.update({ where: { id: data.feeItemId }, data: { concessionAmount: newTotal, status: newStatus } }),
    prisma.auditLog.createMany({
      data: auditRows(session, [
        {
          action: "CREATE",
          entityType: "StudentFeeItemConcession",
          entityLabel: `${concession.name} on ${item.installmentLabel}`,
          after: { feeItemId: data.feeItemId, concessionId: data.concessionId, amount: grantedAmount, remarks: data.remarks || null },
          description: `Granted concession "${concession.name}" of ₹${grantedAmount.toLocaleString("en-IN")}`,
        },
        {
          action: "UPDATE",
          entityType: "StudentFeeItem",
          entityId: item.id,
          entityLabel: item.installmentLabel,
          before: item,
          after: { ...item, concessionAmount: newTotal, status: newStatus },
        },
      ]),
    }),
  ]);

  revalidatePath(`/fees/students/${item.studentId}`);
  return { success: "Concession granted." };
}

export async function revokeConcession(grantId: string): Promise<ActionResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const grant = await prisma.studentFeeItemConcession.findFirst({
    where: { id: grantId, schoolId },
    include: { feeItem: { include: { concessions: true } }, concession: true },
  });
  if (!grant) return { error: "Concession grant not found." };

  const remaining = grant.feeItem.concessions.filter((c) => c.id !== grantId);
  const newTotal = remaining.reduce((sum, c) => sum + Number(c.amount), 0);
  const payable = Number(grant.feeItem.amount) - newTotal + Number(grant.feeItem.lateFeeAmount);
  const newStatus = deriveStatusAfterAdjustment(grant.feeItem.status, Number(grant.feeItem.paidAmount), payable);

  await prisma.$transaction([
    prisma.studentFeeItemConcession.delete({ where: { id: grantId } }),
    prisma.studentFeeItem.update({ where: { id: grant.feeItemId }, data: { concessionAmount: newTotal, status: newStatus } }),
    prisma.auditLog.createMany({
      data: auditRows(session, [
        {
          action: "DELETE",
          entityType: "StudentFeeItemConcession",
          entityId: grantId,
          entityLabel: `${grant.concession.name} on ${grant.feeItem.installmentLabel}`,
          before: grant,
          description: `Revoked concession "${grant.concession.name}" of ₹${Number(grant.amount).toLocaleString("en-IN")}`,
        },
        {
          action: "UPDATE",
          entityType: "StudentFeeItem",
          entityId: grant.feeItemId,
          entityLabel: grant.feeItem.installmentLabel,
          before: grant.feeItem,
          after: { ...grant.feeItem, concessionAmount: newTotal, status: newStatus },
        },
      ]),
    }),
  ]);

  revalidatePath(`/fees/students/${grant.feeItem.studentId}`);
  return { success: "Concession revoked." };
}

// ---------------------------------------------------------------------------
// Late fees
// ---------------------------------------------------------------------------

/** Scans unpaid/partial items past their grace period and stamps a late fee once (idempotent — skips items that already carry one). */
export async function applyLateFees(): Promise<ActionResult & { affected?: number }> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const rule = await prisma.lateFeeRule.findFirst({ where: { schoolId, isActive: true }, orderBy: { createdAt: "asc" } });
  if (!rule) return { error: "No active late fee rule is configured." };

  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

  const candidates = await prisma.studentFeeItem.findMany({
    where: { schoolId, status: { in: ["PENDING", "PARTIAL"] }, lateFeeAmount: 0 },
  });

  const updates = [];
  const changes: AuditChange[] = [];
  for (const item of candidates) {
    const graceDeadline = new Date(item.dueDate);
    graceDeadline.setUTCDate(graceDeadline.getUTCDate() + rule.gracePeriodDays);
    if (graceDeadline >= today) continue;

    const lateFee = resolveLateFeeAmount(Number(item.amount), rule.valueType, Number(rule.value));
    updates.push(
      prisma.studentFeeItem.update({ where: { id: item.id }, data: { lateFeeAmount: lateFee, status: "OVERDUE" } })
    );
    changes.push({
      action: "UPDATE",
      entityType: "StudentFeeItem",
      entityId: item.id,
      entityLabel: item.installmentLabel,
      before: item,
      after: { ...item, lateFeeAmount: lateFee, status: "OVERDUE" },
      description: `Late fee applied under rule "${rule.name}"`,
    });
  }

  if (updates.length > 0) {
    await prisma.$transaction([...updates, prisma.auditLog.createMany({ data: auditRows(session, changes) })]);
  }

  revalidatePath("/fees");
  return { success: `Applied late fees to ${updates.length} item(s).`, affected: updates.length };
}

// ---------------------------------------------------------------------------
// Payments & receipts
// ---------------------------------------------------------------------------

/**
 * Records a payment and allocates it across the student's outstanding fee
 * items (oldest due date first), then issues a sequential receipt.
 *
 * Payment gateway note: there is no real online gateway wired up yet, but
 * when one is, its webhook handler should call this exact same
 * allocate-then-receipt sequence with `mode: "ONLINE_GATEWAY"` and the
 * gatewayProvider/gatewayOrderId/gatewayPaymentId fields populated from the
 * provider's callback — nothing about the allocation or receipt numbering
 * below is specific to manually-collected payments.
 */
export async function recordFeePayment(
  input: RecordPaymentFormInput
): Promise<ActionResult & { paymentId?: string; receiptId?: string }> {
  const session = await assertPermission("fees.collect");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const student = await prisma.student.findFirst({ where: { id: data.studentId, schoolId } });
  if (!student) return { error: "Student not found." };
  const year = await prisma.academicYear.findFirst({ where: { id: data.academicYearId, schoolId } });
  if (!year) return { error: "Academic year not found." };

  const paymentDateOnly = new Date(Date.UTC(data.paymentDate.getFullYear(), data.paymentDate.getMonth(), data.paymentDate.getDate()));

  const result = await prisma.$transaction(async (tx) => {
    const result = await createAllocatedPayment(tx, {
      schoolId,
      studentId: data.studentId,
      academicYearId: data.academicYearId,
      amount: data.amount,
      paymentDate: paymentDateOnly,
      mode: data.mode,
      referenceNumber: data.referenceNumber,
      remarks: data.remarks,
      receivedById: session.userId,
    });
    await recordAudit(
      session,
      {
        action: "CREATE",
        entityType: "FeePayment",
        entityId: result.payment.id,
        entityLabel: `${result.receipt.receiptNumber} — ${personLabel(student)}`,
        after: result.payment,
        description: `Collected ₹${data.amount.toLocaleString("en-IN")} by ${data.mode}`,
      },
      tx
    );
    return result;
  });

  revalidatePath(`/fees/students/${data.studentId}`);
  revalidatePath("/fees");
  return { success: "Payment recorded.", paymentId: result.payment.id, receiptId: result.receipt.id };
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

export async function recordFeeRefund(input: RecordRefundInput): Promise<ActionResult & { refundId?: string }> {
  const session = await assertPermission("fees.collect");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const parsed = recordRefundSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const data = parsed.data;

  const payment = await prisma.feePayment.findFirst({ where: { id: data.paymentId, schoolId }, include: { refunds: true } });
  if (!payment) return { error: "Payment not found." };

  // Count COMPLETED and still-PENDING refunds together so two pending
  // requests can't each individually look fine and later both complete into
  // an over-refund.
  const committedTotal = payment.refunds
    .filter((r) => r.status === "COMPLETED" || r.status === "PENDING")
    .reduce((sum, r) => sum + Number(r.amount), 0);
  if (toPaise(committedTotal + data.amount) > toPaise(payment.amount)) {
    return { error: "Refund amount exceeds the amount still refundable on this payment." };
  }

  const refund = await prisma.feeRefund.create({
    data: { schoolId, paymentId: data.paymentId, amount: data.amount, reason: data.reason },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "FeeRefund",
    entityId: refund.id,
    after: refund,
    description: `Requested refund of ₹${data.amount.toLocaleString("en-IN")}: ${data.reason}`,
  });

  revalidatePath(`/fees/students/${payment.studentId}`);
  return { success: "Refund requested.", refundId: refund.id };
}

export async function completeFeeRefund(refundId: string): Promise<ActionResult> {
  const session = await assertPermission("fees.collect");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const refund = await prisma.feeRefund.findFirst({
    where: { id: refundId, schoolId },
    include: { payment: { include: { refunds: true } } },
  });
  if (!refund) return { error: "Refund not found." };
  if (refund.status !== "PENDING") return { error: "This refund has already been processed." };

  const otherCompletedTotal = refund.payment.refunds
    .filter((r) => r.status === "COMPLETED" && r.id !== refundId)
    .reduce((sum, r) => sum + Number(r.amount), 0);
  if (toPaise(otherCompletedTotal + Number(refund.amount)) > toPaise(refund.payment.amount)) {
    return { error: "Completing this refund would exceed the payment amount. Reject it or adjust the other refunds first." };
  }

  await prisma.$transaction(async (tx) => {
    const updatedRefund = await tx.feeRefund.update({
      where: { id: refundId },
      data: { status: "COMPLETED", processedById: session.userId, processedAt: new Date() },
    });

    const totalCompleted =
      refund.payment.refunds
        .filter((r) => r.status === "COMPLETED" && r.id !== refundId)
        .reduce((sum, r) => sum + Number(r.amount), 0) + Number(updatedRefund.amount);

    const newPaymentStatus = toPaise(totalCompleted) >= toPaise(refund.payment.amount) ? "REFUNDED" : "PARTIALLY_REFUNDED";
    const updatedPayment = await tx.feePayment.update({ where: { id: refund.paymentId }, data: { status: newPaymentStatus } });

    await recordAudit(
      session,
      [
        {
          action: "UPDATE",
          entityType: "FeeRefund",
          entityId: refundId,
          before: refund,
          after: updatedRefund,
          description: `Completed refund of ₹${Number(refund.amount).toLocaleString("en-IN")}`,
        },
        {
          action: "UPDATE",
          entityType: "FeePayment",
          entityId: refund.paymentId,
          before: refund.payment,
          after: updatedPayment,
        },
      ],
      tx
    );

    return updatedRefund;
  });


  revalidatePath(`/fees/students/${refund.payment.studentId}`);
  return { success: "Refund marked as completed." };
}

export async function rejectFeeRefund(refundId: string): Promise<ActionResult> {
  const session = await assertPermission("fees.collect");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const refund = await prisma.feeRefund.findFirst({ where: { id: refundId, schoolId }, include: { payment: true } });
  if (!refund) return { error: "Refund not found." };
  if (refund.status !== "PENDING") return { error: "This refund has already been processed." };

  const rejected = await prisma.feeRefund.update({
    where: { id: refundId },
    data: { status: "REJECTED", processedById: session.userId, processedAt: new Date() },
  });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "FeeRefund",
    entityId: refundId,
    before: refund,
    after: rejected,
    description: `Rejected refund of ₹${Number(refund.amount).toLocaleString("en-IN")}`,
  });

  revalidatePath(`/fees/students/${refund.payment.studentId}`);
  return { success: "Refund rejected." };
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

/** Notifies guardians of any student with a fee item due within 3 days or already overdue. */
export async function sendFeeReminders(): Promise<ActionResult & { count?: number }> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) return { error: "No school context." };
  const schoolId = session.schoolId;

  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const horizon = new Date(today);
  horizon.setUTCDate(horizon.getUTCDate() + 3);

  const items = await prisma.studentFeeItem.findMany({
    where: { schoolId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] }, dueDate: { lte: horizon } },
    include: { feeCategory: true },
  });

  let count = 0;
  for (const item of items) {
    const outstanding = outstandingAmount(item);
    if (outstanding <= 0) continue;

    await notifyGuardiansOfStudents({
      schoolId,
      category: "FEES",
      title: item.status === "OVERDUE" ? "Fee overdue" : "Fee due soon",
      localization: { key: "feeReminder", params: { studentName: "Your child", date: item.dueDate.toLocaleDateString("en-IN"), amount: `₹${outstanding.toLocaleString("en-IN")}` } },
      body: `₹${outstanding.toLocaleString("en-IN")} fee (${item.feeCategory.name} — ${item.installmentLabel}) is due on ${item.dueDate.toLocaleDateString("en-IN")}.`,
      studentIds: [item.studentId],
      relatedEntityType: "StudentFeeItem",
      relatedEntityId: item.id,
      createdById: session.userId,
    });
    count++;
  }

  revalidatePath("/fees");
  return { success: `Sent ${count} fee reminder(s).`, count };
}

// ---------------------------------------------------------------------------
// Bulk import (moving an existing school's fee records in)
// ---------------------------------------------------------------------------

/** Dues carried in from before the school used this app land in this category unless the row names another. */
const OPENING_BALANCE_CATEGORY = "Previous Dues";

async function resolveImportYear(schoolId: string) {
  const year =
    (await prisma.academicYear.findFirst({ where: { schoolId, isActive: true } })) ??
    (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } }));
  if (!year) throw new Error("Set up an academic year in School Setup first.");
  return year;
}

export type OpeningBalanceImportRow = {
  row: number;
  admissionNumber: string;
  amount: string;
  dueDate: string;
  category?: string;
  label?: string;
  remarks?: string;
};

/**
 * Adds each student's unpaid dues from before the switch as a fee item in the
 * current academic year, so they show up in the ledger, reminders and late
 * fees like any other due. Rows with a blank amount are ignored (the template
 * lists every student). Re-running the same file doesn't double-charge.
 */
export async function importOpeningBalances(rows: OpeningBalanceImportRow[]): Promise<ImportResult> {
  const session = await assertPermission("fees.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;
  const year = await resolveImportYear(schoolId);

  const [students, categories] = await Promise.all([
    prisma.student.findMany({
      where: { schoolId, admissionNumber: { in: rows.map((r) => r.admissionNumber.trim()), mode: "insensitive" } },
      select: { id: true, admissionNumber: true },
    }),
    prisma.feeCategory.findMany({ where: { schoolId } }),
  ]);
  const studentByKey = new Map(students.map((s) => [s.admissionNumber.toLowerCase(), s.id]));
  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));

  const skipped: ImportSkip[] = [];
  const candidates: { row: number; data: Prisma.StudentFeeItemCreateManyInput }[] = [];

  for (const row of rows) {
    if (!(row.amount ?? "").trim()) continue;
    const studentId = studentByKey.get(row.admissionNumber.trim().toLowerCase());
    if (!studentId) {
      skipped.push({ row: row.row, reason: `Admission number "${row.admissionNumber}" not found` });
      continue;
    }
    const amount = parseAmount(row.amount);
    if (amount === null) {
      skipped.push({ row: row.row, reason: `Invalid amount "${row.amount}"` });
      continue;
    }
    const dueDate = row.dueDate?.trim() ? parseImportDate(row.dueDate) : todayUtc();
    if (!dueDate) {
      skipped.push({ row: row.row, reason: `Invalid due date "${row.dueDate}"` });
      continue;
    }

    const categoryName = row.category?.trim() || OPENING_BALANCE_CATEGORY;
    let feeCategoryId = categoryByName.get(categoryName.toLowerCase());
    if (!feeCategoryId) {
      // Only the default category is created on the fly; a named one that doesn't exist is probably a typo.
      if (row.category?.trim()) {
        skipped.push({ row: row.row, reason: `Fee category "${row.category}" not found` });
        continue;
      }
      const created = await prisma.feeCategory.upsert({
        where: { schoolId_name: { schoolId, name: OPENING_BALANCE_CATEGORY } },
        create: { schoolId, name: OPENING_BALANCE_CATEGORY, description: "Unpaid dues carried in from before this system" },
        update: {},
      });
      await recordAudit(session, {
        action: "CREATE",
        entityType: "FeeCategory",
        entityId: created.id,
        entityLabel: created.name,
        after: created,
        description: "Created automatically by the opening balance import",
      });
      feeCategoryId = created.id;
      categoryByName.set(categoryName.toLowerCase(), feeCategoryId);
    }

    candidates.push({
      row: row.row,
      data: {
        schoolId,
        studentId,
        academicYearId: year.id,
        feeCategoryId,
        installmentLabel: row.label?.trim() || "Opening balance",
        amount,
        dueDate,
        remarks: row.remarks?.trim() || null,
        isCustom: true,
      },
    });
  }

  // Idempotency: an identical custom item (same student, category, label, amount) means this row was already imported.
  const existing = await prisma.studentFeeItem.findMany({
    where: {
      schoolId,
      academicYearId: year.id,
      isCustom: true,
      studentId: { in: [...new Set(candidates.map((c) => c.data.studentId))] },
    },
    select: { studentId: true, feeCategoryId: true, installmentLabel: true, amount: true },
  });
  const itemKey = (i: { studentId: string; feeCategoryId: string; installmentLabel: string; amount: unknown }) =>
    `${i.studentId}:${i.feeCategoryId}:${i.installmentLabel.toLowerCase()}:${Number(i.amount)}`;
  const seen = new Set(existing.map(itemKey));
  const fresh: Prisma.StudentFeeItemCreateManyInput[] = [];
  for (const c of candidates) {
    const key = itemKey(c.data);
    if (seen.has(key)) {
      skipped.push({ row: c.row, reason: "Already imported (same student, category, label and amount)" });
      continue;
    }
    seen.add(key);
    fresh.push(c.data);
  }

  if (fresh.length > 0) {
    await prisma.studentFeeItem.createMany({ data: fresh });
    const admissionById = new Map(students.map((s) => [s.id, s.admissionNumber]));
    await recordAudit(
      session,
      fresh.map((item) => ({
        action: "CREATE" as const,
        entityType: "StudentFeeItem",
        entityLabel: `${admissionById.get(item.studentId)} — ${item.installmentLabel}`,
        after: item,
        description: "Imported opening balance",
      }))
    );
  }

  revalidatePath("/fees");
  return { imported: fresh.length, skipped };
}

export type FeePaymentImportRow = {
  row: number;
  admissionNumber: string;
  amount: string;
  paymentDate: string;
  mode?: string;
  referenceNumber?: string;
  remarks?: string;
  /** Academic year name as set up in School Setup (e.g. "2025-26"); blank means the current year. */
  academicYear?: string;
};

/** Category for fee items created to hold receipts from past years whose fees were never set up in the app. */
const PAST_YEAR_CATEGORY = "Past Year Fees";

/**
 * Records fees already collected before the switch, exactly as if each had
 * been entered at the counter: allocated to the oldest dues first, with a
 * receipt issued.
 *
 * Current year: fee items must exist first (generate them from fee
 * structures and import opening balances), so a payment larger than what the
 * student owes is rejected rather than left unallocated.
 *
 * Past years are history only: a school moving in rarely re-creates old fee
 * structures, so any part of a past-year payment not covered by that year's
 * dues gets a matching fee item created for it and is marked paid. That keeps
 * the receipt and ledger consistent without inventing current dues.
 */
export async function importFeePayments(rows: FeePaymentImportRow[]): Promise<ImportResult> {
  const session = await assertPermission("fees.collect");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;
  const currentYear = await resolveImportYear(schoolId);

  const [students, years] = await Promise.all([
    prisma.student.findMany({
      where: { schoolId, admissionNumber: { in: rows.map((r) => r.admissionNumber.trim()), mode: "insensitive" } },
      select: { id: true, admissionNumber: true },
    }),
    prisma.academicYear.findMany({ where: { schoolId } }),
  ]);
  const studentByKey = new Map(students.map((s) => [s.admissionNumber.toLowerCase(), s.id]));
  const yearByName = new Map(years.map((y) => [y.name.trim().toLowerCase(), y]));
  let pastYearCategoryId: string | null = null;

  const skipped: ImportSkip[] = [];
  let imported = 0;
  const touchedStudents = new Set<string>();
  const today = todayUtc();

  for (const row of rows) {
    const studentId = studentByKey.get(row.admissionNumber.trim().toLowerCase());
    if (!studentId) {
      skipped.push({ row: row.row, reason: `Admission number "${row.admissionNumber}" not found` });
      continue;
    }
    const amount = parseAmount(row.amount);
    if (amount === null) {
      skipped.push({ row: row.row, reason: `Invalid amount "${row.amount}"` });
      continue;
    }
    const paymentDate = parseImportDate(row.paymentDate);
    if (!paymentDate || paymentDate > today) {
      skipped.push({ row: row.row, reason: `Invalid or future payment date "${row.paymentDate}"` });
      continue;
    }
    const mode = parsePaymentMode(row.mode);
    if (!mode) {
      skipped.push({ row: row.row, reason: `Unknown payment mode "${row.mode}" (use CASH, CHEQUE, BANK_TRANSFER, UPI or CARD)` });
      continue;
    }
    const referenceNumber = row.referenceNumber?.trim() || null;

    const year = row.academicYear?.trim() ? yearByName.get(row.academicYear.trim().toLowerCase()) : currentYear;
    if (!year) {
      skipped.push({ row: row.row, reason: `Academic year "${row.academicYear}" not found. Add it in School Setup first` });
      continue;
    }
    const isPastYear = year.id !== currentYear.id;
    if (isPastYear && !pastYearCategoryId) {
      const category = await prisma.feeCategory.upsert({
        where: { schoolId_name: { schoolId, name: PAST_YEAR_CATEGORY } },
        create: { schoolId, name: PAST_YEAR_CATEGORY, description: "Fees paid in earlier years, recorded from old receipts" },
        update: {},
      });
      pastYearCategoryId = category.id;
      await recordAudit(session, {
        action: "CREATE",
        entityType: "FeeCategory",
        entityId: category.id,
        entityLabel: category.name,
        after: category,
        description: "Created automatically by the fee payment import",
      });
    }

    try {
      const problem = await prisma.$transaction(async (tx) => {
        const duplicate = await tx.feePayment.findFirst({
          where: { schoolId, studentId, paymentDate, amount, mode, ...(referenceNumber ? { referenceNumber } : {}) },
          select: { id: true },
        });
        if (duplicate) return "Already imported (same student, date, amount and mode)";

        const items = await tx.studentFeeItem.findMany({
          where: { schoolId, studentId, academicYearId: year.id, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
        });
        const owed = items.reduce((sum, item) => sum + outstandingAmount(item), 0);
        if (amount > owed + 0.001) {
          if (!isPastYear) {
            return `₹${amount.toLocaleString("en-IN")} is more than the ₹${owed.toLocaleString("en-IN")} due. Generate fee items or import opening balances first`;
          }
          // Past year: create the fee this receipt paid, so the allocation below settles it fully.
          await tx.studentFeeItem.create({
            data: {
              schoolId,
              studentId,
              academicYearId: year.id,
              feeCategoryId: pastYearCategoryId!,
              installmentLabel: row.remarks?.trim() || `Paid on ${paymentDate.toLocaleDateString("en-IN", { timeZone: "UTC" })}`,
              amount: Math.round((amount - owed) * 100) / 100,
              dueDate: paymentDate,
              remarks: "Created from an imported past-year receipt",
              isCustom: true,
            },
          });
        }

        const { payment, receipt } = await createAllocatedPayment(tx, {
          schoolId,
          studentId,
          academicYearId: year.id,
          amount,
          paymentDate,
          mode,
          referenceNumber,
          remarks: row.remarks?.trim() || "Imported from previous records",
          receivedById: session.userId,
        });
        await recordAudit(
          session,
          {
            action: "CREATE",
            entityType: "FeePayment",
            entityId: payment.id,
            entityLabel: `${receipt.receiptNumber} — ${row.admissionNumber.trim()}`,
            after: payment,
            description: `Imported payment of ₹${amount.toLocaleString("en-IN")} by ${mode}`,
          },
          tx
        );
        return null;
      });
      if (problem) {
        skipped.push({ row: row.row, reason: problem });
        continue;
      }
      imported += 1;
      touchedStudents.add(studentId);
    } catch (err) {
      skipped.push({ row: row.row, reason: err instanceof Error ? err.message : "Unknown error" });
    }
  }

  for (const studentId of touchedStudents) revalidatePath(`/fees/students/${studentId}`);
  revalidatePath("/fees");
  return { imported, skipped };
}
