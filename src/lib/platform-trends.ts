import "server-only";

import { addMonths, differenceInCalendarDays, endOfMonth, format, startOfMonth } from "date-fns";
import { prisma } from "@/lib/db";
import { GATED_MODULES, effectiveModules } from "@/lib/plans";

/**
 * Twelve-month trends for the Platform Insights page. Months run in server
 * time; each series is a handful of queries bucketed in memory.
 */

export type Month = { start: Date; end: Date; label: string; fullLabel: string };
export type Series = { label: string; fullLabel: string; value: number }[];

export function lastMonths(count = 12, now = new Date()): Month[] {
  return Array.from({ length: count }, (_, i) => {
    const start = startOfMonth(addMonths(now, i - count + 1));
    return { start, end: endOfMonth(start), label: format(start, "MMM"), fullLabel: format(start, "MMMM yyyy") };
  });
}

function bucket(months: Month[], dates: Date[]): Series {
  return months.map((m) => ({ label: m.label, fullLabel: m.fullLabel, value: dates.filter((d) => d >= m.start && d <= m.end).length }));
}

/** Revenue trends from paid invoices (before GST): cash collected per month, and revenue earned per month. */
export async function revenueTrends(months: Month[]) {
  const from = months[0].start;
  const paid = await prisma.invoice.findMany({
    where: { status: "PAID", OR: [{ paidAt: { gte: from } }, { periodEnd: { gte: from } }] },
    select: { amount: true, paidAt: true, periodStart: true, periodEnd: true },
  });

  const collected: Series = months.map((m) => ({
    label: m.label,
    fullLabel: m.fullLabel,
    value: paid.filter((i) => i.paidAt && i.paidAt >= m.start && i.paidAt <= m.end).reduce((sum, i) => sum + Number(i.amount), 0),
  }));

  // Earned: each paid invoice spread evenly over the days of its period, so a
  // yearly invoice counts a twelfth in each month rather than all at once.
  const earned: Series = months.map((m) => {
    let value = 0;
    for (const i of paid) {
      const days = differenceInCalendarDays(i.periodEnd, i.periodStart) + 1;
      if (days <= 0) continue;
      const overlapStart = i.periodStart > m.start ? i.periodStart : m.start;
      const overlapEnd = i.periodEnd < m.end ? i.periodEnd : m.end;
      const overlap = differenceInCalendarDays(overlapEnd, overlapStart) + 1;
      if (overlap > 0) value += (Number(i.amount) * overlap) / days;
    }
    return { label: m.label, fullLabel: m.fullLabel, value: Math.round(value) };
  });

  return { collected, earned };
}

/** Schools joining and leaving, and how trials end, from the plan history (which survives deletion). */
export async function growthTrends(months: Month[]) {
  const from = months[0].start;
  const events = await prisma.schoolPlanEvent.findMany({
    where: { createdAt: { gte: from }, kind: { in: ["CREATED", "TRIAL_STARTED", "CONVERTED", "DEACTIVATED", "REACTIVATED", "DELETED"] } },
    select: { kind: true, createdAt: true, schoolId: true },
  });
  const at = (kinds: string[]) => events.filter((e) => kinds.includes(e.kind)).map((e) => e.createdAt);
  // A trial counts as a new school when it starts; converting it later isn't a second join.
  const joined = bucket(months, at(["CREATED", "TRIAL_STARTED"]));
  const left = bucket(months, at(["DEACTIVATED"]));
  const trialsStarted = at(["TRIAL_STARTED"]).length;
  const converted = at(["CONVERTED"]).length;
  return {
    joined,
    left,
    totals: {
      joined: joined.reduce((s, m) => s + m.value, 0),
      left: left.reduce((s, m) => s + m.value, 0),
      reactivated: at(["REACTIVATED"]).length,
      trialsStarted,
      converted,
    },
  };
}

/** Where each gated module stands across active schools: switched on, and actually used. */
export async function moduleAdoption() {
  const schools = await prisma.school.findMany({
    where: { isActive: true },
    select: { id: true, plan: true, planExpiresAt: true, extraModules: true, disabledModules: true },
  });
  const ids = schools.map((s) => s.id);
  const where = { schoolId: { in: ids } };
  const by = { by: ["schoolId"] as ["schoolId"], where, _count: { _all: true } } as const;
  // Two batches of grouped counts (the pooler is small).
  const [exams, syllabus, messages, admissions, certificates, routes] = await Promise.all([
    prisma.exam.groupBy(by),
    prisma.syllabusUnit.groupBy(by),
    prisma.message.groupBy(by),
    prisma.admissionEnquiry.groupBy(by),
    prisma.certificate.groupBy(by),
    prisma.transportRoute.groupBy(by),
  ]);
  const [books, payroll, labs, alerts] = await Promise.all([
    prisma.libraryBook.groupBy(by),
    prisma.payrollRun.groupBy(by),
    prisma.lab.groupBy(by),
    prisma.alert.groupBy(by),
  ]);
  const usedBy: Record<string, Set<string>> = {
    exams: new Set(exams.map((r) => r.schoolId)),
    academics: new Set(syllabus.map((r) => r.schoolId)),
    messages: new Set(messages.map((r) => r.schoolId)),
    admissions: new Set(admissions.map((r) => r.schoolId)),
    certificates: new Set(certificates.map((r) => r.schoolId)),
    transport: new Set(routes.map((r) => r.schoolId)),
    library: new Set(books.map((r) => r.schoolId)),
    payroll: new Set(payroll.map((r) => r.schoolId)),
    labs: new Set(labs.map((r) => r.schoolId)),
    alerts: new Set(alerts.map((r) => r.schoolId)),
  };
  const enabled = new Map(schools.map((s) => [s.id, new Set(effectiveModules(s))]));
  return {
    schoolCount: schools.length,
    modules: GATED_MODULES.map((m) => {
      const on = schools.filter((s) => enabled.get(s.id)!.has(m.key));
      const tracked = m.key in usedBy;
      return {
        key: m.key,
        label: m.label,
        enabled: on.length,
        // Only for modules whose use leaves records behind; null = can't tell from data.
        using: tracked ? on.filter((s) => usedBy[m.key].has(s.id)).length : null,
      };
    }),
  };
}
