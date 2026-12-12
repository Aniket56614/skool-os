import "server-only";

import { prisma } from "@/lib/db";

const CHRONIC_ABSENTEEISM_THRESHOLD_PCT = 75;
const CHRONIC_ABSENTEEISM_MIN_MARKED_DAYS = 5;
const WEAK_SUBJECT_THRESHOLD_PCT = 50;

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function daysAgo(from: Date, days: number) {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

async function resolveCurrentAcademicYear(schoolId: string) {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  return (
    (school?.currentAcademicYearId
      ? await prisma.academicYear.findUnique({ where: { id: school.currentAcademicYearId } })
      : null) ?? (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } }))
  );
}

export type ChronicAbsenteeStudent = {
  id: string;
  name: string;
  className: string;
  sectionName: string;
  attendancePct: number;
};

async function getStudentsSection(schoolId: string, today: Date) {
  const thirtyDaysAgo = daysAgo(today, 29);

  const [thirtyDayAttendance, classes] = await Promise.all([
    prisma.studentAttendance.groupBy({
      by: ["studentId", "status"],
      where: { schoolId, date: { gte: thirtyDaysAgo, lte: today } },
      _count: true,
    }),
    prisma.schoolClass.findMany({
      where: { schoolId },
      orderBy: { order: "asc" },
      include: { _count: { select: { students: { where: { status: "ACTIVE" } } } } },
    }),
  ]);

  const byStudent = new Map<string, { present: number; marked: number }>();
  for (const row of thirtyDayAttendance) {
    const entry = byStudent.get(row.studentId) ?? { present: 0, marked: 0 };
    entry.marked += row._count;
    if (row.status === "PRESENT") entry.present += row._count;
    byStudent.set(row.studentId, entry);
  }

  let thirtyDayMarked = 0;
  let thirtyDayPresent = 0;
  const chronicIds: { studentId: string; pct: number }[] = [];
  for (const [studentId, entry] of byStudent) {
    thirtyDayMarked += entry.marked;
    thirtyDayPresent += entry.present;
    if (entry.marked >= CHRONIC_ABSENTEEISM_MIN_MARKED_DAYS) {
      const pct = (entry.present / entry.marked) * 100;
      if (pct < CHRONIC_ABSENTEEISM_THRESHOLD_PCT) chronicIds.push({ studentId, pct });
    }
  }
  chronicIds.sort((a, b) => a.pct - b.pct);
  const worstChronic = chronicIds.slice(0, 8);

  const chronicStudents = worstChronic.length
    ? await prisma.student.findMany({
        where: { id: { in: worstChronic.map((c) => c.studentId) } },
        include: { class: true, section: true },
      })
    : [];
  const chronicById = new Map(chronicStudents.map((s) => [s.id, s]));

  const chronicList: ChronicAbsenteeStudent[] = worstChronic
    .map((c) => {
      const s = chronicById.get(c.studentId);
      if (!s) return null;
      return {
        id: s.id,
        name: `${s.firstName} ${s.lastName}`,
        className: s.class.name,
        sectionName: s.section.name,
        attendancePct: Math.round(c.pct),
      };
    })
    .filter((x): x is ChronicAbsenteeStudent => x !== null);

  return {
    thirtyDayAttendancePct: thirtyDayMarked > 0 ? (thirtyDayPresent / thirtyDayMarked) * 100 : null,
    chronicAbsenteeism: {
      count: chronicIds.length,
      thresholdPct: CHRONIC_ABSENTEEISM_THRESHOLD_PCT,
      students: chronicList,
    },
    classStrength: classes.map((c) => ({ className: c.name, count: c._count.students })),
  };
}

export type TeacherWorkloadRow = { staffId: string; name: string; periodsPerWeek: number };

