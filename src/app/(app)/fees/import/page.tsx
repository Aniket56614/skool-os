import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { FeeImport } from "@/components/fees/fee-import";
import { Wallet } from "lucide-react";

export default async function FeeImportPage() {
  const session = await requirePermission("fees.view");
  if (!session.schoolId) return null;
  const canManage = roleCan(session, "fees.manage");
  const canCollect = roleCan(session, "fees.collect");
  if (!canManage && !canCollect) notFound();

  const years = await prisma.academicYear.findMany({ where: { schoolId: session.schoolId }, orderBy: { startDate: "desc" } });
  const year = years.find((y) => y.isActive) ?? years[0];

  return (
    <div>
      <PageHeader icon={Wallet} tone="emerald" title="Import Fee Records" description="Bring in pending dues and fees already collected." />
      {year ? (
        <FeeImport canManage={canManage} canCollect={canCollect} yearName={year.name} yearNames={years.map((y) => y.name)} />
      ) : (
        <EmptyState icon={Wallet} title="No academic year configured" description="Set up an academic year in School Setup first." />
      )}
    </div>
  );
}
