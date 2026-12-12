import { notFound } from "next/navigation";
import type { Attachment, HomeworkSubmission } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { userDisplayName } from "@/lib/user-display";
import { daysUntil, dueLabel, shortDueDate, submissionStatus } from "@/lib/homework";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { AttachmentUploader } from "@/components/shared/attachment-uploader";
import { SubmissionWorkspace } from "@/components/homework/submission-roster";
import { HomeworkActions } from "@/components/homework/homework-actions";
import { Feedback, StudentSubmission, type SubmissionView } from "@/components/homework/student-submission";
import { cn } from "@/lib/utils";
import { BookOpen, CalendarDays, FileText, Paperclip, UserRound, Users } from "lucide-react";

type SubmissionWithFiles = HomeworkSubmission & { attachments: Attachment[] };

function submittedLabel(submittedAt: Date | null) {
  return submittedAt
    ? submittedAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : null;
}

function toView(submission: SubmissionWithFiles | undefined, dueDate: Date): SubmissionView {
  return {
    id: submission?.id ?? null,
    status: submissionStatus(submission?.submittedAt, dueDate),
    submittedLabel: submittedLabel(submission?.submittedAt ?? null),
    notes: submission?.notes ?? null,
    attachments: (submission?.attachments ?? []).map((a) => ({ id: a.id, fileName: a.fileName, fileUrl: a.fileUrl, fileSize: a.fileSize })),
    grade: submission?.grade ?? null,
    feedback: submission?.feedback ?? null,
    reviewed: !!submission?.reviewedAt,
  };
}

const STATUS_LABEL = { PENDING: "Not handed in", SUBMITTED: "On time", LATE: "Late" } as const;
const STATUS_TONE = { PENDING: "amber", SUBMITTED: "emerald", LATE: "rose" } as const;

