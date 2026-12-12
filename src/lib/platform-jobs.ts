import "server-only";

import { addDays, format, startOfISOWeek } from "date-fns";
import { prisma } from "@/lib/db";
import { deviceReachableAppUrl } from "@/lib/app-url";
import { roleCan } from "@/lib/rbac";
import { sendEmail, setupNudgeEmail, weeklyDigestEmail } from "@/lib/email";
import { notifySuperAdmins } from "@/lib/platform-notify";
import { ONBOARDING_STEPS, activeHeadcounts, healthFor, limitsNearlyFull, onboardingFor, storageUsedBytes, type OnboardingKey } from "@/lib/platform-insights";
import { isPlanLapsed } from "@/lib/plans";
import { getPlatformSettings } from "@/lib/platform-settings";
import { personLabel } from "@/lib/audit";
import { schoolTodayKey } from "@/lib/homework";

const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Schools at a plan limit (daily)
// ---------------------------------------------------------------------------

/** Tells Super Admins who handle plans about every school that has used up a limit, once a week per school. */
export async function notifySchoolsAtLimit() {
  const schools = await prisma.school.findMany({
    where: { isActive: true },
    select: { id: true, name: true, plan: true, planExpiresAt: true, extraModules: true, disabledModules: true, maxStudents: true, maxStaff: true, maxStorageMb: true },
  });
  if (schools.length === 0) return { atLimit: [] as string[] };
  const headcounts = await activeHeadcounts();
  const storage = await storageUsedBytes();
  const week = format(startOfISOWeek(new Date()), "yyyy-MM-dd");
  const atLimit: string[] = [];
  for (const s of schools) {
    const full = limitsNearlyFull(s, { students: headcounts.students.get(s.id) ?? 0, staff: headcounts.staff.get(s.id) ?? 0, storageBytes: storage.get(s.id) ?? 0 }).filter((l) => l.pct >= 100);
    if (full.length === 0) continue;
    atLimit.push(s.name);
    await notifySuperAdmins({
      kind: "school-limit",
      title: `${s.name} has reached its ${full.map((l) => l.label).join(" and ")} limit`,
      body: "New records are blocked until the limit is raised or the plan upgraded.",
      href: `/platform/schools/${s.id}?tab=plan`,
      permission: "platform.plans",
      dedupeKey: `limit:${s.id}:${week}`,
    });
  }
  return { atLimit };
}

// ---------------------------------------------------------------------------
// Setup nudges to schools (daily)
// ---------------------------------------------------------------------------

/** Where a School Admin finishes each setup step. */
const STEP_PATHS: Record<OnboardingKey, string> = {
  adminSignedIn: "/login",
  classes: "/school-setup",
  subjects: "/school-setup",
  staff: "/staff/new",
  students: "/students/import",
  timetable: "/timetable",
  fees: "/fees/setup",
  attendance: "/attendance/students",
};

export const SETUP_NUDGE = { firstAfterDays: 7, everyDays: 7, max: 3 };

/**
 * Emails the School Admins of schools whose setup has stalled: active, at
 * least a week old, checklist unfinished. At most three emails, a week apart;
 * a school that finishes setting up gets no more.
 */
export async function sendSetupNudges() {
  const now = Date.now();
  const candidates = await prisma.school.findMany({
    where: {
      isActive: true,
      deletionScheduledAt: null,
      createdAt: { lte: new Date(now - SETUP_NUDGE.firstAfterDays * DAY) },
      setupNudgeCount: { lt: SETUP_NUDGE.max },
      OR: [{ setupNudgedAt: null }, { setupNudgedAt: { lte: new Date(now - SETUP_NUDGE.everyDays * DAY) } }],
    },
    select: { id: true, name: true, setupNudgeCount: true },
  });
  if (candidates.length === 0) return { nudged: [] as string[] };
  const onboarding = await onboardingFor(candidates.map((s) => s.id));
  const base = deviceReachableAppUrl();
  const nudged: string[] = [];
  for (const school of candidates) {
    const ob = onboarding.get(school.id);
    if (!ob || ob.completed >= ob.total) continue;
    const steps = ONBOARDING_STEPS.filter((s) => !ob.done[s.key] && s.key !== "adminSignedIn").map((s) => ({ label: s.label, url: `${base}${STEP_PATHS[s.key]}` }));
    if (steps.length === 0) continue;
    const admins = await prisma.user.findMany({
      where: { schoolId: school.id, role: "SCHOOL_ADMIN", isActive: true },
      select: { id: true, email: true, staff: { select: { firstName: true, lastName: true } } },
    });
    let sent = 0;
    for (const admin of admins) {
      try {
        await sendEmail(
          setupNudgeEmail(admin.email, {
            name: personLabel(admin.staff) ?? admin.email,
            schoolName: school.name,
            done: ob.completed,
            total: ob.total,
            steps,
            settingsUrl: `${base}/school-setup`,
          }),
          { kind: "setup-nudge", userId: admin.id, schoolId: school.id }
        );
        sent += 1;
      } catch (err) {
        console.error(`[setup nudge] failed for ${admin.id}`, err);
      }
    }
    if (sent) {
      await prisma.school.update({ where: { id: school.id }, data: { setupNudgeCount: { increment: 1 }, setupNudgedAt: new Date() } });
      nudged.push(school.name);
    }
  }
  return { nudged };
}

// ---------------------------------------------------------------------------
// Weekly digest to Super Admins (Mondays)
// ---------------------------------------------------------------------------

