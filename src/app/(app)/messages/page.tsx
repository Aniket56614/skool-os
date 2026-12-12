import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { MessageSquare } from "lucide-react";

export default async function MessagesPage() {
  const session = await requirePermission("messages.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const unreadByStudent = await prisma.message.groupBy({
    by: ["studentId"],
    where: { schoolId, recipientId: session.userId, readAt: null },
    _count: true,
  });
  const unreadMap = new Map(unreadByStudent.map((u) => [u.studentId, u._count]));

  type Row = { studentId: string; studentName: string; className: string; contactName: string };
  let rows: Row[] = [];

  if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId },
      include: {
        students: {
          include: {
            student: { include: { class: true, section: { include: { classTeacher: true } } } },
          },
        },
      },
    });
    rows = (guardian?.students ?? []).map(({ student }) => ({
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`,
      className: `${student.class.name}-${student.section.name}`,
      contactName: student.section.classTeacher
        ? `${student.section.classTeacher.firstName} ${student.section.classTeacher.lastName}`
        : "No class teacher assigned",
    }));
  } else if (session.role === "TEACHER" && session.staffId) {
    const sections = await prisma.section.findMany({
      where: { schoolId, OR: [{ classTeacherId: session.staffId }, { timetableSlots: { some: { staffId: session.staffId } } }] },
      include: { class: true, students: { where: { status: "ACTIVE" }, orderBy: { firstName: "asc" } } },
    });
    const seen = new Set<string>();
    for (const section of sections) {
      for (const student of section.students) {
        if (seen.has(student.id)) continue;
        seen.add(student.id);
        rows.push({
          studentId: student.id,
          studentName: `${student.firstName} ${student.lastName}`,
          className: `${section.class.name}-${section.name}`,
          contactName: "Parent",
        });
      }
    }
  }

  return (
    <div>
      <PageHeader icon={MessageSquare} tone="blue" title="Messages" description="Direct communication between parents and teachers." />

      {rows.length === 0 ? (
        <EmptyState icon={MessageSquare} title="No conversations yet" description="Threads will show up here." />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const unread = unreadMap.get(row.studentId) ?? 0;
            return (
              <Link
                key={row.studentId}
                href={`/messages/${row.studentId}`}
                className="flex items-center justify-between gap-3 rounded-lg border p-4 hover:bg-accent/50"
              >
                <div className="min-w-0">
                  <p className="font-medium">{row.studentName}</p>
                  <p className="text-sm text-muted-foreground">
                    {row.className} · {session.role === "PARENT" ? row.contactName : "Parent"}
                  </p>
                </div>
                {unread > 0 ? <Badge>{unread} new</Badge> : null}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
