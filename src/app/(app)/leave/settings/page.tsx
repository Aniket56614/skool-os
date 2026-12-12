import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { LeaveTypeManager } from "@/components/leave/leave-type-manager";
import { LeaveBalanceEditor } from "@/components/leave/leave-balance-editor";
import { CalendarRange } from "lucide-react";

export default async function LeaveSettingsPage() {
  const session = await requirePermission("leave.manage");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const [leaveTypes, staff] = await Promise.all([
    prisma.leaveType.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
    prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE" }, orderBy: { firstName: "asc" } }),
  ]);

  return (
    <div>
      <PageHeader icon={CalendarRange} tone="violet" title="Leave Settings" description="Configure leave types and adjust individual staff balances." />

      <div className="mb-8">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Leave Types</h2>
        <LeaveTypeManager leaveTypes={leaveTypes} />
      </div>

      <div>
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Adjust Staff Balance</h2>
        <LeaveBalanceEditor
          staff={staff.map((s) => ({ id: s.id, label: `${s.firstName} ${s.lastName}` }))}
          leaveTypes={leaveTypes.filter((lt) => lt.isActive).map((lt) => ({ id: lt.id, label: lt.name }))}
        />
      </div>
    </div>
  );
}
