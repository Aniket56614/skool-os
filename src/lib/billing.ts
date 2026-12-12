import "server-only";

import type { BillingCycle, Prisma, SchoolPlan } from "@prisma/client";
import { addDays, addMonths, addYears, differenceInCalendarDays, format } from "date-fns";
import { prisma } from "@/lib/db";
import { PLAN_LABELS, daysUntilPlanExpiry, isPlanLapsed } from "@/lib/plans";
import { emailLink } from "@/lib/app-url";
import { invoiceEmail, invoiceOverdueEmail, renewalReminderEmail, sendEmail } from "@/lib/email";
import { getPlatformSettings } from "@/lib/platform-settings";
import { buildInvoicePdf, invoiceFileName } from "@/lib/invoice-pdf";
import { invoiceTotal } from "@/lib/invoice-tax";
import { manualPayDetails } from "@/lib/invoice-pay-details";
import { invoicesPayableOnline } from "@/lib/payments/platform-gateway";

/** List prices (INR) used until a Super Admin saves their own on the billing page. */
const DEFAULT_PRICES: Record<SchoolPlan, Record<BillingCycle, number>> = {
  BASIC: { MONTHLY: 2999, YEARLY: 29999 },
  STANDARD: { MONTHLY: 5999, YEARLY: 59999 },
  ADVANCED: { MONTHLY: 9999, YEARLY: 99999 },
};

export type PriceList = Record<SchoolPlan, Record<BillingCycle, number>>;

export async function getPriceList(): Promise<PriceList> {
  const rows = await prisma.planPrice.findMany();
  const list = structuredClone(DEFAULT_PRICES);
  for (const r of rows) list[r.plan][r.cycle] = Number(r.amount);
  return list;
}

type BillableSchool = { plan: SchoolPlan; billingCycle: BillingCycle; customPrice: Prisma.Decimal | number | null };

/** What the school pays per billing cycle. */
export function cyclePrice(school: BillableSchool, prices: PriceList): number {
  return school.customPrice !== null ? Number(school.customPrice) : prices[school.plan][school.billingCycle];
}

/** The same amount spread per month, for MRR. */
export function monthlyValue(school: BillableSchool, prices: PriceList): number {
  const price = cyclePrice(school, prices);
  return school.billingCycle === "YEARLY" ? price / 12 : price;
}

/** Paying = active, not on trial, plan not lapsed. */
export function isPaying(school: { isActive: boolean; planIsTrial: boolean; planExpiresAt: Date | null }, now = new Date()) {
  return school.isActive && !school.planIsTrial && !isPlanLapsed(school, now);
}

/** The period the next invoice should cover: from the current plan's end (or today) for one cycle. */
export function nextPeriod(cycle: BillingCycle, from: Date) {
  const periodStart = from;
  const periodEnd = addDays(cycle === "YEARLY" ? addYears(periodStart, 1) : addMonths(periodStart, 1), -1);
  return { periodStart, periodEnd };
}

