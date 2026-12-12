import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { canMarkPaper, gradingPolicy, markingScope, pendingMarkers } from "@/lib/exam-access";
import { buildClassResults } from "@/lib/exam-results";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink, Meter } from "@/components/shared/profile";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ExamHeaderActions, ExamStatusControl } from "@/components/exams/exam-status-control";
import { ExamPlanner } from "@/components/exams/exam-planner";
import { DuplicateExamButton, MarkersPanel, RemarksEditor, type RemarkRow } from "@/components/exams/exam-tools";
import { CoScholasticEditor, type CoScholasticRow } from "@/components/exams/co-scholastic-editor";
import { classRosterWhere } from "@/lib/promotions";
import { Button } from "@/components/ui/button";
import { BulkAddPapersButton, ExamSubjectManager, type ExamSubjectRow } from "@/components/exams/exam-subject-manager";
import { ClassResults } from "@/components/exams/class-results";
import { cn } from "@/lib/utils";
import { BellRing, CalendarDays, CalendarRange, ClipboardList, FileText, IdCard, LayoutGrid, Layers, Printer, Armchair } from "lucide-react";

function shortDate(d: Date) {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export default async function ExamDetailPage({ params, searchParams }: PageProps<"/exams/[id]">) {
  const session = await requirePermission("exams.view");
  if (!session.schoolId) return null;
  const { id } = await params;
  const sp = await searchParams;
  const schoolId = session.schoolId;

  const exam = await prisma.exam.findFirst({
    where: { id, schoolId },
    include: {
      academicYear: true,
      subjects: {
        include: { class: true, subject: true, room: true, invigilator: true },
        orderBy: [{ class: { order: "asc" } }, { examDate: { sort: "asc", nulls: "last" } }, { subject: { name: "asc" } }],
      },
    },
  });
  if (!exam) notFound();

  const canManage = roleCan(session, "exams.manage");
  const isFamily = session.role === "PARENT" || session.role === "STUDENT";
  const scope = isFamily ? null : await markingScope(session, schoolId);

  // Every class on the date sheet, in School setup order.
  const allClasses = [...new Map(exam.subjects.map((s) => [s.classId, s.class])).values()];

  // Which classes this viewer sees: managers all; teachers the classes they mark (or all, read-only, if none);
  // families only their own children's classes, and nothing while the exam is a draft.
  let visibleClassIds: string[];
  if (isFamily) {
    if (exam.status === "DRAFT") notFound();
    const own =
      session.role === "STUDENT"
        ? await prisma.student.findMany({ where: { userId: session.userId, schoolId }, select: { classId: true } })
        : (await prisma.guardian.findFirst({ where: { userId: session.userId, schoolId }, include: { students: { include: { student: { select: { classId: true } } } } } }))?.students.map(
            (sg) => sg.student
          ) ?? [];
    const mine = new Set(own.map((s) => s.classId));
    visibleClassIds = allClasses.filter((c) => mine.has(c.id)).map((c) => c.id);
    if (visibleClassIds.length === 0) notFound();
  } else if (canManage) {
    visibleClassIds = allClasses.map((c) => c.id);
  } else {
    const marked = allClasses.filter((c) => exam.subjects.some((s) => s.classId === c.id && canMarkPaper(scope, s.classId, s.subjectId)));
    visibleClassIds = (marked.length ? marked : allClasses).map((c) => c.id);
  }
  const visibleClasses = allClasses.filter((c) => visibleClassIds.includes(c.id));
  const selectedClassId = typeof sp.class === "string" && visibleClassIds.includes(sp.class) ? sp.class : visibleClassIds[0];
  const selectedClass = visibleClasses.find((c) => c.id === selectedClassId);
  const requested = typeof sp.view === "string" ? sp.view : "schedule";

  const visibleSubjects = exam.subjects.filter((s) => visibleClassIds.includes(s.classId));
  const [studentCounts, markCounts, classes, subjects, rooms, staffList] = await Promise.all([
    isFamily
      ? Promise.resolve([])
      : prisma.student.groupBy({ by: ["classId"], where: { schoolId, status: "ACTIVE", classId: { in: visibleClassIds } }, _count: { _all: true } }),
    isFamily
      ? Promise.resolve([])
      : prisma.examMark.groupBy({ by: ["examSubjectId"], where: { examSubjectId: { in: visibleSubjects.map((s) => s.id) } }, _count: { _all: true } }),
    canManage ? prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" } }) : Promise.resolve([]),
    canManage ? prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    canManage ? prisma.room.findMany({ where: { schoolId }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    canManage
      ? prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE" }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } })
      : Promise.resolve([]),
  ]);
  const studentsInClass = new Map(studentCounts.map((c) => [c.classId, c._count._all]));
  const marksFor = new Map(markCounts.map((m) => [m.examSubjectId, m._count._all]));

  const classProgress = new Map(
    visibleClasses.map((c) => {
      const papers = visibleSubjects.filter((s) => s.classId === c.id);
      const total = papers.length * (studentsInClass.get(c.id) ?? 0);
      const entered = papers.reduce((sum, p) => sum + Math.min(marksFor.get(p.id) ?? 0, studentsInClass.get(c.id) ?? 0), 0);
      return [c.id, { papers: papers.length, entered, total }];
    })
  );
  const missingMarks = [...classProgress.values()].reduce((sum, p) => sum + (p.total - p.entered), 0);
  const marksEntered = [...marksFor.values()].reduce((a, b) => a + b, 0);
  const editable = canManage && exam.status !== "COMPLETED";

  const subjectRows: ExamSubjectRow[] = visibleSubjects
    .filter((s) => s.classId === selectedClassId)
    .map((s) => {
      const markable = !isFamily && canMarkPaper(scope, s.classId, s.subjectId);
      const locked = markable && !canManage && exam.status === "COMPLETED";
      return {
        id: s.id,
        classId: s.classId,
        className: s.class.name,
        subjectId: s.subjectId,
        subjectName: s.subject.name,
        maxMarks: Number(s.maxMarks),
        passingMarks: Number(s.passingMarks),
        examDate: s.examDate ? s.examDate.toISOString().slice(0, 10) : null,
        startTime: s.startTime,
        endTime: s.endTime,
        practicalMaxMarks: s.practicalMaxMarks !== null ? Number(s.practicalMaxMarks) : null,
        roomId: s.roomId,
        roomName: s.room?.name ?? null,
        invigilatorId: s.invigilatorId,
        invigilatorName: s.invigilator ? `${s.invigilator.firstName} ${s.invigilator.lastName}` : null,
        progress: isFamily ? undefined : { entered: marksFor.get(s.id) ?? 0, total: studentsInClass.get(s.classId) ?? 0 },
        marksHref: markable && !locked ? `/exams/${exam.id}/marks/${s.id}` : undefined,
        marksLocked: locked,
      };
    });

  // Results: staff who manage the exam or mark something in this class.
  const canSeeResults = !isFamily && (canManage || subjectRows.some((r) => r.marksHref || r.marksLocked));
  // Remarks: exam managers, or the class teacher of a section in this class.
  const leadsClass = !!selectedClassId && !!scope && !scope.all && scope.classTeacherOf.has(selectedClassId);
  const canRemark = !isFamily && !!selectedClassId && (canManage || leadsClass);
  const tabs = [
    { v: "schedule", label: "Date sheet", show: true },
    { v: "planner", label: "Planner", show: editable && visibleClasses.length > 0 },
    { v: "results", label: "Results", show: canSeeResults },
    { v: "remarks", label: "Remarks", show: canRemark },
    { v: "co-scholastic", label: "Co-scholastic", show: canRemark },
  ].filter((t) => t.show);
  const view = tabs.some((t) => t.v === requested) && !isFamily ? requested : "schedule";

  let results: ReturnType<typeof buildClassResults> | null = null;
  let remarkRows: RemarkRow[] = [];
  if ((view === "results" || view === "remarks") && selectedClassId) {
    const [students, marks, policy, remarks] = await Promise.all([
      prisma.student.findMany({
        where: await classRosterWhere(schoolId, selectedClassId, exam.academicYearId),
        include: { section: true },
        orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }],
      }),
      prisma.examMark.findMany({ where: { examSubjectId: { in: subjectRows.map((r) => r.id) } } }),
      gradingPolicy(schoolId),
      view === "remarks" ? prisma.examStudentRemark.findMany({ where: { examId: exam.id } }) : Promise.resolve([]),
    ]);
    results = buildClassResults(
      subjectRows.map((r) => ({ id: r.id, subjectName: r.subjectName, maxMarks: r.maxMarks, passingMarks: r.passingMarks })),
      students.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, rollNumber: s.rollNumber, sectionName: s.section.name })),
      marks.map((m) => ({
        examSubjectId: m.examSubjectId,
        studentId: m.studentId,
        isAbsent: m.isAbsent,
        isExempt: m.isExempt,
        marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null,
        practicalMarks: m.practicalMarks !== null ? Number(m.practicalMarks) : null,
      })),
      policy
    );
    if (view === "remarks") {
      const remarkOf = new Map(remarks.map((r) => [r.studentId, r.remark]));
      const resultOf = new Map(results.results.map((r) => [r.id, r]));
      remarkRows = students
        .filter((st) => canManage || st.section.classTeacherId === session.staffId)
        .map((st) => {
          const r = resultOf.get(st.id);
          return {
            studentId: st.id,
            name: `${st.firstName} ${st.lastName}`,
            rollNumber: st.rollNumber,
            sectionName: st.section.name,
            remark: remarkOf.get(st.id) ?? "",
            summary: r?.complete ? `${r.percentage.toFixed(1)}% · ${r.grade}${r.rank ? ` · rank ${r.rank}` : ""}` : "marks incomplete",
          };
        });
    }
  }

  // Co-scholastic grades: same people as remarks (class teacher of the section, or an exam admin).
  let coAreas: { id: string; name: string }[] = [];
  let coRows: CoScholasticRow[] = [];
  if (view === "co-scholastic" && selectedClassId) {
    const [areas, students, grades] = await Promise.all([
      prisma.coScholasticArea.findMany({ where: { schoolId, isActive: true }, orderBy: [{ order: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
      prisma.student.findMany({ where: await classRosterWhere(schoolId, selectedClassId, exam.academicYearId), include: { section: true }, orderBy: [{ section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }] }),
      prisma.coScholasticGrade.findMany({ where: { examId: exam.id } }),
    ]);
    coAreas = areas;
    coRows = students
      .filter((st) => canManage || st.section.classTeacherId === session.staffId)
      .map((st) => ({
        studentId: st.id,
        name: `${st.firstName} ${st.lastName}`,
        rollNumber: st.rollNumber,
        sectionName: st.section.name,
        grades: Object.fromEntries(grades.filter((g) => g.studentId === st.id).map((g) => [g.areaId, g.grade])),
      }));
  }

  const [plannerData, markers, academicYears] = await Promise.all([
    view === "planner"
      ? Promise.all([
          prisma.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } }),
          prisma.holiday.findMany({ where: { schoolId, date: { gte: exam.startDate, lte: exam.endDate } } }),
        ])
      : Promise.resolve(null),
    canManage && exam.status !== "DRAFT" ? pendingMarkers(schoolId, exam.id) : Promise.resolve([]),
    canManage ? prisma.academicYear.findMany({ where: { schoolId }, orderBy: [{ isActive: "desc" }, { startDate: "desc" }] }) : Promise.resolve([]),
  ]);

  const href = (classId: string, v: string = view) => `/exams/${exam.id}?class=${classId}${v === "results" ? "&view=results" : ""}`;
  const progress = selectedClassId ? classProgress.get(selectedClassId) : undefined;

  return (
    <div>
      <ProfileBackLink href="/exams" label="All exams" />
      <PageHeader
        icon={FileText}
        eyebrow={exam.examType ?? "Exam"}
        title={exam.name}
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <DuplicateExamButton
                examId={exam.id}
                examName={exam.name}
                examType={exam.examType ?? ""}
                startDate={exam.startDate.toISOString().slice(0, 10)}
                endDate={exam.endDate.toISOString().slice(0, 10)}
                academicYears={academicYears.map((y) => ({ id: y.id, name: y.name }))}
                defaultYearId={exam.academicYearId}
              />
              <ExamHeaderActions examId={exam.id} examName={exam.name} canDelete={marksEntered === 0} />
            </div>
          ) : (
            <StatusBadge status={exam.status} />
          )
        }
      >
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <CalendarRange aria-hidden className="size-3.5 text-subtle-foreground" />
            <span className="text-foreground">
              {shortDate(exam.startDate)} – {shortDate(exam.endDate)}
            </span>
          </li>
          <li className="flex items-center gap-1.5">
            <CalendarDays aria-hidden className="size-3.5 text-subtle-foreground" />
            {exam.academicYear.name}
          </li>
          {!isFamily ? (
            <li className="flex items-center gap-1.5">
              <Layers aria-hidden className="size-3.5 text-subtle-foreground" />
              {allClasses.length} class{allClasses.length === 1 ? "" : "es"} · {exam.subjects.length} paper{exam.subjects.length === 1 ? "" : "s"}
            </li>
          ) : null}
        </ul>
      </PageHeader>

      {!isFamily ? (
        <div className="mb-4">
          <ExamStatusControl examId={exam.id} currentStatus={exam.status} canManage={canManage} missingMarks={missingMarks} />
        </div>
      ) : null}

      {markers.length > 0 ? (
        <details className="surface group/owed mb-4" open={exam.status === "ONGOING"}>
          <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
            <BellRing aria-hidden className="size-4 text-amber" />
            <span className="text-sm font-medium">
              {markers.length} teacher{markers.length === 1 ? "" : "s"} still owe marks
            </span>
            <span className="text-xs text-subtle-foreground">{missingMarks} in all</span>
            <span className="ml-auto text-xs text-primary group-open/owed:hidden">Show</span>
          </summary>
          <div className="border-t">
            <MarkersPanel
              examId={exam.id}
              markers={markers.map((m) => ({ staffId: m.staffId, name: m.name, papers: m.papers }))}
            />
          </div>
        </details>
      ) : null}

      {visibleClasses.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No papers on the date sheet yet"
          description={canManage ? "Pick the classes sitting this exam and the subjects they write." : "The date sheet will show up once it's built."}
          action={
            editable ? (
              <BulkAddPapersButton
                examId={exam.id}
                classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                defaultClassIds={[]}
                label="Build date sheet"
              />
            ) : undefined
          }
        />
      ) : (
        <div className={cn("grid grid-cols-1 items-start gap-4", visibleClasses.length > 1 && "lg:grid-cols-[15rem_minmax(0,1fr)]")}>
          {visibleClasses.length > 1 ? (
            <nav aria-label="Classes" className="surface lg:sticky lg:top-20">
              <p className="text-label hidden px-4 pt-4 pb-2 lg:block">Classes</p>
              <ul className="grid grid-cols-2 gap-1 p-1.5 sm:grid-cols-3 lg:flex lg:flex-col lg:pt-0">
                {visibleClasses.map((c) => {
                  const p = classProgress.get(c.id)!;
                  const pct = p.total ? (p.entered / p.total) * 100 : 0;
                  const active = c.id === selectedClassId;
                  return (
                    <li key={c.id} className="min-w-0">
                      <Link
                        href={href(c.id)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "block rounded-lg px-3 py-2 transition-colors lg:px-2.5",
                          active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                        )}
                      >
                        <span className="flex items-baseline justify-between gap-3">
                          <span className={cn("min-w-0 text-sm", active && "font-medium")}>{c.name}</span>
                          <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
                            {p.papers} paper{p.papers === 1 ? "" : "s"}
                          </span>
                        </span>
                        {!isFamily ? (
                          <span className="mt-1.5 flex items-center gap-2">
                            <Meter label={`${c.name} marks entered`} value={pct} tone={pct >= 100 ? "emerald" : "primary"} />
                            <span className="w-8 shrink-0 text-right text-[0.6875rem] text-subtle-foreground tabular-nums">{Math.round(pct)}%</span>
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {editable ? (
                <div className="hidden border-t p-3 lg:block">
                  <BulkAddPapersButton
                    examId={exam.id}
                    classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                    subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                    defaultClassIds={[]}
                    label="Add classes"
                    variant="outline"
                  />
                </div>
              ) : null}
            </nav>
          ) : null}

          <Panel
            icon={view === "results" ? ClipboardList : CalendarDays}
            title={selectedClass?.name ?? "Date sheet"}
            description={
              isFamily
                ? "Date sheet"
                : progress
                  ? `${progress.papers} paper${progress.papers === 1 ? "" : "s"} · ${progress.entered}/${progress.total} marks entered`
                  : undefined
            }
            action={
              editable && view === "schedule" && selectedClassId ? (
                <BulkAddPapersButton
                  examId={exam.id}
                  classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                  subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                  defaultClassIds={[selectedClassId]}
                  variant="outline"
                />
              ) : undefined
            }
            flush
          >
            {tabs.length > 1 && selectedClassId ? (
              <div className="grid grid-flow-col auto-cols-[minmax(0,1fr)] border-b px-2 sm:flex sm:gap-1 sm:px-5" role="tablist">
                {tabs.map((t) => (
                  <Link
                    key={t.v}
                    href={href(selectedClassId, t.v)}
                    role="tab"
                    aria-selected={view === t.v}
                    className={cn(
                      "-mb-px min-w-0 border-b-2 px-1 py-2.5 text-center text-[0.8125rem] transition-colors sm:shrink-0 sm:px-2.5 sm:text-sm",
                      view === t.v ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {t.label}
                  </Link>
                ))}
              </div>
            ) : null}

            {view === "planner" && plannerData ? (
              <ExamPlanner
                examId={exam.id}
                startDate={exam.startDate.toISOString().slice(0, 10)}
                endDate={exam.endDate.toISOString().slice(0, 10)}
                workingDays={plannerData[0]?.workingDays ?? [1, 2, 3, 4, 5, 6]}
                holidays={plannerData[1].map((h) => ({ date: h.date.toISOString().slice(0, 10), name: h.name }))}
                classes={visibleClasses.map((c) => ({ id: c.id, name: c.name }))}
                papers={visibleSubjects.map((s) => ({
                  id: s.id,
                  classId: s.classId,
                  subjectName: s.subject.name,
                  examDate: s.examDate ? s.examDate.toISOString().slice(0, 10) : null,
                  startTime: s.startTime,
                  endTime: s.endTime,
                }))}
              />
            ) : view === "remarks" ? (
              <RemarksEditor key={selectedClassId} examId={exam.id} rows={remarkRows} />
            ) : view === "co-scholastic" ? (
              <CoScholasticEditor key={selectedClassId} examId={exam.id} areas={coAreas} rows={coRows} />
            ) : view === "results" && results ? (
              <>
                <ResultSummary summary={results.summary} />
                <div className="flex flex-wrap justify-end gap-2 border-b px-4 py-2 sm:px-5">
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/exams/${exam.id}/report-cards?class=${selectedClassId}`} target="_blank">
                      <Printer /> All report cards
                    </Link>
                  </Button>
                </div>
                <ClassResults
                  title={`${exam.name} — ${selectedClass?.name ?? ""}`}
                  subjects={subjectRows.map((r) => ({ id: r.id, subjectName: r.subjectName, maxMarks: r.maxMarks, passingMarks: r.passingMarks }))}
                  results={results.results}
                  subjectStats={results.subjectStats}
                  reportCardHref={`/exams/${exam.id}/report-card`}
                />
              </>
            ) : (
              <>
                <ExamSubjectManager
                  examId={exam.id}
                  editable={editable}
                  subjectRows={subjectRows}
                  classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                  subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                  rooms={rooms.map((r) => ({ id: r.id, name: r.capacity ? `${r.name} (${r.capacity} seats)` : r.name }))}
                  staff={staffList.map((st) => ({ id: st.id, name: `${st.firstName} ${st.lastName}` }))}
                  currentClassId={selectedClassId}
                />
                {!isFamily && subjectRows.length > 0 ? (
                  <div className="flex flex-wrap gap-1 border-t px-4 py-2 sm:px-5">
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/exams/${exam.id}/print?class=${selectedClassId}&kind=admit`} target="_blank">
                        <IdCard /> Admit cards
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/exams/${exam.id}/print?class=${selectedClassId}&kind=seating`} target="_blank">
                        <Armchair /> Seating plans
                      </Link>
                    </Button>
                    {editable ? (
                      <Button asChild size="sm" variant="ghost">
                        <Link href={href(selectedClassId!, "planner")}>
                          <LayoutGrid /> Plan all dates
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

function ResultSummary({ summary }: { summary: ReturnType<typeof buildClassResults>["summary"] }) {
  const passRate = summary.complete ? Math.round((summary.passed / summary.complete) * 100) : null;
  const tiles = [
    { label: "Results ready", value: `${summary.complete}/${summary.students}`, hint: summary.complete < summary.students ? "students with every mark in" : "every student" },
    { label: "Pass rate", value: passRate === null ? "—" : `${passRate}%`, hint: `${summary.passed} passed`, tone: passRate !== null && passRate < 75 ? "text-amber" : undefined },
    { label: "Class average", value: summary.averagePercentage === null ? "—" : `${summary.averagePercentage.toFixed(1)}%`, hint: "of complete results" },
    { label: "Top of class", value: summary.topper ? summary.topper.name : "—", hint: summary.topper ? `${summary.topper.percentage.toFixed(1)}%` : "once marks are in" },
  ];
  return (
    <dl className="grid grid-cols-2 border-b lg:grid-cols-4">
      {tiles.map((t, i) => (
        <div key={t.label} className={cn("min-w-0 px-4 py-3 sm:px-5", i % 2 === 1 && "border-l", i >= 2 && "border-t lg:border-t-0", i === 2 && "lg:border-l")}>
          <dt className="text-xs text-muted-foreground">{t.label}</dt>
          <dd className={cn("text-metric mt-1 truncate text-lg", t.tone)}>{t.value}</dd>
          <dd className="truncate text-xs text-subtle-foreground">{t.hint}</dd>
        </div>
      ))}
    </dl>
  );
}