async function getTeachersSection(schoolId: string, academicYearId: string | null) {
  let workload: TeacherWorkloadRow[] = [];
  if (academicYearId) {
    const slotCounts = await prisma.timetableSlot.groupBy({
      by: ["staffId"],
      where: { schoolId, academicYearId, staff: { user: { role: "TEACHER" } } },
      _count: true,
      orderBy: { _count: { staffId: "desc" } },
      take: 8,
    });
    const staffRows = slotCounts.length
      ? await prisma.staff.findMany({ where: { id: { in: slotCounts.map((s) => s.staffId) } } })
      : [];
    const staffById = new Map(staffRows.map((s) => [s.id, s]));
    workload = slotCounts
      .map((s) => {
        const staff = staffById.get(s.staffId);
        if (!staff) return null;
        return { staffId: s.staffId, name: `${staff.firstName} ${staff.lastName}`, periodsPerWeek: s._count };
      })
      .filter((x): x is TeacherWorkloadRow => x !== null);
  }

  return { workload };
}

export type WeakSubjectRow = { subjectId: string; name: string; avgPct: number };
export type ClassPerformanceRow = { classId: string; name: string; avgPct: number };

async function getAcademicsSection(schoolId: string, academicYearId: string | null) {
  if (!academicYearId) {
    return {
      syllabusCompletionPct: null,
      weakSubjects: [] as WeakSubjectRow[],
      classPerformance: [] as ClassPerformanceRow[],
      latestExam: null as { name: string; avgPct: number | null } | null,
    };
  }

  const [totalTopics, completedTopics, marks, latestExam] = await Promise.all([
    prisma.syllabusTopic.count({ where: { unit: { schoolId, academicYearId } } }),
    prisma.syllabusTopic.count({ where: { unit: { schoolId, academicYearId }, isCompleted: true } }),
    prisma.examMark.findMany({
      where: {
        schoolId,
        isAbsent: false,
        marksObtained: { not: null },
        examSubject: { exam: { academicYearId } },
      },
      select: {
        marksObtained: true,
        examSubject: {
          select: {
            maxMarks: true,
            examId: true,
            subjectId: true,
            classId: true,
            subject: { select: { name: true } },
            class: { select: { name: true } },
          },
        },
      },
    }),
    prisma.exam.findFirst({
      where: { schoolId, academicYearId, status: "COMPLETED" },
      orderBy: { endDate: "desc" },
    }),
  ]);

  const bySubject = new Map<string, { name: string; sumPct: number; count: number }>();
  const byClass = new Map<string, { name: string; sumPct: number; count: number }>();
  let latestExamSum = 0;
  let latestExamCount = 0;

  for (const mark of marks) {
    const pct = (Number(mark.marksObtained) / Number(mark.examSubject.maxMarks)) * 100;

    const subjEntry = bySubject.get(mark.examSubject.subjectId) ?? {
      name: mark.examSubject.subject.name,
      sumPct: 0,
      count: 0,
    };
    subjEntry.sumPct += pct;
    subjEntry.count += 1;
    bySubject.set(mark.examSubject.subjectId, subjEntry);

    const classEntry = byClass.get(mark.examSubject.classId) ?? {
      name: mark.examSubject.class.name,
      sumPct: 0,
      count: 0,
    };
    classEntry.sumPct += pct;
    classEntry.count += 1;
    byClass.set(mark.examSubject.classId, classEntry);

    if (latestExam && mark.examSubject.examId === latestExam.id) {
      latestExamSum += pct;
      latestExamCount += 1;
    }
  }

  const weakSubjects: WeakSubjectRow[] = Array.from(bySubject.entries())
    .map(([subjectId, v]) => ({ subjectId, name: v.name, avgPct: v.sumPct / v.count }))
    .filter((s) => s.avgPct < WEAK_SUBJECT_THRESHOLD_PCT)
    .sort((a, b) => a.avgPct - b.avgPct)
    .slice(0, 5)
    .map((s) => ({ ...s, avgPct: Math.round(s.avgPct) }));

  const classPerformance: ClassPerformanceRow[] = Array.from(byClass.entries())
    .map(([classId, v]) => ({ classId, name: v.name, avgPct: Math.round(v.sumPct / v.count) }))
    .sort((a, b) => b.avgPct - a.avgPct);

  return {
    syllabusCompletionPct: totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : null,
    weakSubjects,
    classPerformance,
    latestExam: latestExam
      ? { name: latestExam.name, avgPct: latestExamCount > 0 ? Math.round(latestExamSum / latestExamCount) : null }
      : null,
  };
}