/**
 * One email per Super Admin who wants it, with what needs attention — only
 * the parts their platform role can act on. Sent even when all is clear, so
 * silence never means "the digest broke".
 */
export async function sendWeeklyDigest() {
  const now = new Date();
  const settings = await getPlatformSettings();
  const lateBefore = new Date(now.getTime() - settings.ticketSlaHours * 3_600_000);
  const [pendingTrials, openTickets, lateTickets, overdueInvoices, schools] = await Promise.all([
    prisma.trialRequest.count({ where: { status: "PENDING" } }),
    prisma.supportTicket.count({ where: { status: "OPEN" } }),
    prisma.supportTicket.count({ where: { status: "OPEN", lastMessageAt: { lt: lateBefore } } }),
    prisma.invoice.count({ where: { status: "UNPAID", dueDate: { lt: now } } }),
    prisma.school.findMany({ where: { isActive: true }, select: { id: true, createdAt: true, planExpiresAt: true } }),
  ]);
  const health = schools.length ? await healthFor(schools) : new Map();
  const atRisk = [...health.values()].filter((h) => h.label === "At risk").length;
  const ending = schools.filter((s) => s.planExpiresAt && !isPlanLapsed(s, now) && s.planExpiresAt <= addDays(now, 14)).length;
  const lapsed = schools.filter((s) => isPlanLapsed(s, now)).length;

  const base = deviceReachableAppUrl();
  const admins = await prisma.user.findMany({
    where: { role: "SUPER_ADMIN", isActive: true, weeklyDigest: true },
    select: { id: true, email: true, name: true, platformRole: true },
  });
  let sent = 0;
  for (const admin of admins) {
    const can = (p: Parameters<typeof roleCan>[1]) => roleCan({ role: "SUPER_ADMIN", platformRole: admin.platformRole }, p);
    const lines = [
      ...(can("platform.support") ? [{ label: "tickets waiting on support", count: openTickets, url: `${base}/platform/tickets` }] : []),
      ...(can("platform.support") ? [{ label: "tickets past the response time", count: lateTickets, url: `${base}/platform/tickets?status=late` }] : []),
      ...(can("platform.editSchools") ? [{ label: "trial requests waiting", count: pendingTrials, url: `${base}/platform/requests` }] : []),
      { label: "schools with health at risk", count: atRisk, url: `${base}/platform/schools?status=at-risk` },
      { label: "plans ending in the next 14 days", count: ending, url: `${base}/platform/schools?status=ending` },
      { label: "lapsed plans", count: lapsed, url: `${base}/platform/schools?status=lapsed` },
      ...(can("platform.billing") ? [{ label: "overdue invoices", count: overdueInvoices, url: `${base}/platform/billing#unpaid` }] : []),
    ];
    try {
      await sendEmail(weeklyDigestEmail(admin.email, { name: admin.name ?? admin.email, lines, dashboardUrl: `${base}/dashboard` }), { kind: "weekly-digest", userId: admin.id });
      sent += 1;
    } catch (err) {
      console.error(`[weekly digest] failed for ${admin.id}`, err);
    }
  }
  return { sent, recipients: admins.length };
}

// ---------------------------------------------------------------------------
// Follow-up reminders on notes, contract renewals (daily)
// ---------------------------------------------------------------------------

/** Today in Indian time as a @db.Date value (UTC midnight). */
function todayDate() {
  return new Date(`${schoolTodayKey("Asia/Kolkata")}T00:00:00.000Z`);
}

/** Reminds each note's author on its follow-up day (once; a missed day still sends it late). */
export async function sendNoteReminders() {
  const due = await prisma.schoolNote.findMany({
    where: { remindOn: { lte: todayDate() }, remindedAt: null, doneAt: null, authorId: { not: null } },
    include: { school: { select: { id: true, name: true } } },
    take: 200,
  });
  for (const note of due) {
    await notifySuperAdmins({
      kind: "note-reminder",
      title: `Follow up with ${note.school.name}`,
      body: note.body.slice(0, 160),
      href: `/platform/schools/${note.school.id}?tab=notes`,
      userIds: [note.authorId!],
      dedupeKey: `note:${note.id}:${note.remindOn!.toISOString().slice(0, 10)}`,
    });
    await prisma.schoolNote.update({ where: { id: note.id }, data: { remindedAt: new Date() } });
  }
  return { reminded: due.length };
}

/** Days before a contract's renewal date when the billing team is told. */
export const RENEWAL_NOTICE_DAYS = 30;

/** Tells Super Admins who handle billing about school contracts up for renewal in the next 30 days (once each). */
export async function notifyContractRenewals() {
  const docs = await prisma.schoolDocument.findMany({
    where: { renewsOn: { not: null, lte: addDays(todayDate(), RENEWAL_NOTICE_DAYS) }, renewalNotifiedAt: null },
    include: { school: { select: { id: true, name: true } } },
    take: 200,
  });
  for (const doc of docs) {
    await notifySuperAdmins({
      kind: "contract-renewal",
      title: `${doc.school.name}: “${doc.title}” renews ${format(doc.renewsOn!, "d MMM yyyy")}`,
      body: "Agree the renewal before then.",
      href: `/platform/schools/${doc.school.id}?tab=notes`,
      permission: "platform.billing",
      dedupeKey: `renewal:${doc.id}:${doc.renewsOn!.toISOString().slice(0, 10)}`,
    });
    await prisma.schoolDocument.update({ where: { id: doc.id }, data: { renewalNotifiedAt: new Date() } });
  }
  return { renewals: docs.length };
}
