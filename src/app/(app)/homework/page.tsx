import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { HomeworkList, HomeworkSummary, type HomeworkListItem, type HomeworkViewer } from "@/components/homework/homework-list";
import { Button } from "@/components/ui/button";
import { daysUntil, dueDateParts, schoolTodayKey, shortDueDate, submissionStatus } from "@/lib/homework";
import type { Tone } from "@/lib/tones";
import { BookOpen, Plus } from "lucide-react";

const homeworkInclude = {
  section: { include: { class: true } },
  subject: true,
  _count: { select: { attachments: true } },
} as const;

export default async function HomeworkPage() {
  const session = await requirePermission("homework.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "homework.manage");
  const todayKey = schoolTodayKey();

  function baseItem(hw: {
    id: string;
    title: string;
    dueDate: Date;
    section: { name: string; class: { name: string; order: number } };
    subject: { name: string };
    _count: { attachments: number };
  }): HomeworkListItem {
    const { day, month } = dueDateParts(hw.dueDate);
    return {
      id: hw.id,
      title: hw.title,
      sectionLabel: `${hw.section.class.name}-${hw.section.name}`,
      className: hw.section.class.name,
      classOrder: hw.section.class.order,
      subjectName: hw.subject.name,
      dueDay: day,
      dueMonth: month,
      dueDateLabel: shortDueDate(hw.dueDate),
      daysLeft: daysUntil(hw.dueDate, todayKey),
      attachmentCount: hw._count.attachments,
    };
  }

  let viewer: HomeworkViewer = "staff";
  let items: HomeworkListItem[] = [];

  if (session.role === "STUDENT") {
    viewer = "student";
    const student = await prisma.student.findFirst({ where: { userId: session.userId, schoolId } });
    if (student) {
      const [homeworks, submissions] = await Promise.all([
        prisma.homework.findMany({ where: { schoolId, sectionId: student.sectionId }, include: homeworkInclude, orderBy: { dueDate: "desc" } }),
        prisma.homeworkSubmission.findMany({ where: { studentId: student.id } }),
      ]);
      const byHomework = new Map(submissions.map((s) => [s.homeworkId, s]));
      items = homeworks.map((hw) => {
        const sub = byHomework.get(hw.id);
        return { ...baseItem(hw), status: submissionStatus(sub?.submittedAt, hw.dueDate), grade: sub?.reviewedAt ? sub.grade : null };
      });
    }
  } else if (session.role === "PARENT") {
    viewer = "parent";
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId },
      include: { students: { include: { student: true } } },
    });
    const children = (guardian?.students ?? []).map((sg) => sg.student);
    const sectionIds = [...new Set(children.map((c) => c.sectionId))];
    if (sectionIds.length > 0) {
      const [homeworks, submissions] = await Promise.all([
        prisma.homework.findMany({ where: { schoolId, sectionId: { in: sectionIds } }, include: homeworkInclude, orderBy: { dueDate: "desc" } }),
        prisma.homeworkSubmission.findMany({ where: { studentId: { in: children.map((c) => c.id) } } }),
      ]);
      const submittedAt = new Map(submissions.map((s) => [`${s.homeworkId}:${s.studentId}`, s.submittedAt]));
      items = homeworks.map((hw) => ({
        ...baseItem(hw),
        children: children
          .filter((c) => c.sectionId === hw.sectionId)
          .map((c) => ({ name: c.firstName, status: submissionStatus(submittedAt.get(`${hw.id}:${c.id}`), hw.dueDate) })),
      }));
    }
  } else {
    const where = session.role === "TEACHER" ? { schoolId, createdById: session.userId } : { schoolId };
    const homeworks = await prisma.homework.findMany({
      where,
      include: {
        ...homeworkInclude,
        section: { include: { class: true, _count: { select: { students: { where: { status: "ACTIVE" } } } } } },
        _count: { select: { attachments: true, submissions: { where: { submittedAt: { not: null } } } } },
      },
      orderBy: { dueDate: "desc" },
    });
    items = homeworks.map((hw) => ({
      ...baseItem(hw),
      submitted: hw._count.submissions,
      total: hw.section._count.students,
    }));
  }

  const upcoming = items.filter((i) => i.daysLeft >= 0);
  const figures: { label: string; value: number; tone?: Tone }[] =
    viewer === "student"
      ? [
          { label: "To do", value: items.filter((i) => i.status === "PENDING" && i.daysLeft >= 0).length },
          { label: "Overdue", value: items.filter((i) => i.status === "PENDING" && i.daysLeft < 0).length, tone: "rose" },
          { label: "Done", value: items.filter((i) => i.status !== "PENDING").length, tone: "emerald" },
        ]
      : [
          { label: "Due today", value: upcoming.filter((i) => i.daysLeft === 0).length, tone: "primary" },
          { label: "Next 7 days", value: upcoming.filter((i) => i.daysLeft >= 1 && i.daysLeft <= 7).length },
          viewer === "staff"
            ? {
                label: "Missing work",
                value: items.filter((i) => i.daysLeft < 0 && (i.submitted ?? 0) < (i.total ?? 0)).length,
                tone: "amber",
              }
            : { label: "Assigned", value: items.length },
        ];

  const description =
    viewer === "student"
      ? "What's due, and what you've handed in."
      : viewer === "parent"
        ? "Homework set for your children's classes."
        : session.role === "TEACHER"
          ? "Homework you've set, and who has handed it in."
          : "Homework set across the school.";

  return (
    <div>
      <PageHeader
        icon={BookOpen}
        title="Homework"
        description={description}
        actions={
          canManage ? (
            <Button asChild size="sm">
              <Link href="/homework/new">
                <Plus className="h-4 w-4" /> New homework
              </Link>
            </Button>
          ) : undefined
        }
      />

      {items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No homework yet"
          description={canManage ? "Set the first piece of homework for a class." : "Homework will show up here once it's assigned."}
          action={
            canManage ? (
              <Button asChild size="sm">
                <Link href="/homework/new">
                  <Plus className="h-4 w-4" /> New homework
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <HomeworkSummary figures={figures} />
          <HomeworkList items={items} viewer={viewer} />
        </>
      )}
    </div>
  );
}
