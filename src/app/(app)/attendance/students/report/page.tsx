import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionMonthPicker } from "@/components/attendance/section-month-picker";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { computeMonthlySummary, findFrequentAbsentees } from "@/lib/attendance-stats";
import { CalendarCheck, TriangleAlert } from "lucide-react";

function currentMonthIso() {
  return new Date().toISOString().slice(0, 7);
}

export default async function StudentAttendanceReportPage({
  searchParams,
}: PageProps<"/attendance/students/report">) {
  const session = await requirePermission("attendance.student.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;

  const sectionsWhere =
    session.role === "TEACHER" && session.staffId
      ? { schoolId, classTeacherId: session.staffId }
      : { schoolId };

  const sections = await prisma.section.findMany({
    where: sectionsWhere,
    include: { class: true },
    orderBy: [{ class: { order: "asc" } }, { name: "asc" }],
  });

  if (sections.length === 0) {
    return (
      <div>
        <PageHeader icon={CalendarCheck} tone="emerald" title="Student Attendance Report" />
        <EmptyState icon={CalendarCheck} title="No sections found" description="Set up classes and sections first." />
      </div>
    );
  }

  const sectionId = typeof sp.sectionId === "string" ? sp.sectionId : sections[0].id;
  const month = typeof sp.month === "string" ? sp.month : currentMonthIso();
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];

  const [year, monthNum] = month.split("-").map(Number);
  const monthStart = new Date(Date.UTC(year, monthNum - 1, 1));
  const monthEnd = new Date(Date.UTC(year, monthNum, 1));

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);

  const [students, monthRecords, alertStudents] = await Promise.all([
    prisma.student.findMany({
      where: { schoolId, sectionId: section.id, status: "ACTIVE" },
      orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }],
    }),
    prisma.studentAttendance.findMany({
      where: { schoolId, sectionId: section.id, date: { gte: monthStart, lt: monthEnd } },
    }),
    prisma.student.findMany({
      where: { schoolId, sectionId: { in: sections.map((s) => s.id) }, status: "ACTIVE" },
      include: {
        section: { include: { class: true } },
        attendance: { where: { date: { gte: thirtyDaysAgo } }, select: { status: true } },
      },
    }),
  ]);

  const recordsByStudent = new Map<string, typeof monthRecords>();
  for (const r of monthRecords) {
    const list = recordsByStudent.get(r.studentId) ?? [];
    list.push(r);
    recordsByStudent.set(r.studentId, list);
  }

  const absentees = findFrequentAbsentees(
    alertStudents.map((s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`,
      className: `${s.section.class.name}-${s.section.name}`,
      records: s.attendance,
    }))
  ).sort((a, b) => b.absenceCount - a.absenceCount);

  return (
    <div>
      <PageHeader icon={CalendarCheck} tone="emerald"
        title="Student Attendance Report"
        description={`${section.class.name}-${section.name}`}
      />

      <Tabs defaultValue="report">
        <TabsList>
          <TabsTrigger value="report">Report</TabsTrigger>
          <TabsTrigger value="alerts">
            Alerts{absentees.length > 0 ? ` (${absentees.length})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="report" className="mt-4">
          <SectionMonthPicker
            sections={sections.map((s) => ({ id: s.id, label: `${s.class.name} - ${s.name}` }))}
            selectedSectionId={section.id}
            selectedMonth={month}
          />

          {students.length === 0 ? (
            <EmptyState icon={CalendarCheck} title="No students in this section" />
          ) : (
            <div className="surface overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Present</TableHead>
                    <TableHead>Absent</TableHead>
                    <TableHead>Late</TableHead>
                    <TableHead>Half Day</TableHead>
                    <TableHead>Leave</TableHead>
                    <TableHead>Attendance %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.map((s) => {
                    const summary = computeMonthlySummary(recordsByStudent.get(s.id) ?? []);
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="font-medium">
                          {s.firstName} {s.lastName}
                        </TableCell>
                        <TableCell>{summary.counts.PRESENT}</TableCell>
                        <TableCell>{summary.counts.ABSENT}</TableCell>
                        <TableCell>{summary.counts.LATE}</TableCell>
                        <TableCell>{summary.counts.HALF_DAY}</TableCell>
                        <TableCell>{summary.counts.LEAVE}</TableCell>
                        <TableCell>
                          {summary.percentage === null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <Badge
                              variant="outline"
                              className={
                                summary.percentage < 75
                                  ? "border-transparent bg-rose/10 text-rose"
                                  : "border-transparent bg-emerald/10 text-emerald"
                              }
                            >
                              {summary.percentage}%
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="alerts" className="mt-4">
          <p className="mb-3 text-sm text-muted-foreground">
            Students with 3 or more absences, or under 75% attendance, in the last 30 days.
          </p>
          {absentees.length === 0 ? (
            <EmptyState icon={TriangleAlert} title="No attendance alerts" description="No students meet the alert threshold right now." />
          ) : (
            <div className="surface overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Absences (30d)</TableHead>
                    <TableHead>Attendance %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {absentees.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="text-muted-foreground">{s.className}</TableCell>
                      <TableCell>{s.absenceCount}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="border-transparent bg-rose/10 text-rose">
                          {s.percentage ?? "—"}%
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <AutoRefresh />
    </div>
  );
}
