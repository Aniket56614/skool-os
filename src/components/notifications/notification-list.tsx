"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNowStrict, format } from "date-fns";
import { toast } from "sonner";
import { Bell, BookOpen, CalendarCheck, Check, CheckCheck, Megaphone, Settings2, ShieldCheck, Trash2, Wallet, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markAllNotificationsRead, markNotificationRead, clearReadNotifications } from "@/actions/notifications";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

export type NotificationRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  href: string;
  createdAt: string;
  read: boolean;
};

const META: Record<string, { icon: LucideIcon; tone: Tone; label: string }> = {
  ATTENDANCE: { icon: CalendarCheck, tone: "emerald", label: "Attendance" },
  FEES: { icon: Wallet, tone: "amber", label: "Fees" },
  HOMEWORK: { icon: BookOpen, tone: "cyan", label: "Homework" },
  EXAM: { icon: BookOpen, tone: "violet", label: "Exam" },
  NOTICE: { icon: Megaphone, tone: "blue", label: "Notice" },
  GENERAL: { icon: Settings2, tone: "neutral", label: "General" },
  ALERT: { icon: Bell, tone: "rose", label: "Alert" },
  PLATFORM: { icon: ShieldCheck, tone: "blue", label: "Platform" },
};

export function NotificationToolbar({ unread, hasRead }: { unread: number; hasRead: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={isPending || unread === 0}
        onClick={() =>
          startTransition(async () => {
            const r = await markAllNotificationsRead();
            if (r.error) toast.error(r.error);
            else toast.success(r.success ?? "Done");
            router.refresh();
          })
        }
      >
        <CheckCheck /> Mark all read
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending || !hasRead}
        onClick={() =>
          startTransition(async () => {
            const r = await clearReadNotifications();
            if (r.error) toast.error(r.error);
            else toast.success(r.success ?? "Done");
            router.refresh();
          })
        }
      >
        <Trash2 /> Clear read
      </Button>
    </>
  );
}

export function NotificationList({ items }: { items: NotificationRow[] }) {
  const router = useRouter();
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  function markRead(id: string) {
    setReadIds((p) => new Set(p).add(id));
    startTransition(async () => {
      await markNotificationRead(id);
      router.refresh();
    });
  }

  return (
    <ul className="surface divide-y overflow-hidden">
      {items.map((n, i) => {
        const read = n.read || readIds.has(n.id);
        const meta = META[n.category] ?? META.GENERAL;
        return (
          <li
            key={n.id}
            className={cn("group/n animate-fade-in-up relative transition-colors hover:bg-accent/40", !read && "bg-primary/[0.035]")}
            style={{ "--stagger-delay": `${Math.min(i, 10) * 25}ms` } as React.CSSProperties}
          >
            {!read ? <span aria-hidden className="absolute top-0 bottom-0 left-0 w-0.5 bg-primary" /> : null}
            <Link
              href={n.href}
              onClick={() => !read && markRead(n.id)}
              className="flex gap-4 px-5 py-4 pr-14 outline-none focus-visible:bg-accent/40"
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl bg-tone/12 text-tone ring-1 ring-tone/15 ring-inset", toneClass(meta.tone))}>
                <meta.icon className="size-4" strokeWidth={1.9} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <p className={cn("text-sm", read ? "text-foreground/80" : "font-semibold text-foreground")}>{n.title}</p>
                  <span className={cn("text-[0.6875rem] font-medium text-tone", toneClass(meta.tone))}>{meta.label}</span>
                </div>
                <p className="mt-0.5 text-[0.8125rem] whitespace-pre-line text-muted-foreground">{n.body}</p>
                <p className="mt-1 text-xs text-subtle-foreground" title={format(new Date(n.createdAt), "d MMM yyyy, h:mm a")}>
                  {formatDistanceToNowStrict(new Date(n.createdAt), { addSuffix: true })}
                </p>
              </div>
            </Link>
            {!read ? (
              <button
                type="button"
                onClick={() => markRead(n.id)}
                aria-label="Mark as read"
                className="absolute top-4 right-4 flex size-8 items-center justify-center rounded-lg text-muted-foreground opacity-0 transition-all group-hover/n:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100"
              >
                <Check className="size-4" />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
