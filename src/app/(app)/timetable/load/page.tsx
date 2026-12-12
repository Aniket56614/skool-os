import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { WEEKDAY_LABELS } from "@/lib/weekdays";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import { cn } from "@/lib/utils";
import { BarChart3, CalendarClock } from "lucide-react";

/** Periods per week for every teacher: what's planned, what's placed, and how it falls across the days. */
export default async function TeacherLoadPage() {
  const session = await requirePermission("timetable.manage");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true, currentAcademicYearId: true } });
  const days = school?.workingDays ?? [1, 2, 3, 4, 5, 6];
  const yearId = school?.currentAcademicYearId;

  const header = (
    <PageHeader
      icon={BarChart3}
      title="Teacher Load"
      description="Periods a week per teacher, to spot anyone overloaded or under-used."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href="/timetable">
            <CalendarClock className="h-4 w-4" /> Timetable
          </Link>
        </Button>
      }
    />
  );
  if (!yearId) {
    return (
      <div>
        {header}
        <EmptyState icon={BarChart3} title="No current academic year" description="Set one in School Setup first." />
      </div>
    );
  }

  const [teachers, slots, plans, periodCount] = await Promise.all([
    prisma.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE", ...teachingStaffWhere },
      include: { subjects: { include: { subject: true } } },
      orderBy: { firstName: "asc" },
    }),
    prisma.timetableSlot.findMany({ where: { schoolId, academicYearId: yearId }, select: { staffId: true, dayOfWeek: true } }),
    prisma.sectionSubjectPlan.findMany({ where: { schoolId, academicYearId: yearId, staffId: { not: null } }, select: { staffId: true, periodsPerWeek: true } }),
    prisma.timetablePeriod.count({ where: { schoolId, isBreak: false } }),
  ]);

  const capacity = periodCount * days.length;
  const rows = teachers
    .map((t) => {
      const mine = slots.filter((s) => s.staffId === t.id);
      return {
        id: t.id,
        name: `${t.firstName} ${t.lastName}`,
        subjects: t.subjects.map((s) => s.subject.name).join(", "),
        planned: plans.filter((p) => p.staffId === t.id).reduce((n, p) => n + p.periodsPerWeek, 0),
        scheduled: mine.length,
        perDay: days.map((d) => mine.filter((s) => s.dayOfWeek === d).length),
      };
    })
    .sort((a, b) => b.scheduled - a.scheduled || b.planned - a.planned);

  const busy = rows.filter((r) => r.scheduled > 0);
  const average = busy.length > 0 ? Math.round(busy.reduce((n, r) => n + r.scheduled, 0) / busy.length) : 0;
  // "Heavy" = well above the school's average, or nearly every period of the week.
  const heavy = (n: number) => n > 0 && (n >= capacity * 0.85 || (average > 0 && n >= average * 1.3));

  return (
    <div>
      {header}
      {rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="No teachers yet" description="Add staff with the Teacher role or with subjects." />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {rows.length} teachers · average {average} of {capacity} periods a week · {rows.filter((r) => r.scheduled === 0).length} with nothing
            scheduled
          </p>
          <div className="overflow-hidden rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Teacher</TableHead>
                  <TableHead className="w-64">Periods a week</TableHead>
                  <TableHead className="text-right">Planned</TableHead>
                  {days.map((d) => (
                    <TableHead key={d} className="text-right">
                      {WEEKDAY_LABELS[d].slice(0, 3)}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Free</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/timetable/teacher?staffId=${r.id}`} className="font-medium hover:underline">
                        {r.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{r.subjects || "No subjects yet"}</p>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div
                            className={cn("h-full rounded-full", heavy(r.scheduled) ? "bg-destructive" : "bg-primary")}
                            style={{ width: `${capacity > 0 ? Math.min(100, (r.scheduled / capacity) * 100) : 0}%` }}
                          />
                        </div>
                        <span className={cn("w-8 text-right text-sm font-medium tabular-nums", heavy(r.scheduled) && "text-destructive")}>{r.scheduled}</span>
                      </div>
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", r.planned !== r.scheduled && r.planned > 0 && "text-muted-foreground")}>
                      {r.planned || "—"}
                    </TableCell>
                    {r.perDay.map((n, i) => (
                      <TableCell key={days[i]} className={cn("text-right tabular-nums", n === 0 ? "text-subtle-foreground" : n >= periodCount ? "text-destructive" : "")}>
                        {n}
                      </TableCell>
                    ))}
                    <TableCell className="text-right text-muted-foreground tabular-nums">{Math.max(0, capacity - r.scheduled)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Planned = periods in teaching plans. Red = well above average, or a day with no free period.
          </p>
        </>
      )}
    </div>
  );
}
