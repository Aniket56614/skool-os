import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { gradingPolicy, markingScope } from "@/lib/exam-access";
import { buildClassResults } from "@/lib/exam-results";
import { buildFinalResults, parseWeights } from "@/lib/final-results";
import { classRosterWhere } from "@/lib/promotions";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { EmptyState } from "@/components/shared/empty-state";
import { FinalPicker, FinalResultsTable, SchemeEditor, type FinalTableRow } from "@/components/exams/final-results";
import { GraduationCap, Layers } from "lucide-react";

/**
 * Year-end results: the year's exams weighted into one final percentage per
 * student, class by class. Exam managers set the weights and see every class;
 * class teachers see their own classes.
 */
export default async function FinalResultsPage({ searchParams }: PageProps<"/exams/final">) {
  const session = await requirePermission("exams.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const sp = await searchParams;
  const canManage = roleCan(session, "exams.manage");
  const scope = await markingScope(session, schoolId);
  const ledClasses = scope && !scope.all ? scope.classTeacherOf : null;
  if (!canManage && (!ledClasses || ledClasses.size === 0)) {
    return (
      <div>
        <ProfileBackLink href="/exams" label="All exams" />
        <PageHeader icon={GraduationCap} title="Final results" />
        <EmptyState icon={GraduationCap} title="For exam admins and class teachers" description="Final results are shown to exam admins and to the class teacher of each class." />
      </div>
    );
  }

  const years = await prisma.academicYear.findMany({ where: { schoolId }, orderBy: [{ isActive: "desc" }, { startDate: "desc" }] });
  const yearId = typeof sp.year === "string" && years.some((y) => y.id === sp.year) ? sp.year : years[0]?.id;
  if (!yearId) {
    return (
      <div>
        <PageHeader icon={GraduationCap} title="Final results" />
        <EmptyState icon={GraduationCap} title="No academic years yet" description="Set up an academic year in School setup first." />
      </div>
    );
  }

  const [scheme, exams, policy] = await Promise.all([
    prisma.finalResultScheme.findUnique({ where: { academicYearId: yearId } }),
    prisma.exam.findMany({
      where: { schoolId, academicYearId: yearId, status: { not: "DRAFT" } },
      include: { subjects: { include: { class: true, subject: true } } },
      orderBy: { startDate: "asc" },
    }),
    gradingPolicy(schoolId),
  ]);
  const weights = parseWeights(scheme?.weights).filter((w) => exams.some((e) => e.id === w.examId));
  const schemeExams = weights.map((w) => ({ ...exams.find((e) => e.id === w.examId)!, weight: w.weight }));

  const allClasses = [...new Map(exams.flatMap((e) => e.subjects.map((s) => [s.classId, s.class] as const))).values()]
    .filter((c) => canManage || ledClasses!.has(c.id))
    .sort((a, b) => a.order - b.order);
  const classId = typeof sp.class === "string" && allClasses.some((c) => c.id === sp.class) ? sp.class : (allClasses[0]?.id ?? null);
  const cls = allClasses.find((c) => c.id === classId);

  let rows: FinalTableRow[] = [];
  if (cls && weights.length) {
    const students = await prisma.student.findMany({
      where: await classRosterWhere(schoolId, cls.id, yearId),
      include: { section: true },
      orderBy: [{ section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }],
    });
    const papers = schemeExams.flatMap((e) => e.subjects.filter((s) => s.classId === cls.id));
    const marks = await prisma.examMark.findMany({ where: { examSubjectId: { in: papers.map((p) => p.id) } } });
    const percents = schemeExams.flatMap((e) => {
      const ep = e.subjects.filter((s) => s.classId === cls.id);
      if (ep.length === 0) return [];
      const r = buildClassResults(
        ep.map((s) => ({ id: s.id, subjectName: s.subject.name, maxMarks: Number(s.maxMarks), passingMarks: Number(s.passingMarks) })),
        students.map((s) => ({ id: s.id, name: "", rollNumber: s.rollNumber, sectionName: s.section.name })),
        marks
          .filter((m) => ep.some((p) => p.id === m.examSubjectId))
          .map((m) => ({
            examSubjectId: m.examSubjectId,
            studentId: m.studentId,
            isAbsent: m.isAbsent,
            isExempt: m.isExempt,
            marksObtained: m.marksObtained !== null ? Number(m.marksObtained) : null,
          })),
        policy
      );
      return r.results.map((x) => ({ examId: e.id, studentId: x.id, percentage: x.percentage, complete: x.complete }));
    });
    const finals = buildFinalResults(
      students.map((s) => s.id),
      weights,
      percents,
      policy
    );
    const byId = new Map(students.map((s) => [s.id, s]));
    rows = finals.map((f) => {
      const st = byId.get(f.studentId)!;
      return { ...f, name: `${st.firstName} ${st.lastName}`, rollNumber: st.rollNumber, sectionName: st.section.name };
    });
  }
  const yearName = years.find((y) => y.id === yearId)?.name ?? "";

  return (
    <div>
      <ProfileBackLink href="/exams" label="All exams" />
      <PageHeader
        icon={GraduationCap}
        title="Final results"
        description={`${yearName} · ${weights.length ? schemeExams.map((e) => `${e.name} ${e.weight}%`).join(" + ") : "set how the year's exams add up"}`}
        actions={<FinalPicker years={years.map((y) => ({ id: y.id, name: y.name }))} classes={allClasses.map((c) => ({ id: c.id, name: c.name }))} yearId={yearId} classId={classId} />}
      />

      <div className="space-y-4">
        {canManage ? (
          <SchemeEditor
            key={yearId}
            yearId={yearId}
            exams={exams.map((e) => ({ id: e.id, name: e.name, status: e.status }))}
            weights={Object.fromEntries(weights.map((w) => [w.examId, w.weight]))}
          />
        ) : null}

        {weights.length === 0 ? (
          canManage ? null : (
            <EmptyState icon={Layers} title="Weights not set yet" description="An exam admin needs to set how this year's exams add up." />
          )
        ) : !cls ? (
          <EmptyState icon={Layers} title="No classes" description="None of this year's exams has papers yet." />
        ) : (
          <FinalResultsTable
            title={`Final results ${yearName} — ${cls.name}`}
            exams={schemeExams.map((e) => ({ id: e.id, name: e.name, weight: e.weight }))}
            rows={rows}
          />
        )}
      </div>
    </div>
  );
}
