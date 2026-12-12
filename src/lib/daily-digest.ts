import "server-only";

import { prisma } from "@/lib/db";
import { paragraph, renderEmail, section, sendEmail } from "@/lib/email";
import { deviceReachableAppUrl } from "@/lib/app-url";
import { notifyUsers } from "@/lib/notifications";
import { coverDay } from "@/lib/substitutions";
import { addDays, dayKey, longDay, schoolToday } from "@/lib/school-day";

/** Roles that get the end-of-day summary (each can switch it off in Account Settings). */
export const DIGEST_ROLES = ["PRINCIPAL", "VICE_PRINCIPAL", "SCHOOL_ADMIN"] as const;

export type Digest = {
  date: Date;
  isSchoolDay: boolean;
  attendance: { present: number; absent: number; late: number; marked: number; students: number; sectionsMarked: number; sections: number };
  staffAway: { name: string; reason: string }[];
  uncoveredPeriods: number;
  fees: { collected: number; payments: number };
  alerts: { open: number; critical: string[] };
  seriousConcerns: number;
  approvals: { label: string; count: number }[];
  tomorrow: string[];
};

/** Everything a principal wants to know at the end of the school day, in numbers. */
export async function buildDigest(schoolId: string, date = schoolToday()): Promise<Digest> {
  const tomorrow = addDays(date, 1);
  const [school, attendance, students, sections, markedSections, payments] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } }),
    prisma.studentAttendance.groupBy({ by: ["status"], where: { schoolId, date }, _count: { _all: true } }),
    prisma.student.count({ where: { schoolId, status: "ACTIVE" } }),
    prisma.section.count({ where: { schoolId, students: { some: { status: "ACTIVE" } } } }),
    prisma.studentAttendance.groupBy({ by: ["sectionId"], where: { schoolId, date } }),
    prisma.feePayment.aggregate({ where: { schoolId, paymentDate: date, status: { in: ["SUCCESS", "PARTIALLY_REFUNDED"] } }, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  const holiday = await prisma.holiday.findFirst({ where: { schoolId, date }, select: { id: true } });
  const isSchoolDay = (school?.workingDays ?? [1, 2, 3, 4, 5, 6]).includes(date.getUTCDay()) && !holiday;
  const by = (s: string) => attendance.find((a) => a.status === s)?._count._all ?? 0;

  const cover = await coverDay(schoolId, date);

  const [openAlerts, critical, concerns, staffLeave, studentLeave, refunds, applied, plans, certs, concessions] = await Promise.all([
    prisma.alert.count({ where: { schoolId, status: "OPEN" } }),
    prisma.alert.findMany({ where: { schoolId, status: "OPEN", severity: "CRITICAL" }, orderBy: { updatedAt: "desc" }, take: 3, select: { message: true } }),
    prisma.conductRecord.count({ where: { schoolId, kind: "CONCERN", severity: "HIGH", occurredOn: date } }),
    prisma.leaveRequest.count({ where: { schoolId, status: "PENDING" } }),
    prisma.studentLeaveRequest.count({ where: { schoolId, status: "PENDING" } }),
    prisma.feeRefund.count({ where: { schoolId, status: "PENDING" } }),
    prisma.admissionEnquiry.count({ where: { schoolId, stage: "APPLIED" } }),
    prisma.lessonPlan.count({ where: { schoolId, status: "SUBMITTED" } }),
    prisma.certificateRequest.count({ where: { schoolId, status: "PENDING" } }),
    prisma.concessionRequest.count({ where: { schoolId, status: "PENDING" } }),
  ]);

  const [events, exams, ptms, tomorrowHoliday] = await Promise.all([
    prisma.schoolEvent.findMany({ where: { schoolId, startDate: { lte: tomorrow }, endDate: { gte: tomorrow } }, select: { title: true } }),
    prisma.exam.findMany({ where: { schoolId, status: { not: "DRAFT" }, startDate: { lte: tomorrow }, endDate: { gte: tomorrow } }, select: { name: true } }),
    prisma.ptmSession.findMany({ where: { schoolId, date: tomorrow }, select: { title: true } }),
    prisma.holiday.findFirst({ where: { schoolId, date: tomorrow }, select: { name: true } }),
  ]);

  return {
    date,
    isSchoolDay,
    attendance: { present: by("PRESENT") + by("LATE") + by("HALF_DAY"), absent: by("ABSENT"), late: by("LATE"), marked: attendance.reduce((n, a) => n + a._count._all, 0), students, sectionsMarked: markedSections.length, sections },
    staffAway: cover.absent.map((a) => ({ name: a.name, reason: a.reason })),
    uncoveredPeriods: cover.slots.filter((s) => !s.substitution).length,
    fees: { collected: Number(payments._sum.amount ?? 0), payments: payments._count._all },
    alerts: { open: openAlerts, critical: critical.map((c) => c.message) },
    seriousConcerns: concerns,
    approvals: [
      { label: "staff leave", count: staffLeave },
      { label: "student leave", count: studentLeave },
      { label: "fee refunds", count: refunds },
      { label: "fee concessions", count: concessions },
      { label: "certificate requests", count: certs },
      { label: "admission decisions", count: applied },
      { label: "lesson plans", count: plans },
    ].filter((a) => a.count > 0),
    tomorrow: [
      ...(tomorrowHoliday ? [`Holiday: ${tomorrowHoliday.name}`] : []),
      ...exams.map((e) => `Exam: ${e.name}`),
      ...ptms.map((p) => `Parent–teacher meeting: ${p.title}`),
      ...events.map((e) => e.title),
    ],
  };
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** The digest as short lines: the same text goes into the email and the in-app notification. */
export function digestLines(d: Digest): { heading: string; lines: string[] }[] {
  const a = d.attendance;
  const pct = a.marked ? Math.round((a.present / a.marked) * 100) : null;
  const pendingTotal = d.approvals.reduce((n, x) => n + x.count, 0);
  return [
    {
      heading: "Attendance",
      lines: !d.isSchoolDay && a.marked === 0
        ? ["No school today."]
        : [
            pct === null ? "Not marked in any class yet." : `${pct}% present: ${a.present} of ${a.marked} students marked${a.absent ? `, ${a.absent} absent` : ""}${a.late ? `, ${a.late} late` : ""}.`,
            a.sections && a.sectionsMarked < a.sections ? `${a.sections - a.sectionsMarked} of ${a.sections} sections didn't mark attendance.` : null,
          ].filter((l): l is string => !!l),
    },
    {
      heading: "Staff",
      lines: d.staffAway.length
        ? [`${d.staffAway.length} away: ${d.staffAway.map((s) => `${s.name} (${s.reason})`).join(", ")}.`, d.uncoveredPeriods ? `${d.uncoveredPeriods} period${d.uncoveredPeriods === 1 ? "" : "s"} had no cover arranged.` : "All their periods were covered."]
        : ["Everyone was in."],
    },
    { heading: "Fees", lines: [d.fees.payments ? `${inr(d.fees.collected)} collected in ${d.fees.payments} payment${d.fees.payments === 1 ? "" : "s"}.` : "No payments recorded today."] },
    {
      heading: "Needs your attention",
      lines: [
        d.alerts.open ? `${d.alerts.open} open alert${d.alerts.open === 1 ? "" : "s"}${d.alerts.critical.length ? `, including: ${d.alerts.critical.join(" · ")}` : ""}.` : "No open alerts.",
        d.seriousConcerns ? `${d.seriousConcerns} serious behaviour concern${d.seriousConcerns === 1 ? "" : "s"} logged today.` : null,
        pendingTotal ? `${pendingTotal} waiting for a decision: ${d.approvals.map((x) => `${x.count} ${x.label}`).join(", ")}.` : "Nothing waiting for approval.",
      ].filter((l): l is string => !!l),
    },
    { heading: "Tomorrow", lines: d.tomorrow.length ? d.tomorrow : ["Nothing special on the calendar."] },
  ];
}

export function digestEmail(to: string, schoolName: string, firstName: string, d: Digest) {
  const sections = digestLines(d);
  const base = deviceReachableAppUrl();
  const subject = `${schoolName}: today at a glance (${longDay(d.date)})`;
  const text = [
    `Good evening ${firstName},`,
    "",
    `Here's how ${longDay(d.date)} went at ${schoolName}.`,
    "",
    ...sections.flatMap((s) => [s.heading.toUpperCase(), ...s.lines.map((l) => `• ${l}`), ""]),
    `Open your approvals: ${base}/approvals`,
    `Open the dashboard: ${base}/dashboard`,
    "",
    "You get this summary as a school leader. Switch it off in Account Settings.",
  ].join("\n");
  const html = renderEmail({
    preheader: `${d.attendance.present} present, ${d.attendance.absent} absent · ${d.fees.payments ? `${inr(d.fees.collected)} collected` : "no payments today"}`,
    eyebrow: schoolName,
    heading: `Today at a glance — ${longDay(d.date)}`,
    content: [paragraph(`Good evening ${firstName}, here's how the day went.`), ...sections.map((s) => section(s.heading, s.lines))],
    cta: { label: "Open approvals", url: `${base}/approvals` },
    secondary: { label: "Dashboard", url: `${base}/dashboard` },
    footer: "You get this summary as a school leader. Switch it off in Account Settings.",
  });
  return { to, subject, text, html };
}

/**
 * Sends today's summary to every opted-in leader of a school (email + an
 * in-app notification). A leader who already got today's email is skipped,
 * so reruns are harmless. `onlyUserId` sends just one (the "send me one now" button).
 */
export async function runDailyDigest(schoolId: string, opts: { onlyUserId?: string; force?: boolean } = {}) {
  const today = schoolToday();
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
  if (!school) return { sent: 0, skipped: 0 };
  const leaders = await prisma.user.findMany({
    where: { schoolId, isActive: true, role: { in: [...DIGEST_ROLES] }, ...(opts.onlyUserId ? { id: opts.onlyUserId } : { dailyDigest: true }) },
    select: { id: true, email: true, name: true, staff: { select: { firstName: true } } },
  });
  if (leaders.length === 0) return { sent: 0, skipped: 0 };

  const digest = await buildDigest(schoolId, today);
  // Nothing happened (a holiday with no attendance, payments or pending work): don't send an empty summary.
  if (!opts.force && !digest.isSchoolDay && digest.attendance.marked === 0 && digest.fees.payments === 0 && digest.approvals.length === 0) {
    return { sent: 0, skipped: leaders.length, reason: "not a school day" };
  }

  const already = opts.force
    ? new Set<string>()
    : new Set(
        (await prisma.emailLog.findMany({ where: { kind: "daily-digest", schoolId, status: "SENT", createdAt: { gte: new Date(`${dayKey(today)}T00:00:00+05:30`) }, userId: { in: leaders.map((l) => l.id) } }, select: { userId: true } })).map((e) => e.userId)
      );
  let sent = 0;
  let failed = 0;
  for (const u of leaders) {
    if (already.has(u.id)) continue;
    const firstName = u.staff?.firstName ?? u.name?.split(" ")[0] ?? "there";
    try {
      await sendEmail(digestEmail(u.email, school.name, firstName, digest), { kind: "daily-digest", userId: u.id, schoolId, from: "school" });
      sent++;
    } catch (err) {
      failed++;
      console.error(`[daily-digest] email to ${u.id} failed`, err);
    }
  }
  const sections = digestLines(digest);
  await notifyUsers({
    schoolId,
    category: "GENERAL",
    title: `Today at a glance · ${longDay(today)}`,
    body: sections
      .filter((s) => s.heading !== "Tomorrow")
      .map((s) => s.lines[0])
      .join(" "),
    userIds: leaders.filter((u) => !already.has(u.id)).map((u) => u.id),
    relatedEntityType: "Approvals",
    event: "digest",
  });
  return { sent, failed, skipped: already.size };
}
