import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { PageHeader } from "@/components/shared/page-header";
import { StudentImport } from "@/components/students/student-import";
import { GraduationCap } from "lucide-react";

export default async function StudentImportPage() {
  const session = await requirePermission("students.import");

  return (
    <div>
      <PageHeader icon={GraduationCap} tone="blue" title="Import Students" description="Bulk-admit students from an Excel or CSV file." />
      <StudentImport canGiveLogins={roleCan(session, "students.manage")} />
    </div>
  );
}
