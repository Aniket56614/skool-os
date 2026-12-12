import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ProgressFigures } from "@/components/academics/progress-figures";
import { ClassSubjectPicker } from "@/components/academics/class-subject-picker";
import { ChildSelector } from "@/components/academics/child-selector";
import { AdminUnitsPanel } from "@/components/academics/admin-units-panel";
import { TeacherUnitsPanel } from "@/components/academics/teacher-units-panel";
import { ParentProgressView } from "@/components/academics/parent-progress-view";
import { DelayedCallout } from "@/components/academics/delayed-callout";
import { unitCompletionPercent, averageCompletionPercent, isUnitDelayed, displayUnitName } from "@/components/academics/syllabus-utils";
import { getTeacherClassSubjectAccess, resolveAcademicYearId } from "@/lib/academic-tracking.server";
import { BookOpen, TrendingUp } from "lucide-react";

export default async function AcademicsPage({ searchParams }: PageProps<"/academics">) {
  const session = await requirePermission("academics.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const sp = await searchParams;

  const canManage = roleCan(session, "academics.manage");

  // Syllabus units belong to an academic year; only show the current one.
  const academicYearId = await resolveAcademicYearId(schoolId);
  const yearScope = { schoolId, ...(academicYearId ? { academicYearId } : {}) };
  const topicsInOrder = { orderBy: { order: "asc" as const } };

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // -------------------------------------------------------------------
  // PARENT: read-only, all subjects for the selected child's class.
  // -------------------------------------------------------------------
  if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId },
      include: { students: { include: { student: { include: { class: true } } } } },
    });
    const children = (guardian?.students ?? []).map((sg) => sg.student);

    if (children.length === 0) {
      return (
        <div>
          <PageHeader icon={TrendingUp} title="Academic Tracking" description="Syllabus progress for your child." />
          <EmptyState icon={BookOpen} title="No children linked" description="No students are linked to your account yet." />
        </div>
      );
    }

    const requestedStudentId = typeof sp.studentId === "string" ? sp.studentId : undefined;
    const selectedChild = children.find((c) => c.id === requestedStudentId) ?? children[0];

    const units = await prisma.syllabusUnit.findMany({
      where: { ...yearScope, classId: selectedChild.classId },
      include: { topics: topicsInOrder, subject: true },
      orderBy: [{ subjectId: "asc" }, { order: "asc" }],
    });

    const bySubject = new Map<string, { subjectId: string; subjectName: string; units: typeof units }>();
    for (const unit of units) {
      const existing = bySubject.get(unit.subjectId);
      if (existing) existing.units.push(unit);
      else bySubject.set(unit.subjectId, { subjectId: unit.subjectId, subjectName: unit.subject.name, units: [unit] });
    }
    const subjectGroups = [...bySubject.values()].sort((a, b) => a.subjectName.localeCompare(b.subjectName));
    const overallPercent = averageCompletionPercent(units.map((u) => u.topics));
    const behindCount = units.filter((u) => isUnitDelayed(u.targetDate, unitCompletionPercent(u.topics))).length;

    return (
      <div>
        <PageHeader icon={TrendingUp}
          title="Academic Tracking"
          description={`Syllabus progress for ${selectedChild.firstName} ${selectedChild.lastName} · ${selectedChild.class.name}`}
        >
          {children.length > 1 ? (
            <ChildSelector
              options={children.map((c) => ({ id: c.id, label: `${c.firstName} ${c.lastName}` }))}
              selectedStudentId={selectedChild.id}
            />
          ) : null}
        </PageHeader>

        {units.length > 0 ? (
          <ProgressFigures
            figures={[
              { label: "Overall", value: `${overallPercent}%`, caption: "of the syllabus covered" },
              { label: "Subjects", value: String(subjectGroups.length), caption: `${units.length} unit${units.length === 1 ? "" : "s"}` },
              { label: "Behind", value: String(behindCount), caption: "units past target", tone: "amber", highlight: behindCount > 0 },
            ]}
          />
        ) : null}

        <ParentProgressView
          subjects={subjectGroups.map((g) => ({
            subjectId: g.subjectId,
            subjectName: g.subjectName,
            units: g.units.map((u) => ({ id: u.id, label: displayUnitName(u.name, g.subjectName), targetDate: u.targetDate, topics: u.topics })),
          }))}
        />
      </div>
    );
  }

  // -------------------------------------------------------------------
  // TEACHER (trackProgress only, no manage): scoped to classes/subjects taught.
  // -------------------------------------------------------------------
  if (session.role === "TEACHER" && !canManage) {
    if (!session.staffId) {
      return (
        <div>
          <PageHeader icon={TrendingUp} title="Academic Tracking" description="Track syllabus progress for classes you teach." />
          <EmptyState icon={BookOpen} title="No staff profile" description="No staff profile is linked to your account." />
        </div>
      );
    }
    const staffId = session.staffId;

    const accessPairs = await getTeacherClassSubjectAccess(schoolId, staffId);

    if (accessPairs.length === 0) {
      return (
        <div>
          <PageHeader icon={TrendingUp} title="Academic Tracking" description="Track syllabus progress for classes you teach." />
          <EmptyState
            icon={BookOpen}
            title="No classes assigned"
            description="You are not yet assigned to teach any class or subject."
          />
        </div>
      );
    }

    const classIds = [...new Set(accessPairs.map((p) => p.classId))];
    const classes = await prisma.schoolClass.findMany({
      where: { id: { in: classIds }, schoolId },
      orderBy: { order: "asc" },
    });

    const requestedClassId = typeof sp.classId === "string" ? sp.classId : undefined;
    const selectedClassId = classIds.includes(requestedClassId ?? "") ? requestedClassId! : (classes[0]?.id ?? classIds[0]);

    const subjectIdsForClass = [...new Set(accessPairs.filter((p) => p.classId === selectedClassId).map((p) => p.subjectId))];
    const subjectsForClass = await prisma.subject.findMany({
      where: { id: { in: subjectIdsForClass }, schoolId },
      orderBy: { name: "asc" },
    });

    const requestedSubjectId = typeof sp.subjectId === "string" ? sp.subjectId : undefined;
    const selectedSubjectId = subjectIdsForClass.includes(requestedSubjectId ?? "")
      ? requestedSubjectId!
      : (subjectsForClass[0]?.id ?? subjectIdsForClass[0]);

    const units =
      selectedClassId && selectedSubjectId
        ? await prisma.syllabusUnit.findMany({
            where: { ...yearScope, classId: selectedClassId, subjectId: selectedSubjectId },
            include: { topics: topicsInOrder },
            orderBy: { order: "asc" },
          })
        : [];

    // Aggregate across every class+subject this teacher is responsible for.
    const allTeacherUnits = await prisma.syllabusUnit.findMany({
      where: { ...yearScope, OR: accessPairs.map((p) => ({ classId: p.classId, subjectId: p.subjectId })) },
      include: { topics: topicsInOrder, class: true, subject: true },
    });
    const myTeachingProgress = averageCompletionPercent(allTeacherUnits.map((u) => u.topics));
    const delayedUnits = allTeacherUnits.filter((u) => u.targetDate && u.targetDate < today && unitCompletionPercent(u.topics) < 100);

    const classUnits = selectedClassId
      ? await prisma.syllabusUnit.findMany({ where: { ...yearScope, classId: selectedClassId }, include: { topics: topicsInOrder } })
      : [];
    const classProgress = averageCompletionPercent(classUnits.map((u) => u.topics));
    const selectedClass = classes.find((c) => c.id === selectedClassId);
    const selectedSubject = subjectsForClass.find((sub) => sub.id === selectedSubjectId);

    return (
      <div>
        <PageHeader icon={TrendingUp} title="Academic Tracking" description="Tick off topics as you cover them in class.">
          <ClassSubjectPicker
            classes={classes.map((c) => ({ id: c.id, label: c.name }))}
            subjects={subjectsForClass.map((sub) => ({ id: sub.id, label: sub.name }))}
            selectedClassId={selectedClassId ?? ""}
            selectedSubjectId={selectedSubjectId ?? ""}
          />
        </PageHeader>

        <ProgressFigures
          figures={[
            { label: "My subjects", value: `${myTeachingProgress}%`, caption: "all you teach" },
            { label: "Class", value: `${classProgress}%`, caption: selectedClass?.name ?? "" },
            {
              label: "Behind",
              value: String(delayedUnits.length),
              caption: "in your classes",
              tone: "amber",
              highlight: delayedUnits.length > 0,
            },
          ]}
        />

        <DelayedCallout
          activeClassId={selectedClassId}
          activeSubjectId={selectedSubjectId}
          items={delayedUnits.map((u) => ({
            unitId: u.id,
            unitName: u.name,
            className: u.class.name,
            subjectName: u.subject.name,
            classId: u.classId,
            subjectId: u.subjectId,
          }))}
        />

        <TeacherUnitsPanel
          title={selectedSubject?.name ?? "Syllabus"}
          description={`${selectedClass?.name ?? ""} · ${units.length} unit${units.length === 1 ? "" : "s"}`}
          units={units.map((u) => ({
            id: u.id,
            name: u.name,
            label: displayUnitName(u.name, selectedSubject?.name),
            targetDate: u.targetDate,
            topics: u.topics,
          }))}
        />
      </div>
    );
  }

  // -------------------------------------------------------------------
  // ADMIN / PRINCIPAL / VICE_PRINCIPAL / ACADEMIC_COORDINATOR: full manage.
  // -------------------------------------------------------------------
  const [classes, subjects] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" } }),
    prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
  ]);

  if (classes.length === 0 || subjects.length === 0) {
    return (
      <div>
        <PageHeader icon={TrendingUp} title="Academic Tracking" description="Track syllabus progress by class and subject." />
        <EmptyState
          icon={BookOpen}
          title="Set up classes and subjects first"
          description="Add classes and subjects in School Setup before tracking syllabus progress."
        />
      </div>
    );
  }

  const requestedClassId = typeof sp.classId === "string" ? sp.classId : undefined;
  const selectedClassId = classes.some((c) => c.id === requestedClassId) ? requestedClassId! : classes[0].id;

  const requestedSubjectId = typeof sp.subjectId === "string" ? sp.subjectId : undefined;
  const selectedSubjectId = subjects.some((s) => s.id === requestedSubjectId) ? requestedSubjectId! : subjects[0].id;

  const units = await prisma.syllabusUnit.findMany({
    where: { ...yearScope, classId: selectedClassId, subjectId: selectedSubjectId },
    include: { topics: topicsInOrder },
    orderBy: { order: "asc" },
  });

  const classUnits = await prisma.syllabusUnit.findMany({
    where: { ...yearScope, classId: selectedClassId },
    include: { topics: topicsInOrder },
  });
  const classProgress = averageCompletionPercent(classUnits.map((u) => u.topics));

  const schoolUnits = await prisma.syllabusUnit.findMany({
    where: { ...yearScope, targetDate: { lt: today } },
    include: { topics: topicsInOrder, class: true, subject: true },
  });
  const delayedUnits = schoolUnits.filter((u) => unitCompletionPercent(u.topics) < 100);

  const selectedClass = classes.find((c) => c.id === selectedClassId)!;
  const selectedSubject = subjects.find((sub) => sub.id === selectedSubjectId)!;
  const subjectProgress = averageCompletionPercent(units.map((u) => u.topics));

  return (
    <div>
      <PageHeader icon={TrendingUp} title="Academic Tracking" description="Plan each subject's syllabus and see how far every class has got.">
        <ClassSubjectPicker
          classes={classes.map((c) => ({ id: c.id, label: c.name }))}
          subjects={subjects.map((sub) => ({ id: sub.id, label: sub.name }))}
          selectedClassId={selectedClassId}
          selectedSubjectId={selectedSubjectId}
        />
      </PageHeader>

      <ProgressFigures
        figures={[
          { label: "Subject", value: `${subjectProgress}%`, caption: selectedSubject.name },
          { label: "Class", value: `${classProgress}%`, caption: `${selectedClass.name}, all subjects` },
          {
            label: "Behind",
            value: String(delayedUnits.length),
            caption: "school-wide",
            tone: "amber",
            highlight: delayedUnits.length > 0,
          },
        ]}
      />

      <DelayedCallout
        activeClassId={selectedClassId}
        activeSubjectId={selectedSubjectId}
        items={delayedUnits.map((u) => ({
          unitId: u.id,
          unitName: u.name,
          className: u.class.name,
          subjectName: u.subject.name,
          classId: u.classId,
          subjectId: u.subjectId,
        }))}
      />

      <AdminUnitsPanel
        title={selectedSubject.name}
        description={`${selectedClass.name} · ${units.length} unit${units.length === 1 ? "" : "s"}`}
        units={units.map((u) => ({
          id: u.id,
          name: u.name,
          label: displayUnitName(u.name, selectedSubject.name),
          targetDate: u.targetDate,
          topics: u.topics,
        }))}
        classId={selectedClassId}
        subjectId={selectedSubjectId}
      />
    </div>
  );
}