export type MonthlyCollectionPoint = { label: string; amount: number };

async function getFinanceSection(schoolId: string, today: Date) {
  const startOfThisMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const sixMonthsAgo = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1));

  const [collectedThisMonth, recentPayments, unpaidItems] = await Promise.all([
    prisma.feePayment.aggregate({
      where: { schoolId, status: "SUCCESS", paymentDate: { gte: startOfThisMonth } },
      _sum: { amount: true },
    }),
    prisma.feePayment.findMany({
      where: { schoolId, status: "SUCCESS", paymentDate: { gte: sixMonthsAgo } },
      select: { amount: true, paymentDate: true },
    }),
    prisma.studentFeeItem.findMany({
      where: { schoolId, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
      select: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true, dueDate: true },
    }),
  ]);

  const byMonth = new Map<string, number>();
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(sixMonthsAgo.getUTCFullYear(), sixMonthsAgo.getUTCMonth() + i, 1));
    byMonth.set(`${d.getUTCFullYear()}-${d.getUTCMonth()}`, 0);
  }
  for (const p of recentPayments) {
    const key = `${p.paymentDate.getUTCFullYear()}-${p.paymentDate.getUTCMonth()}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + Number(p.amount));
  }
  const collectionTrend: MonthlyCollectionPoint[] = Array.from({ length: 6 }).map((_, i) => {
    const d = new Date(Date.UTC(sixMonthsAgo.getUTCFullYear(), sixMonthsAgo.getUTCMonth() + i, 1));
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    return { label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }), amount: byMonth.get(key) ?? 0 };
  });

  let outstandingTotal = 0;
  let overdueCount = 0;
  let overdueAmount = 0;
  for (const item of unpaidItems) {
    const balance = Math.max(
      0,
      Number(item.amount) + Number(item.lateFeeAmount) - Number(item.concessionAmount) - Number(item.paidAmount)
    );
    outstandingTotal += balance;
    if (item.dueDate < today && balance > 0) {
      overdueCount += 1;
      overdueAmount += balance;
    }
  }

  return {
    collectedThisMonth: Number(collectedThisMonth._sum.amount ?? 0),
    outstandingTotal: Math.round(outstandingTotal),
    overdueCount,
    overdueAmount: Math.round(overdueAmount),
    collectionTrend,
  };
}

export type NoticeItem = { id: string; title: string; priority: string; publishDate: string };

async function getNoticesSection(schoolId: string, today: Date): Promise<NoticeItem[]> {
  const notices = await prisma.notice.findMany({
    where: {
      schoolId,
      priority: { in: ["HIGH", "URGENT"] },
      publishDate: { lte: today },
      OR: [{ expiryDate: null }, { expiryDate: { gte: today } }],
    },
    orderBy: [{ priority: "desc" }, { publishDate: "desc" }],
    take: 5,
  });
  return notices.map((n) => ({
    id: n.id,
    title: n.title,
    priority: n.priority,
    publishDate: n.publishDate.toLocaleDateString("en-IN"),
  }));
}

export type ExecutiveDashboardData = {
  students: Awaited<ReturnType<typeof getStudentsSection>>;
  teachers: Awaited<ReturnType<typeof getTeachersSection>>;
  academics: Awaited<ReturnType<typeof getAcademicsSection>>;
  finance: Awaited<ReturnType<typeof getFinanceSection>>;
  notices: NoticeItem[];
};

export async function getExecutiveDashboardData(schoolId: string): Promise<ExecutiveDashboardData> {
  const today = startOfToday();
  const academicYear = await resolveCurrentAcademicYear(schoolId);

  const [students, teachers, academics, finance, notices] = await Promise.all([
    getStudentsSection(schoolId, today),
    getTeachersSection(schoolId, academicYear?.id ?? null),
    getAcademicsSection(schoolId, academicYear?.id ?? null),
    getFinanceSection(schoolId, today),
    getNoticesSection(schoolId, today),
  ]);

  return { students, teachers, academics, finance, notices };
}
