import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AttendanceImport } from "@/components/attendance/attendance-import";
import { CalendarCheck } from "lucide-react";

export default async function StudentAttendanceImportPage() {
  const session = await requirePermission("attendance.student.mark");
  const header = (
    <PageHeader icon={CalendarCheck} tone="emerald" title="Import Past Attendance" description="Bring in student attendance from your old registers." />
  );

  if (session.role === "TEACHER") {
    return (
      <div>
        {header}
        <EmptyState icon={CalendarCheck} title="Admins only" description="Ask your school admin to import past attendance." />
      </div>
    );
  }

  return (
    <div>
      {header}
      <AttendanceImport target="students" defaultMonth={new Date().toISOString().slice(0, 7)} />
    </div>
  );
}
