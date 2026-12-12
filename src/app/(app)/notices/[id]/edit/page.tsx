import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { NoticeForm } from "@/components/notices/notice-form";
import { Megaphone } from "lucide-react";

export default async function EditNoticePage({ params }: PageProps<"/notices/[id]/edit">) {
  const session = await requirePermission("notices.manage");
  if (!session.schoolId) return null;
  const { id } = await params;

  const [notice, classes] = await Promise.all([
    prisma.notice.findFirst({ where: { id, schoolId: session.schoolId }, include: { audiences: true } }),
    prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, orderBy: { order: "asc" } }),
  ]);
  if (!notice) notFound();

  return (
    <div>
      <PageHeader icon={Megaphone} tone="blue" title="Edit notice" description="Changes show up for everyone straight away." />
      <NoticeForm
        classes={classes.map((c) => ({ id: c.id, name: c.name }))}
        notice={{
          id: notice.id,
          title: notice.title,
          description: notice.description,
          priority: notice.priority,
          publishDate: notice.publishDate,
          expiryDate: notice.expiryDate ?? undefined,
          audienceTypes: notice.audiences.filter((a) => a.audienceType !== "CLASS").map((a) => a.audienceType) as (
            | "SCHOOL"
            | "TEACHERS"
            | "STAFF"
            | "PARENTS"
            | "STUDENTS"
          )[],
          classIds: notice.audiences.filter((a) => a.audienceType === "CLASS" && a.classId).map((a) => a.classId!),
        }}
      />
    </div>
  );
}