export async function nextInvoiceNumber(db: Prisma.TransactionClient = prisma): Promise<string> {
  const prefix = `INV-${format(new Date(), "yyyyMM")}-`;
  const count = await db.invoice.count({ where: { number: { startsWith: prefix } } });
  return `${prefix}${String(count + 1).padStart(4, "0")}`;
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

// ---------------------------------------------------------------------------
// Renewal reminders
// ---------------------------------------------------------------------------

/** Days before a plan ends when its admins are emailed. */
export const REMINDER_DAYS = [30, 7, 1];

/** Emails a school's active School Admins that its plan is ending. Returns how many were sent. */
export async function sendRenewalReminder(schoolId: string, onlyUserId?: string): Promise<number> {
  const school = await prisma.school.findUnique({
    where: { id: schoolId },
    select: { name: true, plan: true, planIsTrial: true, planExpiresAt: true },
  });
  if (!school?.planExpiresAt) return 0;
  const daysLeft = Math.max(0, daysUntilPlanExpiry(school) ?? 0);
  const admins = await prisma.user.findMany({
    where: { schoolId, role: "SCHOOL_ADMIN", isActive: true, ...(onlyUserId ? { id: onlyUserId } : {}) },
    select: { id: true, email: true },
  });
  let sent = 0;
  for (const admin of admins) {
    try {
      await sendEmail(
        renewalReminderEmail(admin.email, {
          schoolName: school.name,
          planLabel: PLAN_LABELS[school.plan],
          isTrial: school.planIsTrial,
          daysLeft,
          endsOn: format(school.planExpiresAt, "d MMM yyyy"),
          planUrl: emailLink("/plan"),
        }),
        { kind: "renewal-reminder", userId: admin.id, schoolId }
      );
      sent += 1;
    } catch (err) {
      console.error(`[renewal reminder] failed for ${admin.id}`, err);
    }
  }
  return sent;
}

/**
 * Daily job: for each active school whose plan ends within 30 days, send the
 * nearest reminder (30, 7 or 1 day) not yet sent for that end date. A missed
 * day still sends the reminder late rather than skipping it, and only once.
 */
export async function runRenewalReminders() {
  const schools = await prisma.school.findMany({
    where: { isActive: true, planExpiresAt: { not: null, gt: new Date(), lte: addDays(new Date(), REMINDER_DAYS[0]) } },
    select: { id: true, planExpiresAt: true, renewalRemindersSent: true },
  });
  const results: Record<string, number> = {};
  for (const school of schools) {
    const days = daysUntilPlanExpiry(school)!;
    const endKey = format(school.planExpiresAt!, "yyyy-MM-dd");
    const due = [...REMINDER_DAYS].sort((a, b) => a - b).find((t) => days <= t);
    if (due === undefined || school.renewalRemindersSent.includes(`${endKey}:${due}`)) continue;

    results[school.id] = await sendRenewalReminder(school.id);
    // Mark this reminder and any longer-range ones, so a late run never sends both.
    const keys = REMINDER_DAYS.filter((t) => t >= due).map((t) => `${endKey}:${t}`);
    await prisma.school.update({
      where: { id: school.id },
      data: { renewalRemindersSent: [...new Set([...school.renewalRemindersSent.filter((k) => k.startsWith(endKey)), ...keys])] },
    });
  }
  return { schools: schools.length, reminded: results };
}

// ---------------------------------------------------------------------------
// Sending invoices, automatic invoicing and overdue reminders
// ---------------------------------------------------------------------------

/** Days after the due date when an unpaid invoice's admins get a reminder. */
export const OVERDUE_REMINDER_DAYS = [3, 7, 14];

const SYSTEM_ACTOR = "Automatic invoicing";

async function invoiceForEmail(invoiceId: string) {
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { school: true } });
  if (!invoice) return null;
  const [settings, admins, payOnline] = await Promise.all([
    getPlatformSettings(),
    prisma.user.findMany({ where: { schoolId: invoice.schoolId, role: "SCHOOL_ADMIN", isActive: true }, select: { id: true, email: true } }),
    invoicesPayableOnline(),
  ]);
  const pdf = buildInvoicePdf(invoice, invoice.school, settings, { payOnline });
  const total = formatInr(invoiceTotal(invoice));
  const howToPay = { payUrl: payOnline ? emailLink("/plan#invoices-heading") : null, payDetails: manualPayDetails(settings) };
  return { invoice, admins, pdf, total, fileName: invoiceFileName(invoice), howToPay };
}

/** Emails the invoice PDF to the school's active School Admins and stamps it sent. Returns how many emails went out. */
export async function sendInvoice(invoiceId: string): Promise<number> {
  const data = await invoiceForEmail(invoiceId);
  if (!data) return 0;
  const { invoice, admins, pdf, total, fileName, howToPay } = data;
  let sent = 0;
  for (const admin of admins) {
    try {
      await sendEmail(
        invoiceEmail(admin.email, {
          schoolName: invoice.school.name,
          number: invoice.number,
          total,
          dueOn: format(invoice.dueDate, "d MMM yyyy"),
          period: `${format(invoice.periodStart, "d MMM yyyy")} – ${format(invoice.periodEnd, "d MMM yyyy")}`,
          pdf,
          fileName,
          ...howToPay,
        }),
        { kind: "invoice", userId: admin.id, schoolId: invoice.schoolId }
      );
      sent += 1;
    } catch (err) {
      console.error(`[invoice] failed to email ${invoice.number} to ${admin.id}`, err);
    }
  }
  if (sent > 0) await prisma.invoice.update({ where: { id: invoiceId }, data: { sentAt: new Date() } });
  return sent;
}

/** Emails an overdue reminder for one invoice to the school's admins. */
async function sendOverdueReminder(invoiceId: string, daysOverdue: number): Promise<number> {
  const data = await invoiceForEmail(invoiceId);
  if (!data) return 0;
  const { invoice, admins, pdf, total, fileName, howToPay } = data;
  let sent = 0;
  for (const admin of admins) {
    try {
      await sendEmail(
        invoiceOverdueEmail(admin.email, {
          schoolName: invoice.school.name,
          number: invoice.number,
          total,
          dueOn: format(invoice.dueDate, "d MMM yyyy"),
          daysOverdue,
          pdf,
          fileName,
          ...howToPay,
        }),
        { kind: "invoice-overdue", userId: admin.id, schoolId: invoice.schoolId }
      );
      sent += 1;
    } catch (err) {
      console.error(`[invoice] failed to email overdue reminder for ${invoice.number} to ${admin.id}`, err);
    }
  }
  return sent;
}

