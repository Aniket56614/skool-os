import Link from "next/link";
import type { NotificationCategory, Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { notificationHref } from "@/lib/notifications";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { NotificationList, NotificationToolbar } from "@/components/notifications/notification-list";
import { Bell, BellOff } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS: { key: string; label: string; categories?: NotificationCategory[] }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "attendance", label: "Attendance", categories: ["ATTENDANCE"] },
  { key: "fees", label: "Fees", categories: ["FEES"] },
  { key: "academics", label: "Academics", categories: ["HOMEWORK", "EXAM"] },
  { key: "notices", label: "Notices", categories: ["NOTICE"] },
  { key: "system", label: "System", categories: ["GENERAL", "ALERT"] },
];

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const session = await requireUser();
  const sp = await searchParams;
  if (session.role === "SUPER_ADMIN") return <PlatformNotifications userId={session.userId} unreadOnly={sp.tab === "unread"} />;
  const tabKey = typeof sp.tab === "string" && TABS.some((t) => t.key === sp.tab) ? sp.tab : "all";
  const tab = TABS.find((t) => t.key === tabKey)!;

  const where: Prisma.NotificationRecipientWhereInput = {
    userId: session.userId,
    ...(tab.key === "unread" ? { readAt: null } : {}),
    ...(tab.categories ? { notification: { category: { in: tab.categories } } } : {}),
  };

  const [recipients, unread, readCount, byCategory] = await Promise.all([
    prisma.notificationRecipient.findMany({ where, include: { notification: true }, orderBy: { createdAt: "desc" }, take: 60 }),
    prisma.notificationRecipient.count({ where: { userId: session.userId, readAt: null } }),
    prisma.notificationRecipient.count({ where: { userId: session.userId, readAt: { not: null } } }),
    prisma.notificationRecipient.findMany({
      where: { userId: session.userId, readAt: null },
      select: { notification: { select: { category: true } } },
    }),
  ]);

  const unreadFor = (t: (typeof TABS)[number]) =>
    t.key === "all" || t.key === "unread"
      ? unread
      : byCategory.filter((r) => t.categories?.includes(r.notification.category)).length;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Notifications"
        icon={Bell}
        tone="blue"
        description={unread > 0 ? `You have ${unread} unread notification${unread === 1 ? "" : "s"}.` : "You're all caught up."}
        actions={<NotificationToolbar unread={unread} hasRead={readCount > 0} />}
      />

      <nav aria-label="Notification categories" className="mb-4 flex flex-wrap gap-x-1 border-b">
        {TABS.map((t) => {
          const count = unreadFor(t);
          const active = t.key === tabKey;
          return (
            <Link
              key={t.key}
              href={t.key === "all" ? "/notifications" : `/notifications?tab=${t.key}`}
              aria-current={active ? "page" : undefined}
              scroll={false}
              className={cn(
                "relative flex h-10 shrink-0 items-center gap-1.5 px-3 text-[0.8125rem] font-medium transition-colors",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
              {count > 0 ? (
                <span className="rounded-full bg-primary/15 px-1.5 text-[0.625rem] font-semibold text-primary tabular-nums">{count}</span>
              ) : null}
              {active ? <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" /> : null}
            </Link>
          );
        })}
      </nav>

      {recipients.length === 0 ? (
        <EmptyState
          icon={BellOff}
          tone="blue"
          title={tabKey === "all" ? "No notifications yet" : `Nothing in ${tab.label.toLowerCase()}`}
          description={
            tabKey === "all"
              ? "Updates about attendance, fees, exams and notices will show up here."
              : "You're all caught up in this category."
          }
        />
      ) : (
        <NotificationList
          items={recipients.map((r) => ({
            id: r.id,
            title: r.translatedTitle ?? r.notification.title,
            body: r.translatedBody ?? r.notification.body,
            category: r.notification.category,
            href: notificationHref(r.notification.category, r.notification.relatedEntityId, r.notification.relatedEntityType),
            createdAt: r.notification.createdAt.toISOString(),
            read: !!r.readAt,
          }))}
        />
      )}
    </div>
  );
}

/** A Super Admin's notifications: tickets, trial requests, failed jobs and schools at their limit. */
async function PlatformNotifications({ userId, unreadOnly }: { userId: string; unreadOnly: boolean }) {
  const [items, unread, readCount] = await Promise.all([
    prisma.platformNotification.findMany({ where: { userId, ...(unreadOnly ? { readAt: null } : {}) }, orderBy: { createdAt: "desc" }, take: 60 }),
    prisma.platformNotification.count({ where: { userId, readAt: null } }),
    prisma.platformNotification.count({ where: { userId, readAt: { not: null } } }),
  ]);
  const tabs = [
    { key: "all", label: "All", href: "/notifications" },
    { key: "unread", label: "Unread", href: "/notifications?tab=unread" },
  ];
  const tabKey = unreadOnly ? "unread" : "all";

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Notifications"
        icon={Bell}
        tone="blue"
        description={unread > 0 ? `You have ${unread} unread notification${unread === 1 ? "" : "s"}.` : "You're all caught up."}
        actions={<NotificationToolbar unread={unread} hasRead={readCount > 0} />}
      />
      <nav aria-label="Notification filters" className="mb-4 flex flex-wrap gap-x-1 border-b">
        {tabs.map((t) => {
          const active = t.key === tabKey;
          return (
            <Link
              key={t.key}
              href={t.href}
              aria-current={active ? "page" : undefined}
              scroll={false}
              className={cn("relative flex h-10 shrink-0 items-center gap-1.5 px-3 text-[0.8125rem] font-medium transition-colors", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {t.label}
              {t.key === "unread" && unread > 0 ? (
                <span className="rounded-full bg-primary/15 px-1.5 text-[0.625rem] font-semibold text-primary tabular-nums">{unread}</span>
              ) : null}
              {active ? <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" /> : null}
            </Link>
          );
        })}
      </nav>
      {items.length === 0 ? (
        <EmptyState
          icon={BellOff}
          tone="blue"
          title={unreadOnly ? "Nothing unread" : "No notifications yet"}
          description="New tickets and replies, tickets assigned to you, trial requests, failed daily jobs and schools hitting their limits show up here."
        />
      ) : (
        <NotificationList
          items={items.map((n) => ({
            id: `p:${n.id}`,
            title: n.title,
            body: n.body ?? "",
            category: "PLATFORM",
            href: n.href ?? "/dashboard",
            createdAt: n.createdAt.toISOString(),
            read: !!n.readAt,
          }))}
        />
      )}
    </div>
  );
}
