import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { dashboardForRole, ROLE_LABELS, roleCan } from "@/lib/rbac";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { AdminDashboard } from "@/components/dashboard/admin-dashboard";
import { DriverDashboard } from "@/components/dashboard/driver-dashboard";
import { getAdminDashboardData } from "@/lib/dashboard/admin";
import { DashboardHero, type BriefItem } from "@/components/dashboard/dashboard-hero";
import { TeacherDashboard, type TeacherDashboardData } from "@/components/dashboard/teacher-dashboard";
import { PlatformDashboard, type PlatformDashboardData } from "@/components/dashboard/platform-dashboard";
import { ParentDashboard, type ParentChildData, type ParentNoticeItem } from "@/components/dashboard/parent-dashboard";
import { RestrictedDashboard } from "@/components/dashboard/restricted-dashboard";
import { DashboardAssistant } from "@/components/dashboard/dashboard-assistant";
import { assistantSetupFor } from "@/lib/ai/suggestions";
import { timeOfDayGreeting } from "@/lib/greeting";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import { activeHeadcounts, limitsNearlyFull, onboardingFor, healthFor, storageUsedBytes } from "@/lib/platform-insights";
import { getPriceList, isPaying, monthlyValue } from "@/lib/billing";
import { getPlatformSettings } from "@/lib/platform-settings";
import { schoolTodayKey } from "@/lib/homework";
import { format } from "date-fns";
import { addDays, dayKey, schoolToday } from "@/lib/school-day";
import { sessionIncludes } from "@/lib/ptm";
import { loadCalendar } from "@/lib/calendar";
import type { SessionPayload } from "@/lib/auth/session";
import { approvalBadgeCounts } from "@/lib/school-approvals";

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function getTeacherDashboardData(schoolId: string, staffId: string, userId: string): Promise<TeacherDashboardData> {
  const today = startOfToday();

  const [sections, staffSubjects, tasks] = await Promise.all([
    prisma.section.findMany({
      where: { schoolId, classTeacherId: staffId },
      include: { class: true, _count: { select: { students: true } } },
    }),
    prisma.staffSubject.findMany({ where: { staffId }, include: { subject: true } }),
    prisma.task.findMany({
      where: { schoolId, assignedToId: userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const day = schoolToday();
  const [covers, ptmBookings] = await Promise.all([
    prisma.substitution.findMany({
      where: { schoolId, date: day, substituteStaffId: staffId },
      include: { slot: { include: { period: true, subject: true, section: { include: { class: true } } } }, absentStaff: { select: { firstName: true, lastName: true } } },
    }),
    prisma.ptmBooking.findMany({ where: { schoolId, staffId, session: { date: day } }, select: { sessionId: true, status: true, session: { select: { title: true } } } }),
  ]);

  const attendanceCounts = await prisma.studentAttendance.groupBy({
    by: ["sectionId"],
    where: { schoolId, date: today, sectionId: { in: sections.map((s) => s.id) } },
    _count: true,
  });
  const markedSectionIds = new Set(attendanceCounts.map((a) => a.sectionId));

  return {
    classTeacherSections: sections.map((s) => ({
      id: s.id,
      name: s.name,
      className: s.class.name,
      studentCount: s._count.students,
      attendanceMarkedToday: markedSectionIds.has(s.id),
    })),
    subjects: staffSubjects.map((s) => s.subject.name),
    myTasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, dueDate: t.dueDate })),
    covers: covers
      .sort((a, b) => a.slot.period.order - b.slot.period.order)
      .map((c) => ({
        id: c.id,
        periodName: c.slot.period.name,
        startTime: c.slot.period.startTime,
        classLabel: `${c.slot.section.class.name}-${c.slot.section.name}`,
        subjectName: c.slot.subject.name,
        forName: `${c.absentStaff.firstName} ${c.absentStaff.lastName}`,
      })),
    ptmToday: ptmBookings.length
      ? { sessionId: ptmBookings[0].sessionId, title: ptmBookings[0].session.title, booked: ptmBookings.length, pending: ptmBookings.filter((b) => b.status === "BOOKED").length }
      : null,
  };
}

async function getPlatformDashboardData(userId: string): Promise<PlatformDashboardData> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
  const inThirtyDays = new Date(now.getTime() + 30 * 86_400_000);

  const [totalSchools, activeSchools, newThisMonth, activeUsers, byPlan, expiring, recentSchools] = await Promise.all([
    prisma.school.count(),
    prisma.school.count({ where: { isActive: true } }),
    prisma.school.count({ where: { createdAt: { gte: monthStart } } }),
    prisma.user.count({ where: { schoolId: { not: null }, isActive: true, lastLoginAt: { gte: thirtyDaysAgo } } }),
    prisma.school.groupBy({ by: ["plan"], where: { isActive: true }, _count: { _all: true } }),
    prisma.school.findMany({
      where: { isActive: true, planExpiresAt: { not: null, lte: inThirtyDays } },
      orderBy: { planExpiresAt: "asc" },
      take: 8,
      select: { id: true, name: true, plan: true, planIsTrial: true, planExpiresAt: true },
    }),
    prisma.school.findMany({ orderBy: { createdAt: "desc" }, take: 6 }),
  ]);

  // Schools going quiet (low health) and stuck in setup, among active schools past their first two weeks.
  const settled = await prisma.school.findMany({
    where: { isActive: true, createdAt: { lte: new Date(now.getTime() - 14 * 86_400_000) } },
    select: { id: true, name: true, createdAt: true, plan: true, planIsTrial: true, planExpiresAt: true, billingCycle: true, customPrice: true, isActive: true },
  });
  // One after another: each of these already runs several grouped queries in parallel (the pooler is small).
  const health = settled.length ? await healthFor(settled) : new Map<string, { score: number }>();
  const onboarding = settled.length ? await onboardingFor(settled.map((s) => s.id)) : new Map<string, { completed: number; total: number }>();
  const [openTickets, prices, pendingTrials, activeSchoolRows] = await Promise.all([
    prisma.supportTicket.count({ where: { status: "OPEN" } }),
    getPriceList(),
    prisma.trialRequest.count({ where: { status: "PENDING" } }),
    prisma.school.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        plan: true,
        planIsTrial: true,
        planExpiresAt: true,
        billingCycle: true,
        customPrice: true,
        isActive: true,
        extraModules: true,
        disabledModules: true,
        maxStudents: true,
        maxStaff: true,
        maxStorageMb: true,
      },
    }),
  ]);
  const paying = activeSchoolRows.filter((s) => isPaying(s, now));
  // Schools that have nearly filled a plan limit: an upgrade conversation to have today.
  const headcounts = await activeHeadcounts();
  const storage = await storageUsedBytes();
  const nearLimit = activeSchoolRows
    .map((s) => ({
      id: s.id,
      name: s.name,
      limits: limitsNearlyFull(s, { students: headcounts.students.get(s.id) ?? 0, staff: headcounts.staff.get(s.id) ?? 0, storageBytes: storage.get(s.id) ?? 0 }),
    }))
    .filter((s) => s.limits.length > 0)
    .map((s) => ({ id: s.id, name: s.name, label: s.limits.map((l) => `${l.label[0].toUpperCase()}${l.label.slice(1)} ${l.pct}%`).join(" · "), pct: s.limits[0].pct }))
    .sort((a, b) => b.pct - a.pct);

  // A new platform's first steps, and this Super Admin's own follow-ups due today or earlier.
  const todayKey = schoolTodayKey("Asia/Kolkata");
  const [settings, superAdmins, pricesSaved, followUps] = await Promise.all([
    getPlatformSettings(),
    prisma.user.count({ where: { role: "SUPER_ADMIN", isActive: true } }),
    prisma.planPrice.count(),
    prisma.schoolNote.findMany({
      where: { authorId: userId, doneAt: null, remindOn: { lte: new Date(`${todayKey}T00:00:00.000Z`) } },
      orderBy: { remindOn: "asc" },
      take: 6,
      include: { school: { select: { id: true, name: true } } },
    }),
  ]);

  return {
    setup: [
      { key: "business", label: "Add your business details for invoices", done: !!settings.businessName, href: "/platform/billing#invoice-settings" },
      { key: "prices", label: "Set your plan prices", done: pricesSaved > 0, href: "/platform/billing" },
      { key: "team", label: "Invite a teammate", done: superAdmins > 1, href: "/platform/team" },
      { key: "school", label: "Create your first school", done: totalSchools > 0, href: "/platform/schools?new=1" },
    ],
    followUps: followUps.map((n) => ({
      id: n.id,
      schoolId: n.school.id,
      schoolName: n.school.name,
      body: n.body.length > 140 ? `${n.body.slice(0, 137)}…` : n.body,
      due: n.remindOn!.toISOString().slice(0, 10) === todayKey ? "today" : `since ${format(n.remindOn!, "d MMM")}`,
    })),
    totalSchools,
    activeSchools,
    newThisMonth,
    activeUsers,
    byPlan: Object.fromEntries(byPlan.map((p) => [p.plan, p._count._all])),
    expiring: expiring.map((s) => ({ ...s, planExpiresAt: s.planExpiresAt!, lapsed: s.planExpiresAt!.getTime() <= now.getTime() })),
    openTickets,
    pendingTrials,
    nearLimit: nearLimit.slice(0, 6),
    nearLimitCount: nearLimit.length,
    mrr: paying.reduce((sum, s) => sum + monthlyValue(s, prices), 0),
    quiet: settled
      .map((s) => ({ id: s.id, name: s.name, score: health.get(s.id)?.score ?? 0 }))
      .filter((s) => s.score < 40)
      .sort((a, b) => a.score - b.score)
      .slice(0, 6),
    stuck: settled
      .map((s) => ({ id: s.id, name: s.name, completed: onboarding.get(s.id)?.completed ?? 0, total: onboarding.get(s.id)?.total ?? 8 }))
      .filter((s) => s.completed < s.total / 2)
      .slice(0, 6),
    recentSchools: recentSchools.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      plan: s.plan,
      isActive: s.isActive,
      createdAt: s.createdAt,
    })),
  };
}

