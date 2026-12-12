import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { canMarkPaper, gradingPolicy, markingScope } from "@/lib/exam-access";
import { studentTrend } from "@/lib/exam-trend";
import { ExamTrend } from "@/components/exams/exam-trend";
import { summariseReportCard } from "@/lib/grading";
import { daysUntil } from "@/lib/homework";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { ExamBoard, type BoardExam } from "@/components/exams/exam-board";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Award, CalendarDays, ClipboardList, FileText, GraduationCap, Plus, TrendingUp } from "lucide-react";

function fmt(d: Date, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return d.toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
}

function rangeLabel(start: Date, end: Date) {
  return start.getTime() === end.getTime() ? fmt(start, { day: "numeric", month: "short", year: "numeric" }) : `${fmt(start)} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

export default async function ExamsPage() {
  const session = await requirePermission("exams.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const canManage = roleCan(session, "exams.manage");

  if (session.role === "PARENT" || session.role === "STUDENT") return <FamilyExams session={session} schoolId={schoolId} />;

  const scope = await markingScope(session, schoolId);
  const teacher = !canManage;

  if (teacher && !scope) {
    return (
      <div>
        <PageHeader icon={FileText} title="Examinations" />
        <EmptyState icon={ClipboardList} title="No staff profile linked" description="No staff profile is linked to your account yet." />
      </div>
    );
  }

  const [exams, studentCounts, activeYear] = await Promise.all([
    prisma.exam.findMany({
      where: { schoolId },
      include: { academicYear: true, subjects: { include: { class: true, subject: true } } },
      orderBy: { startDate: "desc" },
    }),
    prisma.student.groupBy({ by: ["classId"], where: { schoolId, status: "ACTIVE" }, _count: { _all: true } }),
    prisma.academicYear.findFirst({ where: { schoolId, isActive: true } }),
  ]);
  const markCounts = await prisma.examMark.groupBy({
    by: ["examSubjectId"],
    where: { examSubject: { examId: { in: exams.map((e) => e.id) } } },
    _count: { _all: true },
  });
  const studentsIn = new Map(studentCounts.map((c) => [c.classId, c._count._all]));
  const marksFor = new Map(markCounts.map((m) => [m.examSubjectId, m._count._all]));

  const board: BoardExam[] = exams
    .map((e) => ({
      id: e.id,
      name: e.name,
      examType: e.examType,
      status: e.status,
      yearId: e.academicYearId,
      yearName: e.academicYear.name,
      rangeLabel: rangeLabel(e.startDate, e.endDate),
      daysToStart: daysUntil(e.startDate),
      daysToEnd: daysUntil(e.endDate),
      papers: e.subjects
        .filter((s) => !teacher || canMarkPaper(scope, s.classId, s.subjectId))
        .sort((a, b) => a.class.order - b.class.order || (a.examDate?.getTime() ?? Infinity) - (b.examDate?.getTime() ?? Infinity))
        .map((s) => ({
          id: s.id,
          classId: s.classId,
          className: s.class.name,
          classOrder: s.class.order,
          subjectName: s.subject.name,
          dateLabel: s.examDate ? fmt(s.examDate, { weekday: "short", day: "numeric", month: "short" }) : null,
          entered: marksFor.get(s.id) ?? 0,
          total: studentsIn.get(s.classId) ?? 0,
          marksHref: teacher && e.status === "COMPLETED" ? undefined : `/exams/${e.id}/marks/${s.id}`,
        })),
    }))
    // Teachers only see exams with a paper they mark; drafts stay with the exam admins.
    .filter((e) => !teacher || (e.papers.length > 0 && e.status !== "DRAFT"));

  const live = board.filter((e) => e.status === "ONGOING" || e.status === "COMPLETED");
  const pendingMarks = board
    .filter((e) => e.status === "ONGOING")
    .reduce((sum, e) => sum + e.papers.reduce((a, p) => a + Math.max(0, p.total - p.entered), 0), 0);
  const figures = [
    { label: "In progress", value: board.filter((e) => e.status === "ONGOING").length, tone: "text-primary" },
    { label: "Coming up", value: board.filter((e) => (e.status === "DRAFT" || e.status === "SCHEDULED") && e.daysToStart >= 0 && e.daysToStart <= 30).length, hint: "next 30 days" },
    { label: teacher ? "Your marks pending" : "Marks pending", value: pendingMarks, tone: pendingMarks > 0 ? "text-amber" : undefined, hint: "in ongoing exams" },
    { label: "Results out", value: live.filter((e) => e.status === "COMPLETED" && (!activeYear || e.yearId === activeYear.id)).length, hint: activeYear?.name ?? "" },
  ];

  const newButton = canManage ? (
    <Button asChild size="sm">
      <Link href="/exams/new">
        <Plus /> New exam
      </Link>
    </Button>
  ) : undefined;
  const leadsAClass = !!scope && !scope.all && scope.classTeacherOf.size > 0;
  const headerActions = (
    <div className="flex flex-wrap gap-2">
      {canManage || leadsAClass ? (
        <Button asChild size="sm" variant="outline">
          <Link href="/exams/final">
            <GraduationCap /> Final results
          </Link>
        </Button>
      ) : null}
      {canManage ? (
        <Button asChild size="sm" variant="ghost">
          <Link href="/exams/settings">
            <Award /> Grading
          </Link>
        </Button>
      ) : null}
      {newButton}
    </div>
  );

  return (
    <div>
      <PageHeader
        icon={FileText}
        title="Examinations"
        description={teacher ? "Papers you mark, class by class." : "Date sheets, marks and results across every class."}
        actions={headerActions}
      />

      {board.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={teacher ? "No papers to mark yet" : "No exams yet"}
          description={teacher ? "Papers for the classes and subjects you teach show up here once an exam is scheduled." : "Create an exam, then build its class-wise date sheet."}
          action={newButton}
        />
      ) : (
        <>
          <dl className="mb-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {figures.map((f) => (
              <div key={f.label} className="surface px-4 py-3">
                <dt className="truncate text-xs text-muted-foreground">{f.label}</dt>
                <dd className={cn("text-metric mt-1.5 text-2xl", f.value > 0 && f.tone)}>{f.value}</dd>
                {f.hint ? <dd className="truncate text-xs text-subtle-foreground">{f.hint}</dd> : null}
              </div>
            ))}
          </dl>
          <ExamBoard exams={board} teacher={teacher} defaultYearId={activeYear?.id} />
        </>
      )}
    </div>
  );
}

/** Students and parents: each child's date sheets for upcoming exams, then their results. */
async function FamilyExams({ session, schoolId }: { session: { role: string; userId: string }; schoolId: string }) {
  const isParent = session.role === "PARENT";
  const children = isParent
    ? ((
        await prisma.guardian.findFirst({
          where: { userId: session.userId, schoolId },
          include: { students: { include: { student: { include: { class: true, section: true } } } } },
        })
      )?.students.map((sg) => sg.student) ?? [])
    : await prisma.student.findMany({ where: { userId: session.userId, schoolId }, include: { class: true, section: true } });

  if (children.length === 0) {
    return (
      <div>
        <PageHeader icon={FileText} title="Examinations" />
        <EmptyState
          icon={ClipboardList}
          title={isParent ? "No children linked" : "No student profile found"}
          description={isParent ? "No student records are linked to your account yet." : "No student profile is linked to your account yet."}
        />
      </div>
    );
  }

  const classIds = [...new Set(children.map((c) => c.classId))];
  const policy = await gradingPolicy(schoolId);
  const exams = await prisma.exam.findMany({
    where: { schoolId, status: { in: ["SCHEDULED", "ONGOING", "COMPLETED"] }, subjects: { some: { classId: { in: classIds } } } },
    include: {
      subjects: {
        where: { classId: { in: classIds } },
        include: { subject: true, marks: { where: { studentId: { in: children.map((c) => c.id) } } } },
        orderBy: [{ examDate: { sort: "asc", nulls: "last" } }, { subject: { name: "asc" } }],
      },
    },
    orderBy: { startDate: "desc" },
  });

  return (
    <div>
      <PageHeader icon={FileText} title="Examinations" description={isParent ? "Date sheets and results for your children." : "Your date sheets and results."} />
      <div className="space-y-6">
        {children.map((child) => {
          const mine = exams.map((e) => ({ ...e, subjects: e.subjects.filter((s) => s.classId === child.classId) })).filter((e) => e.subjects.length > 0);
          const upcoming = mine.filter((e) => e.status !== "COMPLETED").sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
          const results = mine.filter((e) => e.status === "COMPLETED");
          const trend = studentTrend(
            results.map((e) => ({ ...e, subjects: e.subjects.map((s) => ({ ...s, marks: s.marks.filter((m) => m.studentId === child.id) })) })),
            policy
          );
          return (
            <section key={child.id} className="space-y-3">
              {isParent || children.length > 1 ? (
                <h2 className="text-heading">
                  {child.firstName} {child.lastName}
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {child.class.name}-{child.section.name}
                  </span>
                </h2>
              ) : null}

              {upcoming.length === 0 && results.length === 0 ? (
                <EmptyState icon={ClipboardList} title="No exams yet" description="Date sheets appear here as soon as the school publishes them." />
              ) : null}

              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                {upcoming.map((e) => (
                  <Panel
                    key={e.id}
                    icon={CalendarDays}
                    title={e.name}
                    description={`${rangeLabel(e.startDate, e.endDate)}${e.examType ? ` · ${e.examType}` : ""}`}
                    action={<StatusBadge status={e.status} />}
                    flush
                  >
                    <ul className="divide-y">
                      {e.subjects.map((s) => {
                        const days = s.examDate ? daysUntil(s.examDate) : null;
                        return (
                          <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                            <div className="w-24 shrink-0 text-xs">
                              {s.examDate ? (
                                <>
                                  <p className={cn("font-medium", days === 0 ? "text-primary" : "text-foreground")}>{fmt(s.examDate, { weekday: "short", day: "numeric", month: "short" })}</p>
                                  <p className="text-subtle-foreground">{s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : "Time TBA"}</p>
                                </>
                              ) : (
                                <p className="text-subtle-foreground">Date TBA</p>
                              )}
                            </div>
                            <p className={cn("min-w-0 flex-1 truncate text-sm", days !== null && days < 0 && "text-muted-foreground line-through decoration-border-strong")}>{s.subject.name}</p>
                            <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">/{Number(s.maxMarks)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                ))}

                {trend.points.length > 1 ? (
                  <Panel icon={TrendingUp} title="Progress" description="Overall % across published results" flush className="lg:col-span-2">
                    <ExamTrend points={trend.points} subjects={trend.subjects} passPercent={policy.passPercent} />
                  </Panel>
                ) : null}

                {results.length > 0 ? (
                  <Panel icon={GraduationCap} title="Results" description={`${results.length} exam${results.length === 1 ? "" : "s"}`} flush>
                    <ul className="divide-y">
                      {results.map((e) => {
                        const r = summariseReportCard(
                          e.subjects.map((s) => {
                            const m = s.marks.find((mk) => mk.studentId === child.id);
                            return {
                              subjectName: s.subject.name,
                              maxMarks: Number(s.maxMarks),
                              passingMarks: Number(s.passingMarks),
                              mark: m ? { isAbsent: m.isAbsent, isExempt: m.isExempt, marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null } : null,
                            };
                          }),
                          policy
                        );
                        return (
                          <li key={e.id}>
                            <Link href={`/exams/${e.id}/report-card/${child.id}`} className="row-fx flex items-center gap-3 px-4 py-3 hover:bg-accent/35 sm:px-5">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">{e.name}</p>
                                <p className="text-xs text-subtle-foreground">{rangeLabel(e.startDate, e.endDate)}</p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-metric text-base">{r.overallPercentage.toFixed(1)}%</p>
                                <p className={cn("text-xs font-medium", r.overallPassed ? "text-emerald" : "text-rose")}>
                                  {r.overallGrade} · {r.overallPassed ? "Pass" : "Fail"}
                                </p>
                              </div>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
