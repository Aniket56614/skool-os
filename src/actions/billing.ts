"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { nextInvoiceNumber, sendInvoice } from "@/lib/billing";
import { getPlatformSettings } from "@/lib/platform-settings";
import { recordInvoicePaid } from "@/lib/invoice-payments";
import { GSTIN } from "@/lib/validations/platform";

type Result = { error?: string; success?: string };

const amount = z.number().min(0, "Amount can't be negative").max(100_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date");
/** A date-only value stored at UTC midnight, like every other @db.Date column. */
const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

function revalidateBilling(schoolId?: string) {
  revalidatePath("/platform/billing");
  if (schoolId) revalidatePath(`/platform/schools/${schoolId}`);
}

const priceListSchema = z.array(
  z.object({ plan: z.enum(["BASIC", "STANDARD", "ADVANCED"]), cycle: z.enum(["MONTHLY", "YEARLY"]), amount })
);

export async function savePriceList(input: z.infer<typeof priceListSchema>): Promise<Result> {
  const session = await assertPermission("platform.billing");
  const parsed = priceListSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid prices." };

  const before = await prisma.planPrice.findMany();
  await prisma.$transaction(
    parsed.data.map((p) =>
      prisma.planPrice.upsert({
        where: { plan_cycle: { plan: p.plan, cycle: p.cycle } },
        create: p,
        update: { amount: p.amount },
      })
    )
  );
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "PlanPrice",
    entityLabel: "Price list",
    before: Object.fromEntries(before.map((p) => [`${p.plan} ${p.cycle}`, Number(p.amount)])),
    after: Object.fromEntries(parsed.data.map((p) => [`${p.plan} ${p.cycle}`, p.amount])),
    schoolId: null,
  });
  revalidateBilling();
  return { success: "Prices saved." };
}

const schoolBillingSchema = z.object({ billingCycle: z.enum(["MONTHLY", "YEARLY"]), customPrice: amount.nullable() });

export async function updateSchoolBilling(schoolId: string, input: z.infer<typeof schoolBillingSchema>): Promise<Result> {
  const session = await assertPermission("platform.billing");
  const parsed = schoolBillingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school) return { error: "School not found." };

  const updated = await prisma.school.update({ where: { id: schoolId }, data: parsed.data });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "School",
    entityId: schoolId,
    entityLabel: school.name,
    before: school,
    after: updated,
    description: "Billing terms changed",
    schoolId,
  });
  revalidateBilling(schoolId);
  return { success: "Billing terms saved." };
}

const invoiceSchema = z
  .object({
    periodStart: day,
    periodEnd: day,
    dueDate: day,
    amount,
    notes: z.string().trim().max(500).optional(),
    /** Email the PDF to the school's admins straight away. */
    send: z.boolean().optional(),
  })
  .refine((v) => v.periodEnd >= v.periodStart, { message: "The period must end after it starts.", path: ["periodEnd"] });

export async function createInvoice(schoolId: string, input: z.infer<typeof invoiceSchema>): Promise<Result> {
  const session = await assertPermission("platform.billing");
  const parsed = invoiceSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid invoice." };
  const d = parsed.data;
  const [school, settings] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, plan: true, billingCycle: true } }),
    getPlatformSettings(),
  ]);
  if (!school) return { error: "School not found." };

  const invoice = await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.create({
      data: {
        number: await nextInvoiceNumber(tx),
        schoolId,
        plan: school.plan,
        cycle: school.billingCycle,
        periodStart: toDate(d.periodStart),
        periodEnd: toDate(d.periodEnd),
        dueDate: toDate(d.dueDate),
        amount: d.amount,
        gstRate: settings.gstRate,
        notes: d.notes || null,
      },
    });
    await recordAudit(session, { action: "CREATE", entityType: "Invoice", entityId: invoice.id, entityLabel: invoice.number, after: invoice, schoolId }, tx);
    return invoice;
  });
  revalidateBilling(schoolId);
  if (!d.send) return { success: `Invoice ${invoice.number} created.` };
  const sent = await sendInvoice(invoice.id);
  return sent
    ? { success: `Invoice ${invoice.number} created and emailed to ${sent} admin${sent === 1 ? "" : "s"}.` }
    : { success: `Invoice ${invoice.number} created, but the email could not be sent. Try "Send" again from the invoice.` };
}

/** Emails (or re-emails) an invoice PDF to the school's School Admins. */
export async function emailInvoice(invoiceId: string): Promise<Result> {
  await assertPermission("platform.billing");
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { schoolId: true, status: true, number: true } });
  if (!invoice) return { error: "Invoice not found." };
  if (invoice.status === "VOID") return { error: "Void invoices aren't sent." };
  const sent = await sendInvoice(invoiceId);
  revalidateBilling(invoice.schoolId);
  return sent ? { success: `${invoice.number} emailed to ${sent} admin${sent === 1 ? "" : "s"}.` } : { error: "The email could not be sent. Check the email log on Platform Status." };
}