export default async function HomeworkDetailPage({ params }: PageProps<"/homework/[id]">) {
  const session = await requirePermission("homework.view");
  if (!session.schoolId) return null;
  const { id } = await params;
  const schoolId = session.schoolId;

  const homework = await prisma.homework.findFirst({
    where: { id, schoolId },
    include: {
      section: { include: { class: true, students: { where: { status: "ACTIVE" }, orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }] } } },
      subject: true,
      attachments: true,
      submissions: { include: { attachments: true } },
    },
  });
  if (!homework) notFound();

  const submissionByStudent = new Map(homework.submissions.map((s) => [s.studentId, s]));

  let own: SubmissionView | null = null;
  let children: { id: string; name: string; view: SubmissionView }[] = [];
  if (session.role === "STUDENT") {
    const student = await prisma.student.findFirst({ where: { userId: session.userId, schoolId } });
    if (!student || student.sectionId !== homework.sectionId) notFound();
    own = toView(submissionByStudent.get(student.id), homework.dueDate);
  } else if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId },
      include: { students: { include: { student: true } } },
    });
    children = (guardian?.students ?? [])
      .map((sg) => sg.student)
      .filter((s) => s.sectionId === homework.sectionId)
      .map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, view: toView(submissionByStudent.get(s.id), homework.dueDate) }));
    if (children.length === 0) notFound();
  }

  const canManage = roleCan(session, "homework.manage") && (session.role !== "TEACHER" || homework.createdById === session.userId);
  const assignedBy = await userDisplayName(homework.createdById);
  const daysLeft = daysUntil(homework.dueDate);
  const sectionLabel = `${homework.section.class.name}-${homework.section.name}`;
  const ownDone = !!own && own.status !== "PENDING";
  const dueTone = ownDone ? "text-muted-foreground" : daysLeft < 0 ? "text-rose" : daysLeft === 0 ? "text-primary" : "text-muted-foreground";
  const submittedCount = homework.submissions.filter((s) => s.submittedAt).length;

  const fileCount = homework.attachments.length;
  const brief = (
    <Panel icon={FileText} title="Instructions" description={`From ${assignedBy}`}>
      {homework.instructions ? (
        <p className="max-w-[72ch] text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-pretty md:text-sm">{homework.instructions}</p>
      ) : (
        <p className="text-sm text-muted-foreground">No written instructions — check the files or ask in class.</p>
      )}
      {fileCount > 0 || canManage ? (
        <div className="-mx-4 mt-4 border-t px-4 pt-4 sm:-mx-5 sm:px-5">
          <p className="text-label mb-2.5 flex items-center gap-1.5">
            <Paperclip aria-hidden className="size-3" />
            Files{fileCount > 0 ? <span className="text-subtle-foreground"> · {fileCount}</span> : null}
          </p>
          <AttachmentUploader
            ownerType="homework"
            ownerId={homework.id}
            canManage={canManage}
            attachments={homework.attachments.map((a) => ({ id: a.id, fileName: a.fileName, fileUrl: a.fileUrl, fileSize: a.fileSize }))}
          />
        </div>
      ) : null}
    </Panel>
  );

  return (
    <div>
      <ProfileBackLink href="/homework" label="All homework" />
      <PageHeader
        icon={BookOpen}
        eyebrow={homework.subject.name}
        title={homework.title}
        actions={canManage ? <HomeworkActions homeworkId={homework.id} title={homework.title} submittedCount={submittedCount} /> : undefined}
      >
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <li className="flex items-center gap-1.5">
            <CalendarDays aria-hidden className="size-3.5 text-subtle-foreground" />
            <span className="text-foreground">{shortDueDate(homework.dueDate)}</span>
            <span className={cn("text-xs", dueTone)}>· {dueLabel(daysLeft)}</span>
          </li>
          <li className="flex items-center gap-1.5 text-muted-foreground">
            <Users aria-hidden className="size-3.5 text-subtle-foreground" />
            {sectionLabel}
          </li>
          <li className="flex items-center gap-1.5 text-muted-foreground">
            <UserRound aria-hidden className="size-3.5 text-subtle-foreground" />
            {assignedBy}
          </li>
        </ul>
      </PageHeader>

      {roleCan(session, "homework.manage") ? (
        <SubmissionWorkspace
          homeworkId={homework.id}
          sectionLabel={sectionLabel}
          canMark={canManage}
          intro={brief}
          rows={homework.section.students.map((s) => ({
            studentId: s.id,
            name: `${s.firstName} ${s.lastName}`,
            rollNumber: s.rollNumber,
            ...toView(submissionByStudent.get(s.id), homework.dueDate),
          }))}
        />
      ) : (
        // Phones: the student's / parent's own card comes first; lg: it's the sticky side column.
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
          {own ? (
            <Panel title="Your submission" className="lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
              <StudentSubmission homeworkId={homework.id} submission={own} />
            </Panel>
          ) : null}

          {children.length > 0 ? (
            <Panel
              icon={UserRound}
              title={children.length === 1 ? children[0].name : "Your children"}
              flush
              className="lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1"
            >
              <ul className="divide-y">
                {children.map((c) => (
                  <li key={c.id} className="space-y-3 px-4 py-3.5 sm:px-5">
                    <div className="flex items-center gap-3">
                      <PersonAvatar name={c.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{c.name}</p>
                        <p className="truncate text-xs text-subtle-foreground">
                          {c.view.submittedLabel ? `Handed in ${c.view.submittedLabel}` : dueLabel(daysLeft)}
                          {c.view.attachments.length > 0 ? ` · ${c.view.attachments.length} file${c.view.attachments.length === 1 ? "" : "s"}` : ""}
                        </p>
                      </div>
                      <StatusBadge status={c.view.status} label={STATUS_LABEL[c.view.status]} tone={STATUS_TONE[c.view.status]} className="shrink-0" />
                    </div>
                    {c.view.reviewed ? <Feedback grade={c.view.grade} feedback={c.view.feedback} /> : null}
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <div className="min-w-0 lg:col-start-1 lg:row-start-1">{brief}</div>
        </div>
      )}
    </div>
  );
}
