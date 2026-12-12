import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/shared/page-header";
import { AttendanceImport } from "@/components/attendance/attendance-import";
import { UserCheck } from "lucide-react";

export default async function StaffAttendanceImportPage() {
  await requirePermission("attendance.staff.mark");

  return (
    <div>
      <PageHeader icon={UserCheck} tone="emerald" title="Import Past Staff Attendance" description="Bring in staff attendance from your old registers." />
      <AttendanceImport target="staff" defaultMonth={new Date().toISOString().slice(0, 7)} />
    </div>
  );
}
