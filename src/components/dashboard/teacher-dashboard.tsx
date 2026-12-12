import Link from "next/link";
import { CalendarCheck, ChevronRight, ClipboardList, Repeat, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { cn } from "@/lib/utils";
import { SectionTitle, StatRow } from "./stat-row";
import { WidgetLink } from "./widgets";

export type TeacherDashboardData = {
  classTeacherSections: {
    id: string;
    name: string;
    className: string;
    studentCount: number;
    attendanceMarkedToday: boolean;
  }[];
  subjects: string[];
  myTasks: { id: string; title: string; status: string; dueDate: Date | null }[];
  /** Periods this teacher is covering today for an absent colleague. */
  covers: { id: string; periodName: string; startTime: string; classLabel: string; subjectName: string; forName: string }[];
  ptmToday: { sessionId: string; title: string; booked: number; pending: number } | null;
};

export function TeacherDashboard({ data }: { data: TeacherDashboardData }) {
  const sections = data.classTeacherSections;
  const totalStudents = sections.reduce((sum, s) => sum + s.studentCount, 0);
  const openTasks = data.myTasks.filter((t) => t.status === "PENDING" || t.status === "IN_PROGRESS");
  const marked = sections.filter((s) => s.attendanceMarkedToday).length;

  return (
    <div className="space-y-10">
      {data.covers.length > 0 ? (
        <section id="covers" aria-labelledby="covers-title" className="tone-violet scroll-mt-24 rounded-xl border border-tone/30 bg-tone/5 p-4">
          <h2 id="covers-title" className="text-heading mb-2 flex items-center gap-2">
            <Repeat className="size-4 text-tone" /> Cover periods today
          </h2>
          <ul className="space-y-1.5">
            {data.covers.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="w-24 shrink-0 font-semibold text-foreground">{c.periodName}</span>
                <span className="text-foreground">
                  {c.classLabel} · {c.subjectName}
                </span>
                <span className="text-xs text-muted-foreground">
                  {c.startTime} · for {c.forName}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <StatRow
        delay={260}
        stats={[
          { label: "My classes", icon: Users, value: String(sections.length), note: `${totalStudents.toLocaleString("en-IN")} students`, href: sections.length > 0 ? "/attendance/students" : undefined },
          {
            label: "Attendance marked",
            icon: CalendarCheck,
            value: sections.length > 0 ? `${marked} / ${sections.length}` : "–",
            note: sections.length === 0 ? "No class assigned" : marked === sections.length ? "All done" : "Still to mark",
            noteTone: sections.length > 0 ? (marked === sections.length ? "emerald" : "amber") : undefined,
            href: sections.length > 0 ? "/attendance/students" : undefined,
          },
          { label: "Open tasks", icon: ClipboardList, value: String(openTasks.length), href: "/tasks" },
        ]}
      />

      <div className="animate-rise grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8" style={{ "--stagger-delay": "460ms" } as React.CSSProperties}>
        <section aria-labelledby="classes-title" className="min-w-0">
          <SectionTitle>
            <span id="classes-title">Your classes</span>
          </SectionTitle>
          {sections.length === 0 ? (
            <p className="border-y py-6 text-sm text-muted-foreground">
              You aren’t a class teacher for any section yet. Your school admin can assign one.
            </p>
          ) : (
            <ul className="divide-y border-y">
              {sections.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {s.className} - {s.name}
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                      {s.studentCount} students,{" "}
                      <span className={cn(s.attendanceMarkedToday ? "text-emerald" : "text-amber")}>
                        {s.attendanceMarkedToday ? "marked today" : "not marked today"}
                      </span>
                    </p>
                  </div>
                  <Button asChild size="sm" variant={s.attendanceMarkedToday ? "outline" : "default"} className="max-sm:w-full">
                    <Link href={`/attendance/students?sectionId=${s.id}`}>{s.attendanceMarkedToday ? "Review attendance" : "Mark attendance"}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {data.subjects.length > 0 ? <p className="mt-3 text-[0.8125rem] text-subtle-foreground">You teach {data.subjects.join(", ")}.</p> : null}
        </section>

        <section aria-labelledby="tasks-title" className="min-w-0">
          <SectionTitle action={<WidgetLink href="/tasks" />}>
            <span id="tasks-title">Your tasks</span>
          </SectionTitle>
          {data.myTasks.length === 0 ? (
            <p className="border-y py-6 text-sm text-muted-foreground">No tasks assigned to you.</p>
          ) : (
            <ul className="divide-y border-y">
              {data.myTasks.slice(0, 5).map((t) => (
                <li key={t.id}>
                  <Link href={`/tasks/${t.id}`} className="flex items-center gap-3 py-3 transition-colors hover:text-primary">
                    <span className="min-w-0 flex-1 text-[0.875rem]">{t.title}</span>
                    <StatusBadge status={t.status} />
                    <ChevronRight aria-hidden className="size-3.5 shrink-0 text-subtle-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
