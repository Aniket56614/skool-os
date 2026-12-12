import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { getAlertThresholds, type AlertThresholds } from "@/lib/alerts/settings";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { KpiCard, KpiStrip } from "@/components/dashboard/kpi-card";
import { RunScanButton } from "@/components/alerts/alert-buttons";
import { AlertSection, ResolvedList } from "@/components/alerts/alert-list";
import { AlertSettingsForm } from "@/components/alerts/alert-settings-form";
import { cn } from "@/lib/utils";
import { subDays, differenceInCalendarDays } from "date-fns";
import type { LucideIcon } from "lucide-react";
import {
  BellRing,
  CalendarX2,
  CircleCheck,
  Clock,
  GraduationCap,
  ListTodo,
  ShieldAlert,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import type { AlertType } from "@prisma/client";
import { CONCERN_ALERT_COUNT, CONCERN_ALERT_WINDOW_DAYS } from "@/lib/conduct";

export const dynamic = "force-dynamic";

/** The page's sections: every alert type belongs to exactly one area. */
const AREAS: { id: string; title: string; icon: LucideIcon; types: AlertType[]; rule: (t: AlertThresholds) => string }[] = [
  {
    id: "attendance",
    title: "Attendance",
    icon: CalendarX2,
    types: ["LOW_ATTENDANCE", "REPEATED_ABSENCE"],
    rule: (t) => `Below ${t.attendanceThresholdPct}% over 30 days, or absent ${t.repeatedAbsenceDays} days in a row`,
  },
  {
    id: "fees",
    title: "Fees",
    icon: Wallet,
    types: ["FEE_OVERDUE"],
    rule: (t) => `Overdue fees · parents reminded every ${t.feeReminderIntervalDays} days, up to ${t.feeReminderMaxCount} times`,
  },
  {
    id: "academics",
    title: "Academics",
    icon: GraduationCap,
    types: ["SYLLABUS_BEHIND", "EXAM_DROP"],
    rule: (t) => `Syllabus behind plan, or a subject average down ${t.examDropPoints}+ points between exams`,
  },
  {
    id: "conduct",
    title: "Conduct",
    icon: ShieldAlert,
    types: ["BEHAVIOUR_CONCERN"],
    rule: () => `${CONCERN_ALERT_COUNT}+ concerns logged in ${CONCERN_ALERT_WINDOW_DAYS} days, or a serious concern still open`,
  },
  {
    id: "tasks",
    title: "Tasks",
    icon: ListTodo,
    types: ["TASK_OVERDUE"],
    rule: () => "Assigned tasks past their due date",
  },
];

const SEVERITY_ORDER: Record<string, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };

export default async function AlertsPage({ searchParams }: PageProps<"/alerts">) {
  const session = await requirePermission("alerts.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;

  const sp = await searchParams;
  const expand = typeof sp.expand === "string" ? sp.expand : null;
  const canManage = roleCan(session, "alerts.manage");
  const weekAgo = subDays(new Date(), 7);

  const [openRaw, recentlyResolved, resolvedThisWeek, raisedThisWeek, thresholds] = await Promise.all([
    prisma.alert.findMany({ where: { schoolId, status: "OPEN" }, orderBy: { updatedAt: "desc" } }),
    prisma.alert.findMany({ where: { schoolId, status: "RESOLVED" }, orderBy: { resolvedAt: "desc" }, take: 8 }),
    prisma.alert.count({ where: { schoolId, status: "RESOLVED", resolvedAt: { gte: weekAgo } } }),
    prisma.alert.count({ where: { schoolId, createdAt: { gte: weekAgo } } }),
    getAlertThresholds(schoolId),
  ]);

  const open = [...openRaw].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const critical = open.filter((a) => a.severity === "CRITICAL").length;
  const oldest = open.reduce<Date | null>((min, a) => (!min || a.createdAt < min ? a.createdAt : min), null);
  const oldestDays = oldest ? differenceInCalendarDays(new Date(), oldest) : 0;
  const areas = AREAS.map((area) => {
    const alerts = open.filter((a) => area.types.includes(a.type));
    return { ...area, alerts, critical: alerts.filter((a) => a.severity === "CRITICAL").length };
  });

  return (
    <div>
      <PageHeader
        title="Alerts"
        description="Issues raised automatically from attendance, fees, academics and tasks."
        icon={BellRing}
        actions={canManage ? <RunScanButton /> : undefined}
      />

      <div className="space-y-5 md:space-y-6">
        <KpiStrip label="Alert summary">
          <KpiCard
            embedded
            index={0}
            label="Open"
            value={open.length}
            icon={BellRing}
            context={open.length ? `Oldest raised ${oldestDays === 0 ? "today" : `${oldestDays}d ago`}` : "Nothing waiting"}
          />
          <KpiCard
            embedded
            index={1}
            label="Critical"
            value={critical}
            icon={ShieldAlert}
            tone={critical > 0 ? "rose" : "emerald"}
            context={critical > 0 ? "Handle these first" : "None critical"}
          />
          <KpiCard embedded index={2} label="Raised this week" value={raisedThisWeek} icon={Clock} context="Last 7 days" />
          <KpiCard
            embedded
            index={3}
            label="Resolved this week"
            value={resolvedThisWeek}
            icon={CircleCheck}
            context="Last 7 days"
          />
        </KpiStrip>

        <div className="grid gap-5 md:gap-6 lg:grid-cols-12 lg:items-start">
          <div className="space-y-4 lg:col-span-8">
            <nav aria-label="Alert sections" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {areas.map((area) => (
                <a
                  key={area.id}
                  href={`#${area.id}`}
                  className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-lg border bg-surface px-2.5 text-xs font-medium min-[400px]:gap-2 min-[400px]:px-3 min-[400px]:text-[0.8125rem] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground sm:h-8 sm:text-xs"
                >
                  <area.icon className="size-3.5 shrink-0" strokeWidth={1.9} />
                  <span className="truncate">{area.title}</span>
                  <span
                    className={cn(
                      "ml-auto rounded-full px-1.5 tabular-nums sm:ml-0",
                      area.critical > 0 ? "tone-rose bg-tone/12 text-tone" : "bg-muted text-subtle-foreground"
                    )}
                  >
                    {area.alerts.length}
                  </span>
                </a>
              ))}
            </nav>

            {areas.map((area) => (
              <AlertSection
                key={area.id}
                id={area.id}
                title={area.title}
                icon={area.icon}
                rule={area.rule(thresholds)}
                alerts={area.alerts}
                canManage={canManage}
                expanded={expand === area.id}
              />
            ))}

            <div id="resolved" className="scroll-mt-24">
              <Panel title="Recently resolved" description={`${resolvedThisWeek} resolved this week`} icon={CircleCheck} flush>
                <ResolvedList alerts={recentlyResolved} />
              </Panel>
            </div>
          </div>

          {/* Sticks beside the long alert sections on desktop. */}
          <aside className="lg:sticky lg:top-20 lg:col-span-4">
            <Panel title="Thresholds" description="When each alert fires" icon={SlidersHorizontal} flush>
              <AlertSettingsForm initial={thresholds} canEdit={canManage} />
            </Panel>
          </aside>
        </div>
      </div>
    </div>
  );
}
