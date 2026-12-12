import Link from "next/link";
import { CalendarCheck, GraduationCap, UserPlus2, Users } from "lucide-react";
import type { AdminDashboardData, Insight } from "@/lib/dashboard/admin";
import { roleCan, type Access } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { semanticToneClass } from "@/lib/tones";
import { AttendanceOverview } from "./attendance-overview";
import { AskButton } from "./dashboard-assistant";
import { SectionTitle, StatRow, type DashboardStat } from "./stat-row";
import { FeeOverview, INSIGHT_ICON, UpcomingExams, WidgetLink } from "./widgets";

function signed(n: number, unit: string) {
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}${unit}`;
}

/**
 * Body of the admin/leadership dashboard, under the greeting and ask bar:
 * today's numbers, the attendance trend, and a side column of what's coming
 * up and what the data flagged.
 */
export function AdminDashboard({ data, role }: { data: AdminDashboardData; role: Access }) {
  const k = data.kpis;
  const can = (p: Parameters<typeof roleCan>[1]) => roleCan(role, p);
  // Roles with School Insights see fee totals there, not here.
  const showFees = !!data.fees && !can("dashboard.principal");

  const stats: DashboardStat[] = [
    {
      label: "Students",
      icon: GraduationCap,
      value: k.activeStudents.toLocaleString("en-IN"),
      note: k.studentsChangePct !== null ? `${signed(k.studentsChangePct, "%")} vs last month` : undefined,
      noteTone: k.studentsChangePct !== null && k.studentsChangePct > 0.05 ? "emerald" : k.studentsChangePct !== null && k.studentsChangePct < -0.05 ? "rose" : undefined,
      href: can("students.view") ? "/students?status=ACTIVE" : undefined,
    },
    {
      label: "Attendance today",
      icon: CalendarCheck,
      value: k.todayAttendancePct !== null ? `${Math.round(k.todayAttendancePct)}%` : "–",
      note:
        k.todayMarked > 0
          ? `${k.todayMarked.toLocaleString("en-IN")} of ${k.activeStudentsForAttendance.toLocaleString("en-IN")} marked`
          : "Not marked yet",
      noteTone: k.todayMarked > 0 ? undefined : "amber",
      href: can("attendance.student.view") ? "/attendance/students" : undefined,
    },
    {
      label: "Staff in today",
      icon: Users,
      value: k.staffMarkedToday > 0 ? `${k.staffPresentToday} / ${k.staff}` : String(k.staff),
      note: k.staffMarkedToday > 0 ? undefined : "Not marked yet",
      noteTone: k.staffMarkedToday > 0 ? undefined : "amber",
      href: can("attendance.staff.view") ? "/attendance/staff" : can("staff.view") ? "/staff" : undefined,
    },
    {
      label: "Admissions this month",
      icon: UserPlus2,
      value: String(k.admissionsThisMonth),
      note: `${k.admissionsLastMonth} last month`,
      href: can("students.view") ? "/students?status=ACTIVE&admitted=this-month&sort=admissionDate:desc" : undefined,
    },
  ];

  return (
    <div className="space-y-10">
      <StatRow stats={stats} delay={260} />

      <div
        className="animate-rise grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]"
        style={{ "--stagger-delay": "520ms" } as React.CSSProperties}
      >
        <section aria-labelledby="attendance-title" className="flex min-w-0 flex-col">
          <SectionTitle action={can("attendance.student.view") ? <WidgetLink href="/attendance/students/report">Report</WidgetLink> : null}>
            <span id="attendance-title">Attendance</span>
          </SectionTitle>
          <div className="surface flex flex-1 flex-col p-4 sm:p-5">
            <AttendanceOverview daily={data.attendanceDaily} canMark={can("attendance.student.mark")} fill />
          </div>
        </section>

        <div className="min-w-0 space-y-10">
          {data.exams ? (
            <section aria-labelledby="exams-title">
              <SectionTitle action={<WidgetLink href="/exams" />}>
                <span id="exams-title">Coming up</span>
              </SectionTitle>
              <UpcomingExams exams={data.exams.slice(0, 8)} canCreate={can("exams.manage")} />
            </section>
          ) : null}

          {showFees && data.fees ? (
            <section aria-labelledby="fees-title">
              <SectionTitle action={<WidgetLink href="/fees">Open fees</WidgetLink>}>
                <span id="fees-title">Fees this month</span>
              </SectionTitle>
              <FeeOverview fees={data.fees} />
            </section>
          ) : null}

          {data.insights.length > 0 ? (
            <section aria-labelledby="insights-title">
              <SectionTitle>
                <span id="insights-title">Worth a look</span>
              </SectionTitle>
              <ul className="divide-y border-y">
                {data.insights.map((ins) => (
                  <InsightRow key={ins.id} insight={ins} canAsk={data.canUseAi} />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function InsightRow({ insight, canAsk }: { insight: Insight; canAsk: boolean }) {
  const Icon = INSIGHT_ICON[insight.icon];
  return (
    <li className="flex gap-3 py-3.5">
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-tone", semanticToneClass(insight.tone))} strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <p className="text-[0.875rem] leading-snug text-foreground/90">{insight.text}</p>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
          {canAsk ? (
            <AskButton
              question={`Tell me more about this, with the details behind it: ${insight.text}`}
              className="font-medium text-primary hover:underline hover:underline-offset-4"
            >
              Ask why
            </AskButton>
          ) : null}
          {insight.href ? (
            <Link href={insight.href} className="text-muted-foreground hover:text-foreground hover:underline hover:underline-offset-4">
              Open
            </Link>
          ) : null}
        </div>
      </div>
    </li>
  );
}