async function resolveCurrentAcademicYear(schoolId: string) {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  return (
    (school?.currentAcademicYearId
      ? await prisma.academicYear.findUnique({ where: { id: school.currentAcademicYearId } })
      : null) ?? (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } }))
  );
}

type StudentForCard = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  admissionNumber: string;
  rollNumber: string | null;
  bloodGroup: string | null;
  classId: string;
  sectionId: string;
  class: { name: string };
  section: { name: string };
};

/** Builds one child's dashboard card, shared by the Parent (per child) and Student (self) dashboards. */
async function buildStudentCardData(
  student: StudentForCard,
  viewerUserId: string,
  academicYear: { id: string } | null,
  /** Parents only: the school whose upcoming PTM to look up. */
  ptmSchoolId: string | null = null
): Promise<ParentChildData> {
  // The school's calendar day (IST), so the card doesn't flip a day early or late.
  const todayOnly = schoolToday();
  const thirtyDaysAgo = addDays(todayOnly, -30);
  const dayOfWeek = todayOnly.getUTCDay();

  const [attendanceRows, todayAttendance, feeItems, upcomingHomework, todaySlots, syllabusUnits, unreadMessages] =
    await Promise.all([
      prisma.studentAttendance.findMany({
        where: { studentId: student.id, date: { gte: thirtyDaysAgo, lte: todayOnly } },
        select: { status: true },
      }),
      prisma.studentAttendance.findFirst({ where: { studentId: student.id, date: todayOnly } }),
      prisma.studentFeeItem.findMany({
        where: { studentId: student.id, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
        orderBy: { dueDate: "asc" },
      }),
      prisma.homework.findMany({
        where: {
          sectionId: student.sectionId,
          dueDate: { gte: todayOnly },
          submissions: { none: { studentId: student.id, submittedAt: { not: null } } },
        },
        include: { subject: true },
        orderBy: { dueDate: "asc" },
        take: 5,
      }),
      prisma.timetableSlot.findMany({
        where: {
          sectionId: student.sectionId,
          dayOfWeek,
          ...(academicYear ? { academicYearId: academicYear.id } : {}),
        },
        include: { subject: true, period: true },
        orderBy: { period: { order: "asc" } },
      }),
      academicYear
        ? prisma.syllabusUnit.findMany({
            where: { classId: student.classId, academicYearId: academicYear.id },
            include: { topics: { select: { isCompleted: true } } },
          })
        : Promise.resolve([]),
      prisma.message.count({ where: { studentId: student.id, recipientId: viewerUserId, readAt: null } }),
    ]);
  const nextPtm = ptmSchoolId
    ? (
        await prisma.ptmSession.findMany({
          where: { schoolId: ptmSchoolId, date: { gte: todayOnly } },
          orderBy: { date: "asc" },
          take: 5,
          include: { bookings: { where: { studentId: student.id }, select: { slotTime: true } } },
        })
      ).find((p) => sessionIncludes(p, student.sectionId))
    : undefined;

  const markedDays = attendanceRows.length;
  const presentDays = attendanceRows.filter((a) => a.status === "PRESENT").length;

  const pendingFees = feeItems.reduce(
    (sum, item) =>
      sum + Number(item.amount) + Number(item.lateFeeAmount) - Number(item.concessionAmount) - Number(item.paidAmount),
    0
  );
  const nextDue = feeItems[0]?.dueDate ?? null;

  let totalTopics = 0;
  let completedTopics = 0;
  for (const unit of syllabusUnits) {
    totalTopics += unit.topics.length;
    completedTopics += unit.topics.filter((t) => t.isCompleted).length;
  }

  return {
    id: student.id,
    name: `${student.firstName} ${student.lastName}`,
    photoUrl: student.photoUrl,
    admissionNumber: student.admissionNumber,
    rollNumber: student.rollNumber,
    className: student.class.name,
    sectionName: student.section.name,
    bloodGroup: student.bloodGroup,
    attendance: {
      presentDays,
      markedDays,
      pct: markedDays > 0 ? Math.round((presentDays / markedDays) * 100) : null,
      todayStatus: todayAttendance?.status ?? null,
    },
    fees: {
      pending: Math.max(0, Math.round(pendingFees)),
      nextDueDate: nextDue ? nextDue.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : null,
      overdue: feeItems.some((i) => i.status === "OVERDUE" || i.dueDate < todayOnly),
    },
    homework: upcomingHomework.map((h) => ({
      id: h.id,
      title: h.title,
      subjectName: h.subject.name,
      dueDate: h.dueDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
      dueInDays: Math.round((h.dueDate.getTime() - todayOnly.getTime()) / 86_400_000),
    })),
    ptm: nextPtm
      ? { id: nextPtm.id, title: nextPtm.title, date: nextPtm.date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), bookedAt: nextPtm.bookings[0]?.slotTime ?? null, open: nextPtm.bookingOpen }
      : null,
    todaySchedule: todaySlots.map((s) => ({
      periodName: s.period.name,
      startTime: s.period.startTime,
      endTime: s.period.endTime,
      subjectName: s.period.isBreak ? s.period.name : s.subject.name,
      isBreak: s.period.isBreak,
    })),
    syllabusProgressPct: totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : null,
    unreadMessages,
  };
}

