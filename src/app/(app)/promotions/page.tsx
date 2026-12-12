import Link from "next/link";
import type { PromotionOutcome } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { finalOutcomes, nextClassOf } from "@/lib/promotions";
import { outstandingAmount } from "@/lib/fees";
import { copyFeeStructuresToYear, copyTimetableToYear, makeYearCurrent, undoPromotion } from "@/actions/promotions";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { ProfileBackLink } from "@/components/shared/profile";
import { Button } from "@/components/ui/button";
import { RunActionButton } from "@/components/library/run-action-button";
import { PromotionTable, type PromotionRow } from "@/components/promotions/promotion-table";
import { ArrowRight, ArrowUpFromLine, CalendarClock, CheckCircle2, Wallet, Undo2 } from "lucide-react";

export default async function PromotionsPage({ searchParams }: PageProps<"/promotions">) {
  const session = await requirePermission("promotions.manage");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const sp = await searchParams;

  const years = await prisma.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "asc" } });
  const current = years.find((y) => y.isActive) ?? years[years.length - 1];
  const from = years.find((y) => y.id === sp.from) ?? current;
  const to = years.find((y) => y.id === sp.to && from && y.startDate > from.startDate) ?? years.find((y) => from && y.startDate > from.startDate);

  const header = (
    <PageHeader
      icon={ArrowUpFromLine}
      title="Year-end promotion"
      description="Move every class up into the new academic year, then carry the timetable and fee structures across."
    />
  );
  if (!from || !to) {
    return (
      <div>
        {header}
        <EmptyState
          icon={CalendarClock}
          title={from ? `Create the year after ${from.name} first` : "No academic years yet"}
          description="Add the new academic year in School Setup (e.g. 2027-28 from 1 April). Then come back here to promote students into it."
          action={
            <Button asChild size="sm">
              <Link href="/school-setup?tab=years">Open School Setup</Link>
            </Button>
          }
        />
      </div>
    );
  }
  const base = `/promotions?from=${from.id}&to=${to.id}`;
  const sectionId = typeof sp.section === "string" ? sp.section : null;

  const [classes, promotions] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" }, include: { sections: { orderBy: { name: "asc" } } } }),
    prisma.studentPromotion.findMany({ where: { schoolId, toYearId: to.id }, include: { student: { select: { firstName: true, lastName: true, admissionNumber: true } } }, orderBy: { createdAt: "desc" } }),
  ]);
  const nextOf = nextClassOf(classes);
  const moved = new Set(promotions.map((p) => p.studentId));

  // Section review: one section's students with suggested outcomes.
  if (sectionId) {
    const cls = classes.find((c) => c.sections.some((s) => s.id === sectionId));
    const section = cls?.sections.find((s) => s.id === sectionId);
    if (!cls || !section) return <EmptyState icon={ArrowUpFromLine} title="Section not found" />;
    const students = (await prisma.student.findMany({ where: { schoolId, sectionId, status: "ACTIVE" }, orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }] })).filter((s) => !moved.has(s.id));
    const outcomes = await finalOutcomes(schoolId, from.id, cls.id, students.map((s) => ({ id: s.id, rollNumber: s.rollNumber, sectionName: section.name })));
    const next = nextOf.get(cls.id) ?? null;
    const rows: PromotionRow[] = students.map((s) => {
      const f = outcomes.get(s.id);
      const pass: PromotionOutcome = next ? "PROMOTED" : "GRADUATED";
      return {
        studentId: s.id,
        name: `${s.firstName} ${s.lastName}`,
        rollNumber: s.rollNumber,
        admissionNumber: s.admissionNumber,
        suggested: f && f.complete && !f.promoted ? "DETAINED" : pass,
        why: !f ? "no final result set up" : !f.complete ? "results incomplete" : `${f.weighted.toFixed(1)}% · ${f.promoted ? "passed" : "below pass mark"}`,
      };
    });
    const sameName = next?.sections.find((s) => s.name === section.name)?.id ?? next?.sections[0]?.id ?? null;
    return (
      <div>
        <ProfileBackLink href={base} label="All classes" />
        <PageHeader
          icon={ArrowUpFromLine}
          title={`${cls.name}-${section.name}`}
          description={`${from.name} → ${to.name} · ${rows.length} student${rows.length === 1 ? "" : "s"} to move. Suggestions come from final results; change any you disagree with.`}
        />
        {rows.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="Everyone here has moved" description="Students already moved to the new year are listed on the main page, where you can undo a move." />
        ) : (
          <div className="surface overflow-hidden">
            <PromotionTable
              fromYearId={from.id}
              toYearId={to.id}
              rows={rows}
              isLastClass={!next}
              nextSections={next?.sections.map((s) => ({ id: s.id, name: s.name })) ?? []}
              ownSections={cls.sections.map((s) => ({ id: s.id, name: s.name }))}
              defaultNextSection={sameName}
              currentSectionId={section.id}
              nextClassName={next?.name ?? null}
            />
          </div>
        )}
      </div>
    );
  }

  // Overview: how far the rollover has got, class by class, and the year-end tasks.
  const [activeBySection, slotCounts, feeCounts, unpaid] = await Promise.all([
    prisma.student.groupBy({ by: ["sectionId"], where: { schoolId, status: "ACTIVE", promotions: { none: { toYearId: to.id } } }, _count: { _all: true } }),
    prisma.timetableSlot.groupBy({ by: ["academicYearId"], where: { schoolId, academicYearId: { in: [from.id, to.id] } }, _count: { _all: true } }),
    prisma.feeStructure.groupBy({ by: ["academicYearId"], where: { schoolId, academicYearId: { in: [from.id, to.id] } }, _count: { _all: true } }),
    prisma.studentFeeItem.findMany({ where: { schoolId, academicYearId: from.id, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } }, select: { studentId: true, amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true } }),
  ]);
  const remainingIn = new Map(activeBySection.map((g) => [g.sectionId, g._count._all]));
  const remaining = activeBySection.reduce((n, g) => n + g._count._all, 0);
  const count = (rows: { academicYearId: string; _count: { _all: number } }[], id: string) => rows.find((r) => r.academicYearId === id)?._count._all ?? 0;
  const unpaidTotal = unpaid.reduce((n, i) => n + outstandingAmount(i), 0);
  const unpaidStudents = new Set(unpaid.map((i) => i.studentId)).size;

  return (
    <div>
      {header}
      <p className="surface mb-5 flex flex-wrap items-center gap-2 px-4 py-3 text-sm sm:px-5">
        <span className="font-medium">{from.name}</span>
        <ArrowRight className="h-4 w-4 text-muted-foreground" />
        <span className="font-medium">{to.name}</span>
        <span className="text-muted-foreground">
          · {promotions.length} moved · {remaining} still to move{to.isActive ? " · new year is current" : ""}
        </span>
      </p>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel flush icon={ArrowUpFromLine} title="1 · Promote each section" description="Start with any section; students who've moved won't show again.">
          {classes.length === 0 ? (
            <EmptyState bordered={false} icon={ArrowUpFromLine} title="No classes yet" />
          ) : (
            <ul className="divide-y">
              {classes.map((c) => {
                const next = nextOf.get(c.id);
                return (
                  <li key={c.id} className="px-4 py-3 sm:px-5">
                    <p className="mb-2 text-sm font-medium text-foreground">
                      {c.name} <span className="font-normal text-muted-foreground">→ {next ? next.name : "graduates"}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {c.sections.map((s) => {
                        // Students already moved into the new year (including those promoted in from below) aren't counted.
                        const todo = remainingIn.get(s.id) ?? 0;
                        return todo > 0 ? (
                          <Button key={s.id} asChild size="sm" variant="outline">
                            <Link href={`${base}&section=${s.id}`}>
                              {c.name}-{s.name} · {todo} to move
                            </Link>
                          </Button>
                        ) : (
                          <StatusBadge key={s.id} status="DONE" label={`${c.name}-${s.name} done`} />
                        );
                      })}
                      {c.sections.length === 0 ? <span className="text-xs text-muted-foreground">No sections</span> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <div className="space-y-5">
          <Panel icon={CalendarClock} title="2 · Copy the timetable" description={`${count(slotCounts, from.id)} periods in ${from.name} · ${count(slotCounts, to.id)} in ${to.name}`}>
            <div className="pb-4">
              <RunActionButton label={`Copy into ${to.name}`} pendingLabel="Copying…" action={copyTimetableToYear.bind(null, from.id, to.id)} />
            </div>
          </Panel>
          <Panel icon={Wallet} title="3 · Copy fee structures" description={`${count(feeCounts, from.id)} in ${from.name} · ${count(feeCounts, to.id)} in ${to.name}`}>
            <div className="space-y-2 pb-4">
              <RunActionButton label={`Copy into ${to.name}`} pendingLabel="Copying…" action={copyFeeStructuresToYear.bind(null, from.id, to.id)} />
              {unpaidTotal > 0 ? (
                <p className="text-xs text-muted-foreground">
                  ₹{Math.round(unpaidTotal).toLocaleString("en-IN")} is still unpaid from {from.name} across {unpaidStudents} student{unpaidStudents === 1 ? "" : "s"}. It stays on each student&apos;s ledger under {from.name} and can still be collected.
                </p>
              ) : null}
            </div>
          </Panel>
          <Panel icon={CheckCircle2} title={`4 · Make ${to.name} the current year`} description="Everyday work moves to the new year.">
            <div className="space-y-2 pb-4">
              {to.isActive ? (
                <StatusBadge status="DONE" label={`${to.name} is the current year`} />
              ) : (
                <RunActionButton label={`Switch to ${to.name}`} action={makeYearCurrent.bind(null, to.id)} confirmMessage={remaining > 0 ? `${remaining} students haven't been moved yet. Switch to ${to.name} anyway?` : `Switch the whole school to ${to.name}?`} />
              )}
            </div>
          </Panel>
        </div>
      </div>

      {promotions.length ? (
        <Panel flush icon={Undo2} title="Moved so far" description="Undo a move to put a student back where they were." className="mt-5">
          <ul className="divide-y">
            {promotions.slice(0, 60).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
                <span className="min-w-0 text-sm">
                  <span className="font-medium text-foreground">
                    {p.student.firstName} {p.student.lastName}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    {p.fromLabel} → {p.toLabel ?? (p.outcome === "GRADUATED" ? "graduated" : "left")}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <StatusBadge status={p.outcome} />
                  <RunActionButton label="Undo" action={undoPromotion.bind(null, p.id)} />
                </span>
              </li>
            ))}
          </ul>
          {promotions.length > 60 ? <p className="px-4 py-2 text-xs text-muted-foreground sm:px-5">and {promotions.length - 60} more</p> : null}
        </Panel>
      ) : null}
    </div>
  );
}
