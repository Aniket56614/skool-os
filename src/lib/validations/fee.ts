import { z } from "zod";
import { nameSchema } from "./common";

export const feeConcessionTypeSchema = z.enum(["DISCOUNT", "SCHOLARSHIP"]);
export const feeValueTypeSchema = z.enum(["FLAT", "PERCENTAGE"]);
export const feePaymentModeSchema = z.enum(["CASH", "CHEQUE", "BANK_TRANSFER", "UPI", "CARD", "ONLINE_GATEWAY"]);

// --- Fee categories ---------------------------------------------------------

export const feeCategorySchema = z.object({
  name: nameSchema,
  description: z.string().trim().max(300).optional(),
});
export type FeeCategoryInput = z.infer<typeof feeCategorySchema>;
export type FeeCategoryFormInput = z.input<typeof feeCategorySchema>;

// --- Fee concessions (discounts / scholarships) -----------------------------

export const feeConcessionSchema = z.object({
  name: nameSchema,
  type: feeConcessionTypeSchema,
  valueType: feeValueTypeSchema,
  value: z.coerce.number().positive("Must be greater than 0"),
  description: z.string().trim().max(300).optional(),
});
export type FeeConcessionInput = z.infer<typeof feeConcessionSchema>;
export type FeeConcessionFormInput = z.input<typeof feeConcessionSchema>;

// --- Late fee rules ----------------------------------------------------------

export const lateFeeRuleSchema = z.object({
  name: nameSchema,
  gracePeriodDays: z.coerce.number().int().min(0).default(0),
  valueType: feeValueTypeSchema,
  value: z.coerce.number().positive("Must be greater than 0"),
});
export type LateFeeRuleInput = z.infer<typeof lateFeeRuleSchema>;
export type LateFeeRuleFormInput = z.input<typeof lateFeeRuleSchema>;

// --- Fee structures ----------------------------------------------------------

export const feeStructureItemSchema = z.object({
  feeCategoryId: z.string().min(1, "Select a fee category"),
  installmentLabel: z.string().trim().min(1, "Required").max(60),
  amount: z.coerce.number().positive("Must be greater than 0"),
  dueDate: z.coerce.date(),
});
export type FeeStructureItemInput = z.infer<typeof feeStructureItemSchema>;
export type FeeStructureItemFormInput = z.input<typeof feeStructureItemSchema>;

export const feeStructureSchema = z.object({
  classId: z.string().min(1, "Select a class"),
  academicYearId: z.string().min(1, "Select an academic year"),
  name: z.string().trim().min(1, "Required").max(100),
  items: z.array(feeStructureItemSchema).min(1, "Add at least one installment"),
});
export type FeeStructureInput = z.infer<typeof feeStructureSchema>;
export type FeeStructureFormInput = z.input<typeof feeStructureSchema>;

export const feeCategoryUpdateSchema = feeCategorySchema.extend({ isActive: z.boolean() });
export type FeeCategoryUpdateInput = z.input<typeof feeCategoryUpdateSchema>;

export const feeConcessionUpdateSchema = feeConcessionSchema.extend({ isActive: z.boolean() });
export type FeeConcessionUpdateInput = z.input<typeof feeConcessionUpdateSchema>;

export const lateFeeRuleUpdateSchema = lateFeeRuleSchema.extend({ isActive: z.boolean() });
export type LateFeeRuleUpdateInput = z.input<typeof lateFeeRuleUpdateSchema>;

export const feeStructureNameSchema = feeStructureSchema.shape.name;

export const addStructureItemSchema = feeStructureItemSchema;
export type AddStructureItemInput = z.infer<typeof addStructureItemSchema>;
export type AddStructureItemFormInput = z.input<typeof addStructureItemSchema>;

// --- Student-specific (custom) fee items -------------------------------------

export const customFeeItemSchema = z.object({
  studentId: z.string().min(1),
  academicYearId: z.string().min(1, "Select an academic year"),
  feeCategoryId: z.string().min(1, "Select a fee category"),
  installmentLabel: z.string().trim().min(1, "Required").max(60),
  amount: z.coerce.number().positive("Must be greater than 0"),
  dueDate: z.coerce.date(),
  remarks: z.string().trim().max(300).optional(),
});
export type CustomFeeItemInput = z.infer<typeof customFeeItemSchema>;
export type CustomFeeItemFormInput = z.input<typeof customFeeItemSchema>;

/** Correcting one student's fee line (only while nothing is paid against it). */
export const studentFeeItemEditSchema = customFeeItemSchema.pick({ installmentLabel: true, amount: true, dueDate: true, remarks: true });
export type StudentFeeItemEditInput = z.input<typeof studentFeeItemEditSchema>;

// --- Concessions granted on a specific fee item -------------------------------

export const grantConcessionSchema = z.object({
  feeItemId: z.string().min(1),
  concessionId: z.string().min(1, "Select a concession"),
  remarks: z.string().trim().max(300).optional(),
});
export type GrantConcessionInput = z.infer<typeof grantConcessionSchema>;
export type GrantConcessionFormInput = z.input<typeof grantConcessionSchema>;

// --- Payments ------------------------------------------------------------------

export const recordPaymentSchema = z.object({
  studentId: z.string().min(1),
  academicYearId: z.string().min(1),
  amount: z.coerce.number().positive("Must be greater than 0"),
  paymentDate: z.coerce.date(),
  mode: feePaymentModeSchema,
  referenceNumber: z.string().trim().max(60).optional(),
  remarks: z.string().trim().max(300).optional(),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type RecordPaymentFormInput = z.input<typeof recordPaymentSchema>;

// --- Refunds ---------------------------------------------------------------------

export const recordRefundSchema = z.object({
  paymentId: z.string().min(1),
  amount: z.coerce.number().positive("Must be greater than 0"),
  reason: z.string().trim().min(1, "Required").max(300),
});
export type RecordRefundInput = z.infer<typeof recordRefundSchema>;
export type RecordRefundFormInput = z.input<typeof recordRefundSchema>;