async function noticesForClasses(schoolId: string, classIds: string[], audienceType: "PARENTS" | "STUDENTS"): Promise<ParentNoticeItem[]> {
  const today = new Date();
  const todayOnly = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  const notices = await prisma.notice.findMany({
    where: {
      schoolId,
      publishDate: { lte: todayOnly },
      OR: [{ expiryDate: null }, { expiryDate: { gte: todayOnly } }],
      audiences: {
        some: { OR: [{ audienceType: "SCHOOL" }, { audienceType }, { audienceType: "CLASS", classId: { in: classIds } }] },
      },
    },
    orderBy: [{ priority: "desc" }, { publishDate: "desc" }],
    take: 5,
  });

  return notices.map((n) => ({
    id: n.id,
    title: n.title,
    description: n.description,
    publishDate: n.publishDate.toLocaleDateString("en-IN"),
  }));
}

/** Is today a school day (a working weekday that isn't a holiday)? */
async function schoolDayInfo(schoolId: string): Promise<{ isSchoolDay: boolean; holiday: string | null; payOnline: boolean }> {
  const today = schoolToday();
  const [school, holiday, gateway] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } }),
    prisma.holiday.findFirst({ where: { schoolId, date: today }, select: { name: true } }),
    prisma.paymentGateway.findUnique({ where: { schoolId }, select: { enabled: true } }),
  ]);
  const working = (school?.workingDays ?? [1, 2, 3, 4, 5, 6]).includes(today.getUTCDay());
  return { isSchoolDay: working && !holiday, holiday: holiday?.name ?? null, payOnline: !!gateway?.enabled };
}