const paidSchema = z.object({ paidOn: day, paymentRef: z.string().trim().max(120).optional(), extendPlan: z.boolean() });

/** Records payment; optionally runs the school's plan to the end of the invoiced period. */
export async function markInvoicePaid(invoiceId: string, input: z.infer<typeof paidSchema>): Promise<Result> {
  const session = await assertPermission("platform.billing");
  const parsed = paidSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { school: true } });
  if (!invoice) return { error: "Invoice not found." };
  if (invoice.status !== "UNPAID") return { error: "Only unpaid invoices can be marked paid." };

  await prisma.$transaction((tx) =>
    recordInvoicePaid(
      tx,
      invoice,
      { paidAt: toDate(parsed.data.paidOn), paymentRef: parsed.data.paymentRef || null, extendPlan: parsed.data.extendPlan, description: "Marked paid" },
      session,
      session.name || session.email
    )
  );
  revalidateBilling(invoice.schoolId);
  revalidatePath("/platform/schools");
  return { success: parsed.data.extendPlan ? "Marked paid and plan extended." : "Marked paid." };
}

export async function voidInvoice(invoiceId: string): Promise<Result> {
  const session = await assertPermission("platform.billing");
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) return { error: "Invoice not found." };
  if (invoice.status !== "UNPAID") return { error: "Only unpaid invoices can be voided." };
  const updated = await prisma.invoice.update({ where: { id: invoiceId }, data: { status: "VOID" } });
  await recordAudit(session, { action: "UPDATE", entityType: "Invoice", entityId: invoiceId, entityLabel: invoice.number, before: invoice, after: updated, description: "Voided", schoolId: invoice.schoolId });
  revalidateBilling(invoice.schoolId);
  return { success: "Invoice voided." };
}

// ---------------------------------------------------------------------------
// Invoice settings
// ---------------------------------------------------------------------------

const settingsSchema = z.object({
  businessName: z.string().trim().min(2, "Add the business name").max(120),
  businessAddress: z.string().trim().max(400),
  businessGstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || GSTIN.test(v), "Enter a valid 15-character GSTIN"),
  businessState: z.string().trim().max(60),
  gstRate: z.number().min(0, "GST can't be negative").max(28, "GST is 28% at most"),
  autoInvoice: z.boolean(),
  autoInvoiceDaysBefore: z.number().int().min(1, "At least 1 day").max(60, "60 days at most"),
  bankAccountName: z.string().trim().max(120),
  bankName: z.string().trim().max(120),
  bankAccountNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, ""))
    .refine((v) => !v || /^\d{6,18}$/.test(v), "The account number is 6 to 18 digits"),
  bankIfsc: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "Enter a valid 11-character IFSC, e.g. HDFC0001234"),
  upiId: z
    .string()
    .trim()
    .refine((v) => !v || /^[\w.-]{2,256}@[a-zA-Z][\w.-]{1,64}$/.test(v), "Enter a UPI ID like yourname@bank"),
});
export type BillingSettingsInput = z.infer<typeof settingsSchema>;

/** Seller details for invoices, the GST rate, automatic invoicing, and where schools pay. */
export async function saveBillingSettings(input: BillingSettingsInput): Promise<Result> {
  const session = await assertPermission("platform.billing");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid settings." };
  const p = parsed.data;
  const bankFields = [p.bankAccountName, p.bankName, p.bankAccountNumber, p.bankIfsc];
  if (bankFields.some(Boolean) && !bankFields.every(Boolean)) return { error: "Fill in all four bank details (name, bank, account number, IFSC), or leave them all empty." };
  const d = {
    ...p,
    businessGstin: p.businessGstin || null,
    businessState: p.businessState || null,
    bankAccountName: p.bankAccountName || null,
    bankName: p.bankName || null,
    bankAccountNumber: p.bankAccountNumber || null,
    bankIfsc: p.bankIfsc || null,
    upiId: p.upiId || null,
  };

  const before = await getPlatformSettings();
  const after = await prisma.platformSettings.upsert({ where: { id: "default" }, create: { id: "default", ...d }, update: d });
  await recordAudit(session, {
    action: "UPDATE",
    entityType: "PlatformSettings",
    entityLabel: "Invoice settings",
    before,
    after: { ...after, gstRate: Number(after.gstRate) },
    schoolId: null,
  });
  revalidateBilling();
  return { success: "Invoice settings saved." };
}
