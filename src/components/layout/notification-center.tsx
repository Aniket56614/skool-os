"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { differenceInDays, differenceInHours, differenceInMinutes, format } from "date-fns";
import { toast } from "sonner";
import {
  Bell,
  CalendarCheck,
  Wallet,
  BookOpen,
  Megaphone,
  Settings2,
  ClipboardList,
  CheckCheck,
  Check,
  ArrowRight,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { markNotificationRead, markAllNotificationsRead, clearReadNotifications } from "@/actions/notifications";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

export type NotificationItem = {
  id: string;
  kind: "notification" | "task";
  title: string;
  body?: string;
  category: string; // NotificationCategory or "TASK"
  href: string;
  createdAt: string; // ISO
  read: boolean;
};

type TabKey = "all" | "attendance" | "fees" | "academics" | "notices" | "tasks" | "system";

const TABS: { key: TabKey; label: string; match: (c: string) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "attendance", label: "Attendance", match: (c) => c === "ATTENDANCE" },
  { key: "fees", label: "Fees", match: (c) => c === "FEES" },
  { key: "academics", label: "Academics", match: (c) => c === "HOMEWORK" || c === "EXAM" },
  { key: "notices", label: "Notices", match: (c) => c === "NOTICE" },
  { key: "tasks", label: "Tasks", match: (c) => c === "TASK" },
  { key: "system", label: "System", match: (c) => c === "GENERAL" || c === "ALERT" || c === "PLATFORM" },
];

const CATEGORY_META: Record<string, { icon: LucideIcon; tone: Tone; label: string }> = {
  ATTENDANCE: { icon: CalendarCheck, tone: "emerald", label: "Attendance" },
  FEES: { icon: Wallet, tone: "amber", label: "Fees" },
  HOMEWORK: { icon: BookOpen, tone: "cyan", label: "Homework" },
  EXAM: { icon: BookOpen, tone: "violet", label: "Exams" },
  NOTICE: { icon: Megaphone, tone: "blue", label: "Notice" },
  GENERAL: { icon: Settings2, tone: "neutral", label: "System" },
  ALERT: { icon: Bell, tone: "rose", label: "Alert" },
  TASK: { icon: ClipboardList, tone: "violet", label: "Task" },
  PLATFORM: { icon: ShieldCheck, tone: "blue", label: "Platform" },
};

/** "now", "12m", "4h", "3d", then a date — short enough to sit beside a title. */
function shortAgo(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const mins = differenceInMinutes(now, date);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = differenceInHours(now, date);
  if (hours < 24) return `${hours}h`;
  const days = differenceInDays(now, date);
  if (days < 7) return `${days}d`;
  return format(date, date.getFullYear() === now.getFullYear() ? "d MMM" : "d MMM yy");
}

