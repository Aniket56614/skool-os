import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan, STAFF_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { NoticeBoard, type NoticeListItem } from "@/components/notices/notice-list";
import { Button } from "@/components/ui/button";
import { Megaphone, Plus } from "lucide-react";

const AUDIENCE_LABELS: Record<string, string> = {
  SCHOOL: "Entire school",
  TEACHERS: "Teachers",
  STAFF: "All staff",
  PARENTS: "Parents",
  STUDENTS: "Students",
  CLASS: "Class",
};

function formatDate(d: Date) {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export default async function NoticesPage() {
  const session = await requirePermission("notices.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "notices.manage");

  const today = new Date(new Date().toISOString().slice(0, 10));

  let where: Prisma.NoticeWhereInput;

  if (canManage) {
    where = { schoolId };
  } else {
    const audienceConditions: Prisma.NoticeAudienceWhereInput[] = [{ audienceType: "SCHOOL" }];
    if (session.role === "TEACHER") audienceConditions.push({ audienceType: "TEACHERS" });
    if (STAFF_ROLES.includes(session.role)) audienceConditions.push({ audienceType: "STAFF" });

    if (session.role === "PARENT") {
      audienceConditions.push({ audienceType: "PARENTS" });
      const guardian = await prisma.guardian.findFirst({
        where: { userId: session.userId, schoolId },
        include: { students: { include: { student: true } } },
      });
      const classIds = [...new Set((guardian?.students ?? []).map((sg) => sg.student.classId))];
      if (classIds.length > 0) audienceConditions.push({ audienceType: "CLASS", classId: { in: classIds } });
    }

    if (session.role === "STUDENT") {
      audienceConditions.push({ audienceType: "STUDENTS" });
      const student = await prisma.student.findFirst({ where: { userId: session.userId, schoolId } });
      if (student) audienceConditions.push({ audienceType: "CLASS", classId: student.classId });
    }

    where = {
      schoolId,
      publishDate: { lte: today },
      OR: [{ expiryDate: null }, { expiryDate: { gte: today } }],
      audiences: { some: { OR: audienceConditions } },
    };
  }

  const notices = await prisma.notice.findMany({
    where,
    orderBy: [{ priority: "desc" }, { publishDate: "desc" }],
    include: {
      audiences: { include: { class: { select: { name: true } } } },
      createdBy: { select: { email: true } },
      _count: { select: { attachments: true } },
    },
  });

  const todayKey = today.toISOString().slice(0, 10);
  const items: NoticeListItem[] = notices.map((n) => {
    const publishKey = n.publishDate.toISOString().slice(0, 10);
    const expiryKey = n.expiryDate ? n.expiryDate.toISOString().slice(0, 10) : null;
    return {
      id: n.id,
      title: n.title,
      description: n.description,
      priority: n.priority,
      status: publishKey > todayKey ? "SCHEDULED" : expiryKey && expiryKey < todayKey ? "EXPIRED" : "LIVE",
      publishDate: formatDate(n.publishDate),
      expiryDate: n.expiryDate ? formatDate(n.expiryDate) : null,
      audiences: n.audiences.map((a) =>
        a.audienceType === "CLASS" && a.class ? a.class.name : AUDIENCE_LABELS[a.audienceType]
      ),
      attachmentCount: n._count.attachments,
      postedBy: n.createdBy.email,
    };
  });

  return (
    <div>
      <PageHeader icon={Megaphone} tone="blue"
        title="Notices"
        description={canManage ? "Every notice, including scheduled and expired ones." : "Announcements from your school."}
        actions={
          canManage ? (
            <Button asChild size="sm">
              <Link href="/notices/new">
                <Plus className="h-4 w-4" /> New notice
              </Link>
            </Button>
          ) : undefined
        }
      />

      {items.length === 0 ? (
        <EmptyState icon={Megaphone} title="No notices" description="Notices will show up here." />
      ) : (
        <NoticeBoard items={items} canManage={canManage} />
      )}
    </div>
  );
}
