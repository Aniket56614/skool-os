import Link from "next/link";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "./stat-card";
import { ChildSwitcher } from "./child-switcher";
import { EmptyState } from "@/components/shared/empty-state";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";
import {
  CalendarCheck,
  CalendarDays,
  Wallet,
  MessageSquare,
  TrendingUp,
  ArrowUpRight,
  Megaphone,
  Clock,
  BookOpen,
  CheckCircle2,
  XCircle,
  CircleDashed,
  Handshake,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";

export type ParentChildData = {
  id: string;
  name: string;
  photoUrl: string | null;
  admissionNumber: string;
  rollNumber: string | null;
  className: string;
  sectionName: string;
  bloodGroup: string | null;
  attendance: { presentDays: number; markedDays: number; pct: number | null; todayStatus: string | null };
  fees: { pending: number; nextDueDate: string | null; overdue: boolean };
  homework: { id: string; title: string; subjectName: string; dueDate: string; dueInDays: number }[];
  todaySchedule: { periodName: string; startTime: string; endTime: string; subjectName: string; isBreak: boolean }[];
  syllabusProgressPct: number | null;
  unreadMessages: number;
  /** The next parent–teacher meeting for this child's class (parents only). */
  ptm: { id: string; title: string; date: string; bookedAt: string | null; open: boolean } | null;
};

export type ParentNoticeItem = {
  id: string;
  title: string;
  description: string;
  publishDate: string;
};

export type SchoolDayInfo = { isSchoolDay: boolean; holiday: string | null; payOnline?: boolean };
export type UpcomingItem = { id: string; title: string; label: string; date: string; isToday: boolean; href: string };

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

const ATTENDANCE_TODAY: Record<string, { label: string; tone: Tone; icon: LucideIcon }> = {
  PRESENT: { label: "Present", tone: "emerald", icon: CheckCircle2 },
  LATE: { label: "In school, arrived late", tone: "amber", icon: CheckCircle2 },
  HALF_DAY: { label: "Half day", tone: "amber", icon: CircleDashed },
  ABSENT: { label: "Absent", tone: "rose", icon: XCircle },
  LEAVE: { label: "On leave", tone: "blue", icon: CircleDashed },
};

function to12h(t: string) {
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return t;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** One big tappable tile in the Today card. */
function TodayTile({ href, icon: Icon, label, value, hint, tone }: { href?: string; icon: LucideIcon; label: string; value: string; hint?: string | null; tone: Tone }) {
  const body = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tone/12 text-tone">
        <Icon className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className="block text-[0.9375rem] leading-snug font-semibold text-foreground">{value}</span>
        {hint ? <span className="mt-0.5 block text-xs text-pretty text-muted-foreground">{hint}</span> : null}
      </span>
      {href ? <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-subtle-foreground transition-transform group-hover:translate-x-0.5" /> : null}
    </>
  );
  const cls = cn("group flex min-h-24 items-start gap-3 rounded-xl border bg-card p-3.5", href && "transition-colors hover:bg-accent/40", toneClass(tone));
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function TodayCard({ child, day }: { child: ParentChildData; day: SchoolDayInfo }) {
  const status = child.attendance.todayStatus ? ATTENDANCE_TODAY[child.attendance.todayStatus] : null;
  const attendance = status
    ? { value: status.label, tone: status.tone, icon: status.icon, hint: null }
    : day.isSchoolDay
      ? { value: "Not marked yet", tone: "neutral" as Tone, icon: CircleDashed, hint: "Teachers mark attendance in the morning." }
      : { value: day.holiday ? `Holiday: ${day.holiday}` : "No school today", tone: "neutral" as Tone, icon: CalendarDays, hint: null };

  const dueToday = child.homework.filter((h) => h.dueInDays <= 0);
  const dueTomorrow = child.homework.filter((h) => h.dueInDays === 1);
  const soon = [...dueToday, ...dueTomorrow];
  const homework =
    soon.length === 0
      ? { value: child.homework.length ? "Nothing due today or tomorrow" : "No homework pending", hint: child.homework[0] ? `Next: ${child.homework[0].subjectName}, due ${child.homework[0].dueDate}` : null, tone: "emerald" as Tone }
      : {
          value: [dueToday.length ? `${dueToday.length} due today` : null, dueTomorrow.length ? `${dueTomorrow.length} due tomorrow` : null].filter(Boolean).join(", "),
          hint: soon
            .slice(0, 2)
            .map((h) => `${h.subjectName}: ${h.title}`)
            .join(" · "),
          tone: dueToday.length ? ("amber" as Tone) : ("blue" as Tone),
        };

  const fees =
    child.fees.pending > 0
      ? { value: `₹${child.fees.pending.toLocaleString("en-IN")} to pay`, hint: [child.fees.overdue ? "Overdue. Please pay soon." : child.fees.nextDueDate ? `Next due ${child.fees.nextDueDate}` : null, day.payOnline ? "Tap to pay online." : null].filter(Boolean).join(" ") || null, tone: (child.fees.overdue ? "rose" : "amber") as Tone }
      : { value: "All fees paid", hint: null, tone: "emerald" as Tone };

  return (
    <section aria-label={`Today for ${child.name}`} className="space-y-2.5">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <TodayTile icon={attendance.icon} label="In school today?" value={attendance.value} hint={attendance.hint} tone={attendance.tone} />
        <TodayTile href="/homework" icon={BookOpen} label="Homework" value={homework.value} hint={homework.hint} tone={homework.tone} />
        <TodayTile href="/fees" icon={Wallet} label="Fees" value={fees.value} hint={fees.hint} tone={fees.tone} />
      </div>
      {child.ptm ? (
        <Link
          href={`/ptm/${child.ptm.id}`}
          className={cn("flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition-colors hover:bg-accent/40", child.ptm.bookedAt ? "tone-cyan" : "tone-amber border-tone/40 bg-tone/5")}
        >
          <Handshake className="h-4 w-4 shrink-0 text-tone" />
          <span className="min-w-0 flex-1">
            {child.ptm.bookedAt ? (
              <>
                Parent–teacher meeting on <span className="font-medium text-foreground">{child.ptm.date}</span> at <span className="font-medium text-foreground">{to12h(child.ptm.bookedAt)}</span>
              </>
            ) : child.ptm.open ? (
              <>
                <span className="font-medium text-foreground">Book your parent–teacher meeting</span> for {child.ptm.date}
              </>
            ) : (
              <>Parent–teacher meeting on {child.ptm.date}. Booking has closed</>
            )}
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-subtle-foreground" />
        </Link>
      ) : null}
    </section>
  );
}

function ChildPanel({ child, day, showMessaging }: { child: ParentChildData; day: SchoolDayInfo; showMessaging: boolean }) {
  return (
    <Card className="max-sm:[--card-spacing:--spacing(4)]">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar className="size-11 sm:size-12">
            {child.photoUrl ? <AvatarImage src={child.photoUrl} alt={child.name} /> : null}
            <AvatarFallback className="bg-primary/10 text-primary font-semibold">{initials(child.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <CardTitle className="text-base">{child.name}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {child.className}-{child.sectionName} · Admission No. {child.admissionNumber}
              {child.rollNumber ? ` · Roll No. ${child.rollNumber}` : ""}
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <TodayCard child={child} day={day} />

        <div className={`grid grid-cols-2 gap-2.5 sm:gap-4 ${showMessaging ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          <StatCard
            label="Attendance (30d)"
            value={child.attendance.pct !== null ? `${child.attendance.pct}%` : "—"}
            subtext={`${child.attendance.presentDays}/${child.attendance.markedDays} days present`}
            icon={CalendarCheck}
            tone={child.attendance.pct !== null && child.attendance.pct < 75 ? "warning" : "default"}
          />
          <StatCard label="Syllabus Progress" value={child.syllabusProgressPct !== null ? `${child.syllabusProgressPct}%` : "—"} icon={TrendingUp} />
          {showMessaging ? (
            <StatCard label="Unread Messages" value={child.unreadMessages.toString()} icon={MessageSquare} tone={child.unreadMessages > 0 ? "warning" : "default"} />
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border p-3">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-medium">Today&apos;s Schedule</h3>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </div>
            {child.todaySchedule.length === 0 ? (
              <p className="text-sm text-muted-foreground">No periods scheduled today.</p>
            ) : (
              <div className="space-y-1.5">
                {child.todaySchedule.map((slot, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className={slot.isBreak ? "text-muted-foreground italic" : "font-medium"}>{slot.subjectName}</span>
                    <span className="text-xs text-muted-foreground">
                      {slot.startTime}–{slot.endTime}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border p-3">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-medium">Upcoming Homework</h3>
              <Button asChild variant="ghost" size="sm" className="h-6 px-1.5 text-xs">
                <Link href="/homework">
                  View all <ArrowUpRight className="h-3 w-3" />
                </Link>
              </Button>
            </div>
            {child.homework.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing due soon.</p>
            ) : (
              <div className="space-y-1.5">
                {child.homework.map((h) => (
                  <div key={h.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">
                      {h.subjectName}: {h.title}
                    </span>
                    <span className={cn("shrink-0 text-xs", h.dueInDays <= 0 ? "text-amber" : "text-muted-foreground")}>
                      {h.dueInDays <= 0 ? "Today" : h.dueInDays === 1 ? "Tomorrow" : h.dueDate}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/exams">Exams &amp; Results</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/academics">Academic Progress</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/calendar">Calendar</Link>
          </Button>
          {showMessaging ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href={`/messages/${child.id}`}>Message Teacher</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/requests">Certificates &amp; concessions</Link>
              </Button>
            </>
          ) : null}
        </div>

        {child.syllabusProgressPct !== null ? <Progress value={child.syllabusProgressPct} className="h-1.5" /> : null}
      </CardContent>
    </Card>
  );
}

export function ParentDashboard({
  students,
  notices,
  showMessaging = true,
  day = { isSchoolDay: true, holiday: null },
  upcoming = [],
}: {
  students: ParentChildData[];
  notices: ParentNoticeItem[];
  /** Hidden for a STUDENT's own dashboard — messaging is a parent-teacher channel, not student-teacher. */
  showMessaging?: boolean;
  day?: SchoolDayInfo;
  upcoming?: UpcomingItem[];
}) {
  if (students.length === 0) {
    return (
      <EmptyState
        icon={CalendarCheck}
        title="No student linked to your account"
        description="Contact your school office to link your child's profile to this login."
      />
    );
  }

  const panels: Record<string, ReactNode> = Object.fromEntries(students.map((c) => [c.id, <ChildPanel key={c.id} child={c} day={day} showMessaging={showMessaging} />]));

  return (
    <div className="space-y-6">
      {students.length > 1 ? (
        <ChildSwitcher tabs={students.map((c) => ({ id: c.id, label: c.name.split(" ")[0], initials: initials(c.name) }))} panels={panels} />
      ) : (
        panels[students[0].id]
      )}

      {upcoming.length ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="text-base">Coming up</CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link href="/calendar">
                Calendar <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {upcoming.map((u) => (
                <li key={u.id}>
                  <Link href={u.href} className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:bg-accent/50">
                    <span className="min-w-0">
                      <span className="block font-medium">{u.title}</span>
                      <span className="block text-xs text-muted-foreground">{u.label}</span>
                    </span>
                    <span className={cn("shrink-0 text-xs", u.isToday ? "font-medium text-primary" : "text-muted-foreground")}>{u.isToday ? "Today" : u.date}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="text-base">Latest Notices</CardTitle>
          <Button asChild variant="ghost" size="sm">
            <Link href="/notices">
              View all <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {notices.length === 0 ? (
            <EmptyState icon={Megaphone} title="No notices" description="Notices for you will show up here." />
          ) : (
            <div className="space-y-2">
              {notices.map((n) => (
                <Link key={n.id} href="/notices" className="block rounded-lg border p-3 hover:bg-accent/50">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate font-medium">{n.title}</p>
                    <span className="shrink-0 text-xs text-muted-foreground">{n.publishDate}</span>
                  </div>
                  <p className="line-clamp-3 text-sm text-muted-foreground sm:line-clamp-2">{n.description}</p>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
