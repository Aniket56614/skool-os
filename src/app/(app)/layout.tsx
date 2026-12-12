import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { deliverDueAnnouncementsSoon } from "@/lib/announcements";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { PlatformPreviewBanner } from "@/components/layout/preview-banner";
import { WhatsNew } from "@/components/layout/whats-new";
import { LimitNotice } from "@/components/plan/limit-notice";
import { PLATFORM_ROLE_LABELS } from "@/lib/rbac";
import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, roleCan } from "@/lib/rbac";
import { studentLeaveReviewScope } from "@/lib/student-leave";
import { notificationHref } from "@/lib/notifications";
import { userPhotoUrl } from "@/lib/profile-photo";
import { AppShell } from "@/components/layout/app-shell";
import { SIDEBAR_COOKIE } from "@/lib/shell";
import { isFeatureEnabled } from "@/lib/features";
import type { NotificationItem } from "@/components/layout/notification-center";
import { PlanNotice } from "@/components/layout/plan-notice";
import { PlatformBanners } from "@/components/layout/platform-banners";
import { STAFF_ROLES } from "@/lib/rbac";
import { daysUntilPlanExpiry, PLAN_LABELS } from "@/lib/plans";
import { approvalBadgeCounts } from "@/lib/school-approvals";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireUser();
  // A temporary password (emailed or handed over by an admin) is replaced before anything else.
  if (session.mustChangePassword) redirect("/change-password");
  const schoolId = session.schoolId ?? undefined;
  const cookieStore = await cookies();

  // NAV_ITEMS carries lucide icon *components*, which can't cross the
  // server→client boundary; only plain data (role, counts, notifications) is
  // passed down and the client shell resolves + filters nav items itself.
  const [school, myTasks, recentNotifications, schoolUnread, openAlerts, pendingLeave, unreadMessages, photoUrl, banners, supportCount, trialRequests] = await Promise.all([
    session.schoolId
      ? prisma.school.findUnique({ where: { id: session.schoolId }, select: { name: true, plan: true, planExpiresAt: true, planIsTrial: true } })
      : Promise.resolve(null),
    prisma.task.findMany({
      where: { schoolId, assignedToId: session.userId, status: { in: ["PENDING", "IN_PROGRESS"] } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, title: true, description: true, createdAt: true, priority: true },
    }),
    prisma.notificationRecipient.findMany({
      where: { userId: session.userId },
      include: { notification: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.notificationRecipient.count({ where: { userId: session.userId, readAt: null } }),
    session.schoolId && roleCan(session, "alerts.view")
      ? prisma.alert.count({ where: { schoolId: session.schoolId, status: "OPEN" } })
      : Promise.resolve(0),
    // Inbox roles get the leave count from the same single query as the approvals badge.
    session.schoolId && roleCan(session, "approvals.view")
      ? approvalBadgeCounts(session)
      : session.schoolId
      ? Promise.all([
          roleCan(session, "leave.approve")
            ? prisma.leaveRequest.count({ where: { schoolId: session.schoolId, status: "PENDING", ...(session.staffId ? { staffId: { not: session.staffId } } : {}) } })
            : 0,
          roleCan(session, "leave.approveStudent")
            ? prisma.studentLeaveRequest.count({ where: { AND: [studentLeaveReviewScope(session), { status: "PENDING" }] } })
            : 0,
        ]).then(([staff, students]) => ({ leave: staff + students, total: 0 }))
      : Promise.resolve({ leave: 0, total: 0 }),
    roleCan(session, "messages.view")
      ? prisma.message.count({ where: { recipientId: session.userId, readAt: null } })
      : Promise.resolve(0),
    userPhotoUrl(session.userId),
    // Platform announcements still running as banners, for this school's staff.
    session.schoolId && STAFF_ROLES.includes(session.role)
      ? prisma.platformAnnouncement.findMany({
          where: {
            showAsBanner: true,
            sentAt: { not: null },
            bannerEndsAt: { gt: new Date() },
            AND: [
              { OR: [{ plan: null }, ...(session.plan ? [{ plan: session.plan }] : [])] },
              { OR: [{ schoolIds: { isEmpty: true } }, { schoolIds: { has: session.schoolId } }] },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 3,
          select: { id: true, title: true, body: true, audience: true },
        })
      : Promise.resolve([]),
    // Support badge: open tickets for platform support; replies and access requests waiting on a school.
    roleCan(session, "platform.support")
      ? prisma.supportTicket.count({ where: { status: "OPEN" } })
      : session.schoolId && roleCan(session, "support.tickets")
        ? Promise.all([
            prisma.supportTicket.count({ where: { schoolId: session.schoolId, status: "WAITING_ON_SCHOOL" } }),
            prisma.supportAccessRequest.count({ where: { schoolId: session.schoolId, status: "PENDING" } }),
          ]).then(([a, b]) => a + b)
        : Promise.resolve(0),
    // Trial requests waiting for a Super Admin (only platform users, so no school query is added for anyone else).
    // Platform Owners: trial requests waiting, and approvals someone else is waiting on them for.
    roleCan(session, "platform.editSchools")
      ? Promise.all([
          prisma.trialRequest.count({ where: { status: "PENDING" } }),
          prisma.platformApproval.count({ where: { status: "PENDING", requestedById: { not: session.userId }, expiresAt: { gt: new Date() } } }),
        ])
      : Promise.resolve([0, 0] as const),
  ]);
  // Scheduled announcements go out on the next page load after their time (throttled per server).
  after(deliverDueAnnouncementsSoon);

  const visibleBanners = banners.filter(
    (b) => b.audience === "ALL_STAFF" || ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"].includes(session.role)
  );

  // Super Admins have their own notifications (tickets, trial requests, failed jobs, limits).
  const [platformNotes, platformUnread] =
    session.role === "SUPER_ADMIN"
      ? await Promise.all([
          prisma.platformNotification.findMany({ where: { userId: session.userId }, orderBy: { createdAt: "desc" }, take: 20 }),
          prisma.platformNotification.count({ where: { userId: session.userId, readAt: null } }),
        ])
      : [[], 0];
  const unreadCount = schoolUnread + platformUnread;

  const notifications: NotificationItem[] = [
    ...platformNotes.map((n) => ({
      id: `p:${n.id}`,
      kind: "notification" as const,
      title: n.title,
      body: n.body ?? undefined,
      category: "PLATFORM",
      href: n.href ?? "/notifications",
      createdAt: n.createdAt.toISOString(),
      read: !!n.readAt,
    })),
    ...recentNotifications.map((r) => ({
      id: r.id,
      kind: "notification" as const,
        title: r.translatedTitle ?? r.notification.title,
        body: r.translatedBody ?? r.notification.body,
      category: r.notification.category,
      href: notificationHref(r.notification.category, r.notification.relatedEntityId, r.notification.relatedEntityType),
      createdAt: r.notification.createdAt.toISOString(),
      read: !!r.readAt,
    })),
    ...myTasks.map((task) => ({
      id: task.id,
      kind: "task" as const,
      title: task.title,
      body: task.description ?? `${task.priority.toLowerCase()} priority task assigned to you`,
      category: "TASK",
      href: `/tasks/${task.id}`,
      createdAt: task.createdAt.toISOString(),
      read: false,
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const isImpersonating = !!session.impersonatorId;
  const supportMode = session.supportSessionId ? (session.readOnly ? "READ_ONLY" : "FULL_ACCESS") : null;
  const canViewAs = !supportMode && isFeatureEnabled("viewAs") && (session.role === "SUPER_ADMIN" || isImpersonating);

  // School leadership is told when the plan is about to lapse (or has lapsed to Basic).
  const daysLeft = school ? daysUntilPlanExpiry(school) : null;
  const showPlanNotice =
    school && daysLeft !== null && daysLeft <= 14 && ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL"].includes(session.role);

  return (
    <AppShell
      role={session.role}
      modules={session.modules ?? null}
      platformRole={session.platformRole ?? null}
      supportMode={supportMode}
      schoolName={school?.name ?? "Skool OS"}
      schoolSubtitle={school ? null : "Platform administration"}
      userName={session.name || session.email}
      email={session.email}
      photoUrl={photoUrl}
      roleLabel={ROLE_LABELS[session.role]}
      notifications={notifications}
      unreadCount={unreadCount}
      badges={{ alerts: openAlerts, tasks: myTasks.length, leaveApprovals: pendingLeave.leave, approvals: pendingLeave.total, messages: unreadMessages, support: supportCount, trials: trialRequests[0], platformApprovals: trialRequests[1] }}
      isImpersonating={isImpersonating}
      canViewAs={canViewAs}
      initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "1"}
    >
      {session.schoolId && !session.impersonatorId ? <WhatsNew /> : null}
      {session.schoolId && !session.impersonatorId && roleCan(session, "support.tickets") ? <LimitNotice /> : null}
      {session.platformPreview ? <PlatformPreviewBanner roleLabel={PLATFORM_ROLE_LABELS[session.platformPreview]} /> : null}
      {session.maintenance ? <MaintenanceBanner until={session.maintenance.until} message={session.maintenance.message} /> : null}
      <PlatformBanners banners={visibleBanners.map(({ id, title, body }) => ({ id, title, body }))} />
      {showPlanNotice ? (
        <PlanNotice planLabel={PLAN_LABELS[school.plan]} isTrial={school.planIsTrial} daysLeft={daysLeft} />
      ) : null}
      {children}
    </AppShell>
  );
}
