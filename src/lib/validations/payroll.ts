import { z } from "zod";

// Forms post plain strings, so numbers are validated as text and converted here.
const amount = (label: string) =>
  z.coerce
    .number({ message: `Enter the ${label}` })
    .min(0, `${label[0].toUpperCase()}${label.slice(1)} can't be negative`)
    .max(10_000_000, `${label[0].toUpperCase()}${label.slice(1)} is too large`);
const optionalAmount = (label: string) => z.union([z.literal(""), amount(label)]).optional().transform((v) => (v === "" || v === undefined ? 0 : v));
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();

export const salaryStructureSchema = z.object({
  basic: amount("basic pay").refine((v) => v > 0, "Basic pay must be more than zero"),
  da: optionalAmount("DA"),
  hra: optionalAmount("HRA"),
  conveyance: optionalAmount("conveyance allowance"),
  otherAllowance: optionalAmount("other allowance"),
  pf: optionalAmount("PF"),
  esi: optionalAmount("ESI"),
  professionalTax: optionalAmount("professional tax"),
  tds: optionalAmount("TDS"),
  otherDeduction: optionalAmount("other deduction"),
  bankName: optionalText(80),
  bankAccount: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{6,18}$/.test(v), "Enter the account number as 6–18 digits"),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "Enter a valid 11-character IFSC code"),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .refine((v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), "Enter a valid PAN, e.g. ABCDE1234F"),
  upiId: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,64}$/.test(v), "Enter a UPI ID like name@okhdfcbank"),
  // An unset select posts "": bank transfer, as before payouts existed.
  payoutMethod: z.preprocess((v) => (v ? v : "BANK"), z.enum(["BANK", "UPI"], { message: "Choose bank account or UPI" })),
}).refine((d) => d.payoutMethod !== "UPI" || !!d.upiId, { message: "Add a UPI ID to pay salary by UPI", path: ["upiId"] });

export const payrollMonthSchema = z.object({
  month: z.string({ message: "Pick a month" }).regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month"),
});

export const payslipAdjustSchema = z.object({
  lopDays: z.coerce
    .number({ message: "Enter the loss-of-pay days" })
    .min(0, "Loss-of-pay days can't be negative")
    .refine((v) => Number.isInteger(v * 2), "Use whole or half days"),
  bonus: optionalAmount("bonus"),
  otherDeduction: optionalAmount("other deduction"),
  note: optionalText(200),
});

export const markPaidSchema = z.object({
  paidOn: z.string({ message: "Enter the payment date" }).trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the payment date"),
});

export type FormValues = Record<string, string>;
