import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/shared/page-header";
import { StaffImport } from "@/components/staff/staff-import";
import { Users } from "lucide-react";

export default async function StaffImportPage() {
  await requirePermission("staff.manage");

  return (
    <div>
      <PageHeader icon={Users} tone="violet" title="Import Staff" description="Add all your teachers and staff from one Excel or CSV file." />
      <StaffImport />
    </div>
  );
}
