import Link from "next/link";
import { redirect } from "next/navigation";
import type { LessonPlan } from "@prisma/client";
import { requireUser } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { teachingAssignments } from "@/lib/teaching-assignments.server";
import { addDays, dayKey, longDay, parseDay, schoolToday, weekStartOf } from "@/lib/school-day";
import { deleteLessonPlan, saveLessonPlan, submitLessonPlan } from "@/actions/lesson-plans";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { LinkTabs } from "@/components/shared/link-tabs";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { DecisionControls } from "@/components/approvals/decision-controls";
import { lessonPlanFields } from "@/components/lesson-plans/fields";
import { ChevronLeft, ChevronRight, NotebookPen } from "lucide-react";

function WeekNav({ week, base }: { week: Date; base: string }) {
  const thisWeek = weekStartOf(schoolToday());
  const join = base.includes("?") ? "&" : "?";
  return (
    <div className="flex items-center gap-1.5">
      <Button asChild variant="outline" size="icon-sm" aria-label="Previous week">
        <Link href={`${base}${join}week=${dayKey(addDays(week, -7))}`}>
          <ChevronLeft className="h-4 w-4" />
        </Link>
      </Button>
      <span className="min-w-40 text-center text-sm font-medium">
        {dayKey(week) === dayKey(thisWeek) ? "This week · " : ""}
        {longDay(week)}
      </span>
      <Button asChild variant="outline" size="icon-sm" aria-label="Next week">
        <Link href={`${base}${join}week=${dayKey(addDays(week, 7))}`}>
          <ChevronRight className="h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
}

const planInitial = (p: LessonPlan | undefined, pair: string, week: Date) => ({
  pair,
  weekStart: dayKey(week),
  topics: p?.topics ?? "",
  objectives: p?.objectives ?? "",
  activities: p?.activities ?? "",
  resources: p?.resources ?? "",
  assessment: p?.assessment ?? "",
  submit: "true",
});

export default async function LessonPlansPage({ searchParams }: PageProps<"/lesson-plans">) {
  const session = await requireUser();
  if (!session.schoolId) return null;
  const canWrite = roleCan(session, "lessonPlans.write");
  const canReview = roleCan(session, "lessonPlans.review");
  if (!canWrite && !canReview) redirect("/dashboard?error=forbidden");
  const sp = await searchParams;
  const week = weekStartOf(parseDay(typeof sp.week === "string" ? sp.week : null) ?? schoolToday());

  if (canReview) return <ReviewerView session={session} week={week} view={sp.view === "week" ? "week" : "review"} />;
  return <TeacherView session={session} week={week} />;
}

async function TeacherView({ session, week }: { session: SessionPayload; week: Date }) {
  const schoolId = session.schoolId!;
  if (!session.staffId) return <EmptyState icon={NotebookPen} title="No staff profile" description="Your login isn't linked to a staff profile." />;
  const assignments = await teachingAssignments(schoolId, session.staffId);
  const sectionIds = [...new Set(assignments.pairs.map(([s]) => s))];
  const subjectIds = [...new Set(assignments.pairs.map(([, s]) => s))];
  const [sections, subjects, plans, recent] = await Promise.all([
    prisma.section.findMany({ where: { id: { in: sectionIds } }, include: { class: true } }),
    prisma.subject.findMany({ where: { id: { in: subjectIds } } }),
    prisma.lessonPlan.findMany({ where: { schoolId, staffId: session.staffId, weekStart: week } }),
    prisma.lessonPlan.findMany({ where: { schoolId, staffId: session.staffId, status: "CHANGES_REQUESTED" }, include: { section: { include: { class: true } }, subject: true }, orderBy: { weekStart: "desc" }, take: 5 }),
  ]);
  const sectionBy = new Map(sections.map((s) => [s.id, s]));
  const subjectBy = new Map(subjects.map((s) => [s.id, s]));
  const pairs = assignments.pairs
    .filter(([sec, sub]) => sectionBy.has(sec) && subjectBy.has(sub))
    .map(([sec, sub]) => ({ key: `${sec}:${sub}`, section: sectionBy.get(sec)!, subject: subjectBy.get(sub)!, plan: plans.find((p) => p.sectionId === sec && p.subjectId === sub) }))
    .sort((a, b) => a.section.class.order - b.section.class.order || a.section.name.localeCompare(b.section.name) || a.subject.name.localeCompare(b.subject.name));
  const done = pairs.filter((p) => p.plan && p.plan.status !== "DRAFT").length;

  return (
    <div>
      <PageHeader icon={NotebookPen} title="Lesson plans" description="Plan each class's week. Your coordinator reviews and approves them." actions={<WeekNav week={week} base="/lesson-plans" />} />
      {recent.length ? (
        <Panel title="Sent back for changes" className="mb-5">
          <ul className="space-y-2 pb-4">
            {recent.map((p) => (
              <li key={p.id} className="text-sm">
                <Link href={`/lesson-plans/${p.id}`} className="font-medium text-foreground hover:underline">
                  {p.subject.name} · {p.section.class.name}-{p.section.name}, week of {longDay(p.weekStart)}
                </Link>
                {p.reviewComment ? <span className="text-muted-foreground"> · “{p.reviewComment}”</span> : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {pairs.length === 0 ? (
        <EmptyState icon={NotebookPen} title="No classes on your timetable" description="Once you're on this year's timetable, each class and subject you teach shows up here." />
      ) : (
        <Panel flush icon={NotebookPen} title={`Week of ${longDay(week)}`} description={`${done} of ${pairs.length} submitted`}>
          <ul className="divide-y">
            {pairs.map(({ key, section, subject, plan }) => (
              <li key={key} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-foreground">
                    {plan ? (
                      <Link href={`/lesson-plans/${plan.id}`} className="hover:underline">
                        {subject.name} · {section.class.name}-{section.name}
                      </Link>
                    ) : (
                      `${subject.name} · ${section.class.name}-${section.name}`
                    )}
                    {plan ? <StatusBadge status={plan.status} className="ml-2" /> : null}
                  </p>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{plan ? plan.topics : "Not planned yet"}</p>
                  {plan?.reviewComment && plan.status === "CHANGES_REQUESTED" ? <p className="text-xs text-amber">“{plan.reviewComment}”</p> : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {plan?.status === "APPROVED" ? null : (
                    <FormDialog
                      title={`${subject.name} · ${section.class.name}-${section.name} · week of ${longDay(week)}`}
                      mode={plan ? "edit" : "add"}
                      addLabel="Write plan"
                      triggerLabel={plan ? "Edit" : undefined}
                      submitLabel="Save"
                      fields={lessonPlanFields()}
                      initial={planInitial(plan, key, week)}
                      action={saveLessonPlan}
                    />
                  )}
                  {plan && (plan.status === "DRAFT" || plan.status === "CHANGES_REQUESTED") ? <RunActionButton label="Submit" action={submitLessonPlan.bind(null, plan.id)} /> : null}
                  {plan && plan.status !== "APPROVED" ? <ConfirmActionButton label="Delete plan" confirmMessage="Delete this plan?" action={deleteLessonPlan.bind(null, plan.id)} /> : null}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

async function ReviewerView({ session, week, view }: { session: SessionPayload; week: Date; view: "review" | "week" }) {
  const schoolId = session.schoolId!;
  const tabs = (
    <LinkTabs
      label="Lesson plan view"
      value={view}
      options={[
        { value: "review", label: "To review", href: "/lesson-plans" },
        { value: "week", label: "Week overview", href: `/lesson-plans?view=week&week=${dayKey(week)}` },
      ]}
    />
  );

  if (view === "review") {
    const plans = await prisma.lessonPlan.findMany({
      where: { schoolId, status: "SUBMITTED", ...(session.staffId ? { staffId: { not: session.staffId } } : {}) },
      include: { staff: true, section: { include: { class: true } }, subject: true },
      orderBy: { submittedAt: "asc" },
      take: 100,
    });
    return (
      <div>
        <PageHeader icon={NotebookPen} title="Lesson plans" description="Review teachers' weekly plans. Send one back with a note if it needs work.">
          {tabs}
        </PageHeader>
        {plans.length === 0 ? (
          <EmptyState icon={NotebookPen} title="Nothing to review" description="Submitted plans appear here, oldest first." />
        ) : (
          <ul className="surface divide-y">
            {plans.map((p) => (
              <li key={p.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:gap-6">
                <div className="min-w-0 flex-1 space-y-1">
                  <Link href={`/lesson-plans/${p.id}`} className="font-medium text-foreground hover:underline">
                    {p.subject.name} · {p.section.class.name}-{p.section.name}
                  </Link>
                  <p className="text-xs text-subtle-foreground">
                    {p.staff.firstName} {p.staff.lastName} · week of {longDay(p.weekStart)}
                  </p>
                  <p className="line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{p.topics}</p>
                  {p.objectives ? <p className="line-clamp-2 text-xs text-subtle-foreground">Objectives: {p.objectives}</p> : null}
                </div>
                <DecisionControls kind="lessonPlan" id={p.id} rejectLabel="Ask for changes" rejectNeedsNote />
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Week overview: every teacher with a timetable, and how many of their classes are planned.
  const year = await prisma.academicYear.findFirst({ where: { schoolId, isActive: true }, select: { id: true } });
  const [slots, plans] = await Promise.all([
    prisma.timetableSlot.findMany({
      where: { schoolId, ...(year ? { academicYearId: year.id } : {}) },
      select: { staffId: true, sectionId: true, subjectId: true, staff: { select: { firstName: true, lastName: true } } },
      distinct: ["staffId", "sectionId", "subjectId"],
    }),
    prisma.lessonPlan.findMany({ where: { schoolId, weekStart: week }, select: { id: true, staffId: true, status: true } }),
  ]);
  const teachers = new Map<string, { name: string; pairs: number }>();
  for (const s of slots) {
    const t = teachers.get(s.staffId) ?? { name: `${s.staff.firstName} ${s.staff.lastName}`, pairs: 0 };
    t.pairs++;
    teachers.set(s.staffId, t);
  }
  const rows = [...teachers.entries()]
    .map(([staffId, t]) => {
      const mine = plans.filter((p) => p.staffId === staffId);
      return { staffId, ...t, submitted: mine.filter((p) => p.status !== "DRAFT").length, approved: mine.filter((p) => p.status === "APPROVED").length };
    })
    .sort((a, b) => a.submitted / a.pairs - b.submitted / b.pairs || a.name.localeCompare(b.name));
  const totalPairs = rows.reduce((n, r) => n + r.pairs, 0);
  const totalSubmitted = rows.reduce((n, r) => n + Math.min(r.submitted, r.pairs), 0);

  return (
    <div>
      <PageHeader icon={NotebookPen} title="Lesson plans" description="Who has planned the week, teacher by teacher." actions={<WeekNav week={week} base="/lesson-plans?view=week" />}>
        {tabs}
      </PageHeader>
      {rows.length === 0 ? (
        <EmptyState icon={NotebookPen} title="No timetable yet" description="Teachers appear here once this year's timetable is set up." />
      ) : (
        <Panel flush title={`Week of ${longDay(week)}`} description={`${totalSubmitted} of ${totalPairs} class plans submitted`}>
          <ul className="divide-y">
            {rows.map((r) => {
              const pct = Math.round((Math.min(r.submitted, r.pairs) / r.pairs) * 100);
              return (
                <li key={r.staffId} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{r.name}</p>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className={pct === 100 ? "h-full bg-emerald" : pct === 0 ? "h-full bg-rose" : "h-full bg-amber"} style={{ width: `${Math.max(pct, 3)}%` }} />
                    </div>
                  </div>
                  <p className="shrink-0 text-right text-sm tabular-nums text-muted-foreground">
                    {Math.min(r.submitted, r.pairs)}/{r.pairs}
                    <span className="block text-xs">{r.approved} approved</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}
