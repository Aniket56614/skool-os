import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { NoticeForm } from "@/components/notices/notice-form";
import { Megaphone } from "lucide-react";

export default async function NewNoticePage() {
  const session = await requirePermission("notices.manage");
  if (!session.schoolId) return null;

  const classes = await prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, orderBy: { order: "asc" } });

  return (
    <div>
      <PageHeader icon={Megaphone} tone="blue" title="New notice" description="Write it once — it reaches everyone you pick on the publish date." />
      <NoticeForm classes={classes.map((c) => ({ id: c.id, name: c.name }))} />
    </div>
  );
}
