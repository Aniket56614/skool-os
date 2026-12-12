import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { MarkStaffAttendanceForm } from "@/components/attendance/mark-staff-attendance-form";
import { StaffDatePicker } from "@/components/attendance/staff-date-picker";
import { Button } from "@/components/ui/button";
import { BarChart3, Upload, UserCheck } from "lucide-react";

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default async function StaffAttendancePage({ searchParams }: PageProps<"/attendance/staff">) {
  const session = await requirePermission("attendance.staff.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const schoolId = session.schoolId;

  const date = typeof sp.date === "string" ? sp.date : todayIso();
  const canMark = roleCan(session, "attendance.staff.mark");

  const [staff, existingAttendance] = await Promise.all([
    prisma.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE" },
      orderBy: { firstName: "asc" },
    }),
    prisma.staffAttendance.findMany({ where: { schoolId, date: new Date(date) } }),
  ]);

  const existingMap: Record<string, "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE"> = {};
  for (const a of existingAttendance) existingMap[a.staffId] = a.status;

  // One staff register per day; once saved only the school admin can edit it
  // (mirrors markStaffAttendance).
  // Approved leave pre-fills LEAVE rows, which don't count as taking the register.
  const saved = existingAttendance.some((a) => a.status !== "LEAVE");
  const canEdit = session.role === "SCHOOL_ADMIN";

  return (
    <div>
      <PageHeader icon={UserCheck} tone="emerald"
        title="Staff Attendance"
        description={new Date(date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        actions={
          <>
            {canMark ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/attendance/staff/import">
                  <Upload className="h-4 w-4" /> Import past
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href="/attendance/staff/report">
                <BarChart3 className="h-4 w-4" /> Report
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-4">
        <StaffDatePicker date={date} max={todayIso()} />
      </div>

      {canMark ? (
        <MarkStaffAttendanceForm
          key={date}
          date={date}
          staff={staff.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, designation: s.designation }))}
          existing={existingMap}
          saved={saved}
          canEdit={canEdit}
        />
      ) : (
        <p className="text-sm text-muted-foreground">You do not have permission to mark staff attendance.</p>
      )}
    </div>
  );
}
