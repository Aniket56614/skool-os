import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { StaffForm } from "@/components/staff/staff-form";
import { Users } from "lucide-react";

export default async function NewStaffPage() {
  const session = await requirePermission("staff.manage");
  if (!session.schoolId) return null;

  const [departments, subjects] = await Promise.all([
    prisma.department.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
    prisma.subject.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
  ]);

  return (
    <div>
      <PageHeader icon={Users} tone="violet" title="Add Staff Member" description="Create a profile and login for a new employee." />
      <StaffForm
        departments={departments.map((d) => ({ id: d.id, name: d.name }))}
        subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
      />
    </div>
  );
}
