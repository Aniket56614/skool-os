import "server-only";

import type { FeePaymentMode, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { outstandingAmount } from "@/lib/fees";
import {
  bucketer,
  bump,
  dateRange,
  daysBetween,
  deltaRel,
  fullName,
  isoDay,
  longDay,
  money,
  moneyCompact,
  percent,
  plural,
  previousRange,
  rangeLabel,
  ranked,
  todayUtc,
} from "../helpers";
import type { ReportInsight, ReportDefinition, Signal } from "../types";

const PAYMENT_MODES: FeePaymentMode[] = ["CASH", "CHEQUE", "BANK_TRANSFER", "UPI", "CARD", "ONLINE_GATEWAY"];
const COLLECTED: Prisma.EnumFeePaymentStatusFilter = { in: ["SUCCESS", "PARTIALLY_REFUNDED"] };

export function modeLabel(mode: string): string {
  const s = mode.replace(/_/g, " ").toLowerCase();
  return mode === "UPI" ? "UPI" : s.charAt(0).toUpperCase() + s.slice(1);
}

export const feeCollectionReport: ReportDefinition = {
  key: "fee-collection",
  title: "Fee Collection",
  description: "Money received in a period — pace against the previous period, by day, payment mode and class.",
  answers: ["Are we collecting faster than last month?", "Which days and modes bring in the most?", "Which classes have paid?"],
  category: "Finance",
  permission: "fees.view",
  filters: [
    { name: "from", label: "From", type: "date", default: "monthStart" },
    { name: "to", label: "To", type: "date", default: "today" },
    { name: "classId", label: "Class", type: "select", source: "classes" },
    { name: "mode", label: "Payment mode", type: "select", source: "payMode" },
    { name: "minAmount", label: "Min. amount (₹)", type: "number", placeholder: "Any" },
  ],
  async run({ schoolId, params }) {
    const range = dateRange(params);
    const prevRange = previousRange(range);
    const mode = PAYMENT_MODES.find((m) => m === params.mode);
    const classId = params.classId || undefined;
    const minAmount = Number(params.minAmount) > 0 ? Number(params.minAmount) : undefined;
    const base: Prisma.FeePaymentWhereInput = {
      schoolId,
      status: COLLECTED,
      ...(mode ? { mode } : {}),
      ...(classId ? { student: { classId } } : {}),
      ...(minAmount ? { amount: { gte: minAmount } } : {}),
    };

    const [payments, prevAgg] = await Promise.all([
      prisma.feePayment.findMany({
        where: { ...base, paymentDate: { gte: range.from, lte: range.to } },
        include: { student: { include: { class: true, section: true } }, receipt: true },
        orderBy: { paymentDate: "desc" },
      }),
      prisma.feePayment.aggregate({ where: { ...base, paymentDate: { gte: prevRange.from, lte: prevRange.to } }, _sum: { amount: true }, _count: true }),
    ]);

    const { keyOf, buckets, unit } = bucketer(range);
    const byBucket = new Map<string, number>();
    const byMode = new Map<string, number>();
    const byClass = new Map<string, number>();
    const payers = new Set<string>();
    let total = 0;
    for (const p of payments) {
      const amt = Number(p.amount);
      total += amt;
      bump(byBucket, keyOf(p.paymentDate), amt);
      bump(byMode, p.mode, amt);
      bump(byClass, p.student.class.name, amt);
      payers.add(p.studentId);
    }
    const prevTotal = Number(prevAgg._sum.amount ?? 0);
    const avg = payments.length ? total / payments.length : 0;
    const digital = total - (byMode.get("CASH") ?? 0) - (byMode.get("CHEQUE") ?? 0);

    const insights: ReportInsight[] = [];
    if (payments.length === 0) {
      insights.push({ signal: "warn", title: "No collections in this period", detail: "Widen the date range or check the filters." });
    } else {
      if (prevTotal > 0) {
        const change = Math.round(((total - prevTotal) / prevTotal) * 100);
        insights.push({
          signal: change >= 0 ? "good" : "warn",
          title: change >= 0 ? `Collections are ${change}% ahead of the previous period` : `Collections are ${Math.abs(change)}% behind the previous period`,
          detail: `${money(total)} received against ${money(prevTotal)} over ${rangeLabel(prevRange)}.`,
        });
      }
      const [bestKey, bestAmt] = ranked(byBucket)[0];
      const best = buckets.find((b) => b.key === bestKey);
      if (best && byBucket.size > 1) {
        insights.push({
          signal: "info",
          title: `Best ${unit}: ${best.label}`,
          detail: `${money(bestAmt)} received — ${percent(bestAmt, total)}% of the period's total.`,
        });
      }
      const [topMode, topModeAmt] = ranked(byMode)[0];
      insights.push({
        signal: "info",
        title: `${percent(digital, total)}% collected digitally`,
        detail: `${modeLabel(topMode)} is the most used mode (${percent(topModeAmt, total)}% of value). Cash and cheque make up the rest.`,
      });
      if (!classId && byClass.size > 1) {
        const [topClass, topClassAmt] = ranked(byClass)[0];
        insights.push({ signal: "neutral", title: `${topClass} paid the most`, detail: `${money(topClassAmt)} from ${topClass}, ${percent(topClassAmt, total)}% of all collections.` });
      }
    }

    return {
      columns: [
        { key: "date", label: "Date", format: "date" },
        { key: "receipt", label: "Receipt", secondary: true },
        { key: "admissionNumber", label: "Adm. No.", secondary: true },
        { key: "student", label: "Student", linkKey: "href" },
        { key: "class", label: "Class" },
        { key: "mode", label: "Mode" },
        { key: "reference", label: "Reference", secondary: true },
        { key: "amount", label: "Amount", format: "money", align: "right" },
      ],
      rows: payments.map((p) => ({
        date: isoDay(p.paymentDate),
        receipt: p.receipt?.receiptNumber ?? "",
        admissionNumber: p.student.admissionNumber,
        student: fullName(p.student),
        href: `/fees/students/${p.studentId}`,
        class: `${p.student.class.name} ${p.student.section.name}`,
        mode: modeLabel(p.mode),
        reference: p.referenceNumber ?? "",
        amount: Number(p.amount),
      })),
      totals: { date: "Total", amount: Math.round(total * 100) / 100 },
      kpis: [
        { label: "Collected", value: moneyCompact(total), hint: money(total), delta: deltaRel(total, prevTotal, "vs previous period") },
        { label: "Payments", value: payments.length.toLocaleString("en-IN"), delta: deltaRel(payments.length, prevAgg._count, "vs previous period") },
        { label: "Families paying", value: payers.size.toLocaleString("en-IN"), hint: `Average payment ${money(avg)}` },
        { label: "Digital share", value: `${percent(digital, total) ?? 0}%`, hint: "UPI, card, bank & online" },
      ],
      insights,
      charts: [
        {
          id: "pace",
          kind: "columns",
          title: unit === "day" ? "Collected per day" : unit === "week" ? "Collected per week" : "Collected per month",
          format: "money",
          wide: true,
          points: buckets.map((b) => ({ label: b.label, value: Math.round(byBucket.get(b.key) ?? 0) })),
        },
        {
          id: "modes",
          kind: "ranked",
          title: "By payment mode",
          format: "money",
          items: ranked(byMode).map(([m, v]) => ({ label: modeLabel(m), value: Math.round(v), sublabel: `${percent(v, total)}%` })),
        },
        {
          id: "classes",
          kind: "ranked",
          title: "By class",
          format: "money",
          items: ranked(byClass).slice(0, 12).map(([c, v]) => ({ label: c, value: Math.round(v) })),
        },
      ],
      scope: [rangeLabel(range), `Compared with ${rangeLabel(prevRange)}`],
      note: "Refunded amounts are not deducted; partially refunded payments appear at their original value.",
    };
  },
};

const AGEING = [
  { value: "notDue", label: "Not yet due", signal: "info" as Signal },
  { value: "0-30", label: "1–30 days overdue", signal: "warn" as Signal },
  { value: "31-60", label: "31–60 days overdue", signal: "warn" as Signal },
  { value: "61-90", label: "61–90 days overdue", signal: "bad" as Signal },
  { value: "90+", label: "90+ days overdue", signal: "bad" as Signal },
];

function ageingBucket(daysOverdue: number): string {
  if (daysOverdue <= 0) return "notDue";
  if (daysOverdue <= 30) return "0-30";
  if (daysOverdue <= 60) return "31-60";
  if (daysOverdue <= 90) return "61-90";
  return "90+";
}

export const outstandingFeesReport: ReportDefinition = {
  key: "outstanding-fees",
  title: "Outstanding Fees",
  description: "Who owes what, how long it has been overdue, and where to follow up first.",
  answers: ["Who should we call first?", "How old are our dues?", "What share of this year's fees is collected?"],
  category: "Finance",
  permission: "fees.view",
  filters: [
    { name: "classId", label: "Class", type: "select", source: "classes" },
    {
      name: "ageing",
      label: "Ageing",
      type: "select",
      options: AGEING.map(({ value, label }) => ({ value, label })),
    },
    { name: "overdueOnly", label: "Overdue only", type: "select", source: "yesNo" },
    { name: "minAmount", label: "Min. balance (₹)", type: "number", placeholder: "Any" },
  ],
  async run({ schoolId, params, academicYearId }) {
    const today = todayUtc();
    const classId = params.classId || undefined;
    const overdueOnly = params.overdueOnly === "yes";
    const minAmount = Number(params.minAmount) > 0 ? Number(params.minAmount) : 0;
    const scoped = classId ? { student: { classId } } : {};

    const [items, yearAgg] = await Promise.all([
      prisma.studentFeeItem.findMany({
        where: {
          schoolId,
          status: { in: ["PENDING", "PARTIAL", "OVERDUE"] },
          ...scoped,
          ...(overdueOnly ? { dueDate: { lt: today } } : {}),
        },
        select: { studentId: true, dueDate: true, amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true },
      }),
      academicYearId
        ? prisma.studentFeeItem.aggregate({
            where: { schoolId, academicYearId, status: { not: "WAIVED" }, ...scoped },
            _sum: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true },
          })
        : Promise.resolve(null),
    ]);

    type Due = { balance: number; count: number; overdue: number; overdueAmount: number; oldestDue: Date; maxDaysOverdue: number };
    const perStudent = new Map<string, Due>();
    for (const item of items) {
      const balance = outstandingAmount(item);
      if (balance <= 0) continue;
      const e = perStudent.get(item.studentId) ?? { balance: 0, count: 0, overdue: 0, overdueAmount: 0, oldestDue: item.dueDate, maxDaysOverdue: 0 };
      e.balance += balance;
      e.count += 1;
      if (item.dueDate < today) {
        e.overdue += 1;
        e.overdueAmount += balance;
        e.maxDaysOverdue = Math.max(e.maxDaysOverdue, daysBetween(item.dueDate, today));
      }
      if (item.dueDate < e.oldestDue) e.oldestDue = item.dueDate;
      perStudent.set(item.studentId, e);
    }

    const students = await prisma.student.findMany({
      where: { schoolId, id: { in: [...perStudent.keys()] } },
      include: {
        class: true,
        section: true,
        guardians: { where: { isPrimary: true }, take: 1, include: { guardian: { select: { firstName: true, lastName: true, phone: true } } } },
      },
    });

    const all = students.map((s) => {
      const e = perStudent.get(s.id)!;
      const bucket = ageingBucket(e.maxDaysOverdue);
      const g = s.guardians[0]?.guardian;
      return {
        admissionNumber: s.admissionNumber,
        student: fullName(s),
        href: `/fees/students/${s.id}`,
        class: `${s.class.name} ${s.section.name}`,
        className: s.class.name,
        guardian: g ? `${fullName(g)} · ${g.phone}` : null,
        installments: e.count,
        oldestDue: isoDay(e.oldestDue),
        daysOverdue: e.maxDaysOverdue,
        ageing: AGEING.find((a) => a.value === bucket)!.label,
        bucket,
        overdueAmount: Math.round(e.overdueAmount),
        outstanding: Math.round(e.balance),
        _flag: e.maxDaysOverdue > 60 ? 1 : null,
      };
    });
    const rows = all
      .filter((r) => r.outstanding >= minAmount && (!params.ageing || r.bucket === params.ageing))
      .sort((a, b) => b.outstanding - a.outstanding);

    const total = rows.reduce((s, r) => s + r.outstanding, 0);
    const overdueTotal = rows.reduce((s, r) => s + r.overdueAmount, 0);
    const billed = yearAgg
      ? Number(yearAgg._sum.amount ?? 0) - Number(yearAgg._sum.concessionAmount ?? 0) + Number(yearAgg._sum.lateFeeAmount ?? 0)
      : 0;
    const paid = Number(yearAgg?._sum.paidAmount ?? 0);
    const collectionRate = percent(paid, billed);

    const byBucket = new Map<string, number>();
    const byClass = new Map<string, number>();
    for (const r of rows) {
      bump(byBucket, r.bucket, r.outstanding);
      bump(byClass, r.className, r.outstanding);
    }

    const insights: ReportInsight[] = [];
    if (rows.length === 0) {
      insights.push({ signal: "good", title: "Nothing outstanding", detail: "No student matching these filters owes fees." });
    } else {
      const top10 = rows.slice(0, 10).reduce((s, r) => s + r.outstanding, 0);
      if (rows.length > 10) {
        insights.push({
          signal: "info",
          title: `The top 10 balances are ${percent(top10, total)}% of all dues`,
          detail: `Following up with these ${plural(10, "family", "families")} recovers ${money(top10)} — start at the top of the table.`,
        });
      }
      const old = rows.filter((r) => r.daysOverdue > 90);
      if (old.length) {
        insights.push({
          signal: "bad",
          title: `${plural(old.length, "student")} overdue by more than 90 days`,
          detail: `${money(old.reduce((s, r) => s + r.outstanding, 0))} is at risk of becoming hard to recover. Consider a meeting with these families.`,
        });
      }
      if (!classId && byClass.size > 1) {
        const [c, v] = ranked(byClass)[0];
        insights.push({ signal: "warn", title: `${c} carries the most dues`, detail: `${money(v)} — ${percent(v, total)}% of everything outstanding.` });
      }
      if (collectionRate !== null) {
        insights.push({
          signal: collectionRate >= 85 ? "good" : collectionRate >= 65 ? "warn" : "bad",
          title: `${collectionRate}% of this year's fees collected`,
          detail: `${money(paid)} of ${money(billed)} billed so far (after concessions).`,
        });
      }
    }

    return {
      columns: [
        { key: "admissionNumber", label: "Adm. No.", secondary: true },
        { key: "student", label: "Student", linkKey: "href" },
        { key: "class", label: "Class" },
        { key: "guardian", label: "Primary guardian", secondary: true },
        { key: "installments", label: "Open items", format: "number", align: "right", secondary: true },
        { key: "oldestDue", label: "Oldest due", format: "date" },
        { key: "daysOverdue", label: "Days overdue", format: "number", align: "right", scale: { good: 0, warn: 60, higherIsBetter: false } },
        { key: "overdueAmount", label: "Overdue", format: "money", align: "right" },
        { key: "outstanding", label: "Outstanding", format: "money", align: "right" },
      ],
      rows,
      totals: { admissionNumber: "Total", overdueAmount: overdueTotal, outstanding: total },
      kpis: [
        { label: "Total outstanding", value: moneyCompact(total), hint: money(total) },
        { label: "Overdue now", value: moneyCompact(overdueTotal), signal: overdueTotal > 0 ? "bad" : "good", hint: `${percent(overdueTotal, total) ?? 0}% of outstanding` },
        { label: "Students with dues", value: rows.length.toLocaleString("en-IN"), hint: rows.length ? `Average ${money(total / rows.length)}` : undefined },
        {
          label: "Collected this year",
          value: collectionRate === null ? "—" : `${collectionRate}%`,
          signal: collectionRate === null ? undefined : collectionRate >= 85 ? "good" : collectionRate >= 65 ? "warn" : "bad",
          hint: "Paid ÷ billed after concessions",
        },
      ],
      insights,
      charts: [
        {
          id: "ageing",
          kind: "segments",
          title: "Ageing of dues",
          description: "Outstanding amount by how long the oldest item is overdue",
          format: "money",
          items: AGEING.map((a) => ({ label: a.label, value: Math.round(byBucket.get(a.value) ?? 0), signal: a.signal })),
        },
        {
          id: "classes",
          kind: "ranked",
          title: "Outstanding by class",
          format: "money",
          items: ranked(byClass).slice(0, 12).map(([c, v]) => ({ label: c, value: Math.round(v) })),
        },
      ],
      flagLabel: "Overdue 60+ days",
      scope: [`As of ${longDay(today)}`],
      note: "Sorted highest balance first. Balances include concessions and any late fees already applied.",
    };
  },
};
