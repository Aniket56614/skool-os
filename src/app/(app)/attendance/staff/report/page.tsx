import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { computeMonthlySummary, findFrequentAbsentees } from "@/lib/attendance-stats";
import { CalendarCheck, TriangleAlert, UserCheck } from "lucide-react";

function currentMonthIso() {
  return new Date().toISOString().slice(0, 7);
}

export default async function StaffAttendanceReportPage({ searchParams }: PageProps<"/attendance/staff/report">) {
  const session = await requirePermission("attendance.staff.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;

  const month = typeof sp.month === "string" ? sp.month : currentMonthIso();
  const [year, monthNum] = month.split("-").map(Number);
  const monthStart = new Date(Date.UTC(year, monthNum - 1, 1));
  const monthEnd = new Date(Date.UTC(year, monthNum, 1));

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);

  const [staff, monthRecords, alertStaff] = await Promise.all([
    prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE" }, orderBy: { firstName: "asc" } }),
    prisma.staffAttendance.findMany({ where: { schoolId, date: { gte: monthStart, lt: monthEnd } } }),
    prisma.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE" },
      include: { staffAttendances: { where: { date: { gte: thirtyDaysAgo } }, select: { status: true } } },
    }),
  ]);

  const recordsByStaff = new Map<string, typeof monthRecords>();
  for (const r of monthRecords) {
    const list = recordsByStaff.get(r.staffId) ?? [];
    list.push(r);
    recordsByStaff.set(r.staffId, list);
  }

  const absentees = findFrequentAbsentees(
    alertStaff.map((s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`,
      designation: s.designation,
      records: s.staffAttendances,
    }))
  ).sort((a, b) => b.absenceCount - a.absenceCount);

  return (
    <div>
      <PageHeader icon={UserCheck} tone="emerald" title="Staff Attendance Report" />

      <Tabs defaultValue="report">
        <TabsList>
          <TabsTrigger value="report">Report</TabsTrigger>
          <TabsTrigger value="alerts">
            Alerts{absentees.length > 0 ? ` (${absentees.length})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="report" className="mt-4">
          <form method="get" className="mb-4">
            <Input type="month" name="month" defaultValue={month} max={currentMonthIso()} className="w-44" />
          </form>

          {staff.length === 0 ? (
            <EmptyState icon={CalendarCheck} title="No staff found" />
          ) : (
            <div className="surface overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Staff</TableHead>
                    <TableHead>Present</TableHead>
                    <TableHead>Absent</TableHead>
                    <TableHead>Late</TableHead>
                    <TableHead>Half Day</TableHead>
                    <TableHead>Leave</TableHead>
                    <TableHead>Attendance %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {staff.map((s) => {
                    const summary = computeMonthlySummary(recordsByStaff.get(s.id) ?? []);
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="font-medium">
                          {s.firstName} {s.lastName}
                          <span className="ml-2 text-xs text-muted-foreground">{s.designation}</span>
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
            Staff with 3 or more absences, or under 75% attendance, in the last 30 days.
          </p>
          {absentees.length === 0 ? (
            <EmptyState icon={TriangleAlert} title="No attendance alerts" description="No staff meet the alert threshold right now." />
          ) : (
            <div className="surface overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Staff</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>Absences (30d)</TableHead>
                    <TableHead>Attendance %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {absentees.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="text-muted-foreground">{s.designation}</TableCell>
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
    </div>
  );
}