/** The family's next few calendar items (two weeks ahead), for the "Coming up" strip. */
async function familyUpcoming(session: SessionPayload) {
  const today = schoolToday();
  const items = await loadCalendar(session, today, addDays(today, 14));
  return items
    .filter((i) => i.kind !== "fee")
    .slice(0, 4)
    .map((i) => ({ id: i.id, title: i.title, label: i.label, date: new Date(`${i.start}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), isToday: i.start <= dayKey(today), href: i.href ?? "/calendar" }));
}

async function getParentDashboardData(
  schoolId: string,
  userId: string
): Promise<{ children: ParentChildData[]; notices: ParentNoticeItem[] }> {
  const guardian = await prisma.guardian.findFirst({
    where: { userId, schoolId },
    include: {
      students: {
        include: {
          student: {
            include: { class: true, section: true },
          },
        },
      },
    },
  });
  if (!guardian || guardian.students.length === 0) return { children: [], notices: [] };

  const academicYear = await resolveCurrentAcademicYear(schoolId);

  // One child at a time: each card already runs several queries in parallel and the pooler is small.
  const children: ParentChildData[] = [];
  for (const { student } of guardian.students.filter((g) => g.student.status === "ACTIVE")) {
    children.push(await buildStudentCardData(student, userId, academicYear, schoolId));
  }

  const classIds = [...new Set(guardian.students.map((s) => s.student.classId))];
  const notices = await noticesForClasses(schoolId, classIds, "PARENTS");

  return { children, notices };
}

async function getStudentDashboardData(
  schoolId: string,
  userId: string
): Promise<{ children: ParentChildData[]; notices: ParentNoticeItem[] }> {
  const student = await prisma.student.findFirst({
    where: { userId, schoolId },
    include: { class: true, section: true },
  });
  if (!student) return { children: [], notices: [] };

  const academicYear = await resolveCurrentAcademicYear(schoolId);
  const card = await buildStudentCardData(student, userId, academicYear);
  const notices = await noticesForClasses(schoolId, [student.classId], "STUDENTS");

  return { children: [card], notices };
}

async function ParentDashboardSection({ session }: { session: SessionPayload }) {
  const data = await getParentDashboardData(session.schoolId!, session.userId);
  const [day, upcoming] = await Promise.all([schoolDayInfo(session.schoolId!), familyUpcoming(session)]);
  return <ParentDashboard students={data.children} notices={data.notices} day={day} upcoming={upcoming} />;
}

async function StudentDashboardSection({ session }: { session: SessionPayload }) {
  const data = await getStudentDashboardData(session.schoolId!, session.userId);
  const [day, upcoming] = await Promise.all([schoolDayInfo(session.schoolId!), familyUpcoming(session)]);
  return <ParentDashboard students={data.children} notices={data.notices} showMessaging={false} day={day} upcoming={upcoming} />;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Shown when a page sent the user back here because their role can't open it. */
function ForbiddenNotice() {
  return (
    <div role="status" className="tone-rose mb-4 flex items-start gap-2.5 rounded-lg border bg-tone/5 px-3.5 py-2.5 text-sm">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
      <p>You don&apos;t have access to that page. Ask your school admin if you need it.</p>
    </div>
  );
}

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const session = await requireUser();
  const forbidden = (await searchParams).error === "forbidden" ? <ForbiddenNotice /> : null;
  const view = dashboardForRole(session.role);
  const firstName = (session.name || session.email).split("@")[0].split(" ")[0];
  if (view === "driver") {
    return <DriverDashboard schoolId={session.schoolId} staffId={session.staffId} firstName={firstName} />;
  }
  const ai = assistantSetupFor(session);
  const askBar = ai ? (
    <DashboardAssistant
      brief={ai.brief}
      suggestions={ai.suggestions}
      disabledReason={ai.disabledReason}
      fullHref={view === "platform" ? "/platform/assistant" : "/assistant"}
    />
  ) : null;

  if (view === "admin" && session.schoolId) {
    const data = await getAdminDashboardData(session.schoolId, session, session.userId);
    const brief: BriefItem[] = [];
    if (data.kpis.todayMarked === 0 && roleCan(session, "attendance.student.mark"))
      brief.push({ label: "Attendance not marked", href: "/attendance/students", tone: "amber" });
    const alerts = data.attentionAlerts?.openAlertCount ?? 0;
    if (alerts > 0) brief.push({ value: alerts.toLocaleString("en-IN"), label: plural(alerts, "open alert", "open alerts"), href: "/alerts", tone: "rose" });
    // Leaders see one chip for everything waiting on them; others keep the leave chip.
    const waiting = roleCan(session, "approvals.view") ? (await approvalBadgeCounts(session)).total : 0;
    if (waiting > 0) brief.push({ value: String(waiting), label: plural(waiting, "decision waiting", "decisions waiting"), href: "/approvals", tone: "blue" });
    else if (data.pendingLeave > 0 && !roleCan(session, "approvals.view"))
      brief.push({ value: String(data.pendingLeave), label: plural(data.pendingLeave, "leave request", "leave requests"), href: "/leave", tone: "blue" });
    if (data.tasks.overdueTotal > 0)
      brief.push({ value: String(data.tasks.overdueTotal), label: plural(data.tasks.overdueTotal, "overdue task", "overdue tasks"), href: "/tasks", tone: "rose" });
    if (data.fees && data.fees.overdueCount > 0)
      brief.push({
        value: `₹${new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(data.fees.overdue)}`,
        label: "fees overdue",
        href: "/fees",
        tone: "amber",
      });

    return (
      <div>
        {forbidden}
        <DashboardHero
          greeting={timeOfDayGreeting()}
          firstName={firstName}
          brief={brief}
          action={
            roleCan(session, "dashboard.principal") ? (
              <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                <Link href="/insights">
                  See trends <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : null
          }
        >
          {askBar}
        </DashboardHero>
        <AdminDashboard data={data} role={{ role: session.role, modules: session.modules }} />
        <AutoRefresh />
      </div>
    );
  }

  if (view === "teacher" && session.schoolId && session.staffId) {
    const data = await getTeacherDashboardData(session.schoolId, session.staffId, session.userId);
    const unmarked = data.classTeacherSections.filter((s) => !s.attendanceMarkedToday);
    const overdue = data.myTasks.filter(
      (t) => t.dueDate && t.dueDate < startOfToday() && (t.status === "PENDING" || t.status === "IN_PROGRESS")
    ).length;
    const brief: BriefItem[] = unmarked.map((sec) => ({
      label: `${sec.className} - ${sec.name} attendance not marked`,
      href: `/attendance/students?sectionId=${sec.id}`,
      tone: "amber" as const,
    }));
    if (overdue > 0) brief.push({ value: String(overdue), label: plural(overdue, "overdue task", "overdue tasks"), href: "/tasks", tone: "rose" });
    if (data.covers.length > 0) brief.unshift({ value: String(data.covers.length), label: plural(data.covers.length, "cover period today", "cover periods today"), href: "#covers", tone: "blue" });
    if (data.ptmToday) brief.push({ value: String(data.ptmToday.booked), label: plural(data.ptmToday.booked, "parent meeting today", "parent meetings today"), href: `/ptm/${data.ptmToday.sessionId}#schedule`, tone: "blue" });

    return (
      <div>
        {forbidden}
        <DashboardHero greeting={timeOfDayGreeting()} firstName={firstName} brief={brief}>
          {askBar}
        </DashboardHero>
        <TeacherDashboard data={data} />
      </div>
    );
  }

  if (view === "platform") {
    const data = await getPlatformDashboardData(session.userId);
    const lapsed = data.expiring.filter((s) => s.lapsed).length;
    const ending = data.expiring.length - lapsed;
    // Each chip only for a Super Admin whose platform role can act on it, linking where they can.
    const can = {
      support: roleCan(session, "platform.support"),
      billing: roleCan(session, "platform.billing"),
      edit: roleCan(session, "platform.editSchools"),
    };
    const brief: BriefItem[] = [];
    if (can.support && data.openTickets > 0)
      brief.push({ value: String(data.openTickets), label: plural(data.openTickets, "ticket needs a reply", "tickets need a reply"), href: "/platform/tickets", tone: "blue" });
    if (lapsed > 0)
      brief.push({ value: String(lapsed), label: plural(lapsed, "plan lapsed", "plans lapsed"), href: can.billing ? "/platform/billing" : "/platform/schools?status=lapsed", tone: "rose" });
    if (ending > 0)
      brief.push({ value: String(ending), label: plural(ending, "plan ending soon", "plans ending soon"), href: can.billing ? "/platform/billing" : "/platform/schools?status=ending", tone: "amber" });
    if (data.quiet.length > 0)
      brief.push({ value: String(data.quiet.length), label: plural(data.quiet.length, "school going quiet", "schools going quiet"), href: "/platform/schools", tone: "amber" });
    if (data.followUps.length > 0)
      brief.push({ value: String(data.followUps.length), label: plural(data.followUps.length, "follow-up due", "follow-ups due"), href: "#follow-ups", tone: "blue" });
    if (data.nearLimitCount > 0)
      brief.push({ value: String(data.nearLimitCount), label: plural(data.nearLimitCount, "school near a plan limit", "schools near a plan limit"), href: "/platform/schools?status=near-limit", tone: "amber" });
    if (can.edit && data.pendingTrials > 0)
      brief.push({ value: String(data.pendingTrials), label: plural(data.pendingTrials, "trial request waiting", "trial requests waiting"), href: "/platform/requests", tone: "blue" });

    return (
      <div>
        {forbidden}
        <DashboardHero greeting={timeOfDayGreeting()} firstName={firstName} brief={brief}>
          {askBar}
        </DashboardHero>
        <PlatformDashboard data={data} showRevenue={can.billing} canSupport={can.support} canCreate={can.edit} />
      </div>
    );
  }

  return (
    <div>
      {forbidden}
      <DashboardHero greeting={timeOfDayGreeting()} firstName={firstName}>
        {askBar}
      </DashboardHero>

      {view === "parent" && session.schoolId ? (
        <ParentDashboardSection session={session} />
      ) : null}

      {view === "student" && session.schoolId ? (
        <StudentDashboardSection session={session} />
      ) : null}

      {view === "restricted" ? <RestrictedDashboard roleLabel={ROLE_LABELS[session.role]} /> : null}
    </div>
  );
}