/** A data change made by a daily job, in the audit log (the job has no session). */
async function systemAudit(data: { entityType: string; entityId: string; entityLabel: string; after?: object; description: string; schoolId: string }) {
  await prisma.auditLog.create({
    data: {
      schoolId: data.schoolId,
      userId: null,
      userName: SYSTEM_ACTOR,
      userRole: "SYSTEM",
      action: "CREATE",
      entityType: data.entityType,
      entityId: data.entityId,
      entityLabel: data.entityLabel,
      newValue: data.after ? (JSON.parse(JSON.stringify(data.after)) as Prisma.InputJsonValue) : undefined,
      description: data.description,
    },
  });
}

/**
 * Daily job, two parts:
 * 1. When automatic invoicing is on: for each paying school whose plan ends
 *    within the configured days and has no invoice for the next period yet,
 *    raise one (due on the day the plan ends) and email it.
 * 2. For every unpaid invoice 3, 7 or 14 days past due, email the nearest
 *    reminder not sent yet (a missed day sends it late, once).
 */
export async function runInvoiceJobs() {
  const settings = await getPlatformSettings();
  const now = new Date();
  const created: string[] = [];

  if (settings.autoInvoice) {
    const prices = await getPriceList();
    const schools = await prisma.school.findMany({
      where: {
        isActive: true,
        planIsTrial: false,
        deletionScheduledAt: null,
        planExpiresAt: { gt: now, lte: addDays(now, settings.autoInvoiceDaysBefore) },
      },
      select: { id: true, name: true, plan: true, billingCycle: true, customPrice: true, planExpiresAt: true },
    });
    for (const school of schools) {
      const planEnds = school.planExpiresAt!;
      // The next period starts the day after the plan ends (dates are stored at UTC midnight).
      const startDay = format(addDays(planEnds, 1), "yyyy-MM-dd");
      const periodStart = new Date(`${startDay}T00:00:00.000Z`);
      const existing = await prisma.invoice.count({ where: { schoolId: school.id, status: { not: "VOID" }, periodEnd: { gte: periodStart } } });
      if (existing > 0) continue;
      const { periodEnd } = nextPeriod(school.billingCycle, periodStart);
      const invoice = await prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.create({
          data: {
            number: await nextInvoiceNumber(tx),
            schoolId: school.id,
            plan: school.plan,
            cycle: school.billingCycle,
            periodStart,
            periodEnd: new Date(`${format(periodEnd, "yyyy-MM-dd")}T00:00:00.000Z`),
            dueDate: new Date(`${format(planEnds, "yyyy-MM-dd")}T00:00:00.000Z`),
            amount: cyclePrice(school, prices),
            gstRate: settings.gstRate,
            autoCreated: true,
          },
        });
        return invoice;
      });
      await systemAudit({
        entityType: "Invoice",
        entityId: invoice.id,
        entityLabel: invoice.number,
        after: invoice,
        description: "Raised automatically before the plan ends",
        schoolId: school.id,
      });
      await sendInvoice(invoice.id);
      created.push(`${school.name}: ${invoice.number}`);
    }
  }

  const reminded: string[] = [];
  const overdue = await prisma.invoice.findMany({
    where: { status: "UNPAID", dueDate: { lte: addDays(now, -OVERDUE_REMINDER_DAYS[0]) }, school: { isActive: true } },
    select: { id: true, number: true, dueDate: true, remindersSent: true },
  });
  for (const invoice of overdue) {
    const days = differenceInCalendarDays(now, invoice.dueDate);
    const due = [...OVERDUE_REMINDER_DAYS].reverse().find((d) => days >= d);
    if (due === undefined || invoice.remindersSent.includes(String(due))) continue;
    const sent = await sendOverdueReminder(invoice.id, days);
    // Mark this reminder and the earlier ones, so a late run never sends two at once.
    const keys = OVERDUE_REMINDER_DAYS.filter((d) => d <= due).map(String);
    await prisma.invoice.update({ where: { id: invoice.id }, data: { remindersSent: [...new Set([...invoice.remindersSent, ...keys])] } });
    if (sent) reminded.push(`${invoice.number} (${days} days)`);
  }

  return { autoInvoice: settings.autoInvoice, created, reminded };
}