export function NotificationCenter({ items, unreadCount }: { items: NotificationItem[]; unreadCount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<TabKey>("all");
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [cleared, setCleared] = useState(false);
  const [isPending, startTransition] = useTransition();

  const list = useMemo(
    () =>
      items
        .map((i) => ({ ...i, read: i.read || readIds.has(i.id) }))
        .filter((i) => !(cleared && i.kind === "notification" && i.read)),
    [items, readIds, cleared]
  );
  const visible = list.filter((i) => TABS.find((t) => t.key === tab)!.match(i.category));
  // Only offer categories that have something in them; with one category there's nothing to filter.
  const tabs = TABS.filter((t) => t.key === "all" || t.key === tab || list.some((i) => t.match(i.category)));
  const showTabs = tabs.length > 2 || tab !== "all";

  const localUnread = Math.max(0, unreadCount - items.filter((i) => i.kind === "notification" && !i.read && readIds.has(i.id)).length);
  const taskCount = items.filter((i) => i.kind === "task").length;
  const badgeCount = localUnread + taskCount;
  const hasRead = list.some((i) => i.kind === "notification" && i.read);

  const sections = [
    { key: "todo", label: "To do", rows: visible.filter((i) => i.kind === "task") },
    { key: "new", label: "New", rows: visible.filter((i) => i.kind === "notification" && !i.read) },
    { key: "earlier", label: "Earlier", rows: visible.filter((i) => i.kind === "notification" && i.read) },
  ].filter((s) => s.rows.length > 0);

  const summary =
    badgeCount === 0
      ? "You're all caught up"
      : [localUnread ? `${localUnread} unread` : null, taskCount ? `${taskCount} ${taskCount === 1 ? "task" : "tasks"} to do` : null]
          .filter(Boolean)
          .join(" · ");

  function markRead(id: string) {
    setReadIds((prev) => new Set(prev).add(id));
    startTransition(async () => {
      await markNotificationRead(id);
      router.refresh();
    });
  }

  function markAll() {
    setReadIds(new Set(items.filter((i) => i.kind === "notification").map((i) => i.id)));
    startTransition(async () => {
      const res = await markAllNotificationsRead();
      if (res.success) toast.success(res.success);
      router.refresh();
    });
  }

  function clearRead() {
    setCleared(true);
    startTransition(async () => {
      const res = await clearReadNotifications();
      if (res.success) toast.success(res.success);
      router.refresh();
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative rounded-full md:size-8 md:rounded-lg"
                  aria-label={`Notifications${badgeCount ? `, ${badgeCount} unread` : ""}`}
                >
                  <Bell className="size-5 md:size-4" strokeWidth={1.75} />
                  {badgeCount > 0 ? (
                    <span className="absolute top-1 right-1 md:top-0.5 md:right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[0.5625rem] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background">
                      {badgeCount > 9 ? "9+" : badgeCount}
                    </span>
                  ) : null}
                </Button>
              }
            />
          }
        />
        <TooltipContent>Notifications</TooltipContent>
      </Tooltip>

      <PopoverContent
        align="end"
        sideOffset={10}
        className="w-[calc(100vw-1rem)] gap-0 overflow-hidden rounded-2xl p-0 sm:w-[420px]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
          <div className="min-w-0">
            <p className="text-heading leading-tight">Notifications</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{summary}</p>
          </div>
          {localUnread > 0 ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={markAll}
              disabled={isPending}
              className="-mr-1.5 shrink-0 text-primary hover:bg-primary/10 hover:text-primary"
            >
              <CheckCheck /> Mark all read
            </Button>
          ) : null}
        </div>

        {/* Category filter — wraps, never scrolls sideways */}
        {showTabs ? (
          <div role="tablist" aria-label="Notification categories" className="flex flex-wrap gap-1.5 px-4 pb-3">
            {tabs.map((t) => {
              const count = list.filter((i) => t.match(i.category) && (i.kind === "task" || !i.read)).length;
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 pointer-coarse:h-8",
                    active
                      ? "border-primary/40 bg-primary/12 text-primary"
                      : "border-border text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  )}
                >
                  {t.label}
                  {count > 0 && t.key !== "all" ? <span className="tabular-nums opacity-80">{count}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Feed */}
        <div className="max-h-[min(460px,calc(100dvh-14rem))] overflow-y-auto overscroll-contain border-t">
          {sections.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <div className="relative mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Bell className="size-5" strokeWidth={1.75} />
                <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-popover ring-2 ring-popover">
                  <Check className="size-3.5 text-primary" strokeWidth={2.5} />
                </span>
              </div>
              <p className="text-sm font-medium">You&apos;re all caught up</p>
              <p className="mt-1 text-xs text-muted-foreground">We&apos;ll let you know when something needs you.</p>
            </div>
          ) : (
            sections.map((section) => (
              <section key={section.key} aria-label={section.label}>
                <p className="sticky top-0 z-10 bg-popover/95 px-4 pt-3 pb-1.5 text-[0.6875rem] font-semibold tracking-wide text-subtle-foreground uppercase backdrop-blur">
                  {section.label}
                </p>
                <ul className="px-2 pb-1.5">
                  {section.rows.map((n, i) => (
                    <Row
                      key={n.id}
                      item={n}
                      index={i}
                      onOpen={() => {
                        setOpen(false);
                        if (n.kind === "notification" && !n.read) markRead(n.id);
                      }}
                      onMarkRead={() => markRead(n.id)}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={clearRead}
            disabled={isPending || !hasRead}
            className="text-muted-foreground"
          >
            Clear read
          </Button>
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="group/all flex h-8 items-center gap-1.5 rounded-lg px-3 text-[0.8125rem] font-medium text-foreground transition-colors outline-none hover:bg-accent focus-visible:bg-accent pointer-coarse:h-10"
          >
            View all
            <ArrowRight className="size-3.5 transition-transform group-hover/all:translate-x-0.5" />
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Row({
  item: n,
  index,
  onOpen,
  onMarkRead,
}: {
  item: NotificationItem;
  index: number;
  onOpen: () => void;
  onMarkRead: () => void;
}) {
  const meta = CATEGORY_META[n.category] ?? CATEGORY_META.GENERAL;
  const unread = n.kind === "task" || !n.read;

  return (
    <li
      className="group/n animate-fade-in-up relative"
      style={{ "--stagger-delay": `${Math.min(index, 8) * 25}ms` } as React.CSSProperties}
    >
      <Link
        href={n.href}
        onClick={onOpen}
        className="flex gap-3 rounded-xl px-2 py-2.5 pr-10 transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent/60 pointer-coarse:py-3"
      >
        <div
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl bg-tone/12 text-tone",
            !unread && "opacity-60",
            toneClass(meta.tone)
          )}
        >
          <meta.icon className="size-4.25" strokeWidth={1.85} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <p className={cn("min-w-0 flex-1 truncate text-[0.8125rem] pointer-coarse:text-sm", unread ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {n.title}
            </p>
            <time dateTime={n.createdAt} className="shrink-0 text-[0.6875rem] text-subtle-foreground tabular-nums">
              {shortAgo(n.createdAt)}
            </time>
          </div>
          {n.body ? (
            <p className={cn("mt-0.5 line-clamp-2 max-md:line-clamp-none text-xs leading-relaxed pointer-coarse:text-[0.8125rem]", unread ? "text-muted-foreground" : "text-subtle-foreground")}>
              {n.body}
            </p>
          ) : null}
          <p className="mt-1 text-[0.6875rem] text-subtle-foreground">{meta.label}</p>
        </div>
      </Link>

      {n.kind === "notification" && !n.read ? (
        <button
          type="button"
          onClick={onMarkRead}
          aria-label="Mark as read"
          className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:size-9"
        >
          <span className="size-2 rounded-full bg-primary group-hover/n:hidden group-focus-within/n:hidden" />
          <Check className="hidden size-3.5 group-hover/n:block group-focus-within/n:block" />
        </button>
      ) : n.kind === "task" ? (
        <span className="absolute top-1/2 right-4.5 size-2 -translate-y-1/2 rounded-full bg-primary" aria-hidden />
      ) : null}
    </li>
  );
}
