/**
 * Demo data for the principal's toolkit:
 * - a month of school calendar events (one staff-only, one for a few classes);
 * - a past parent–teacher meeting (who came, teachers' notes) and an upcoming
 *   one that families are booking;
 * - a conduct log: merits and concerns, one student with repeated concerns
 *   (raises a behaviour alert), one serious open concern, one confidential
 *   counselling note, several entries shared with parents;
 * - last week's lesson plans (mostly approved) and this week's (some waiting
 *   for review, one sent back);
 * - classroom observations over the term, most shared, some answered;
 * - CBSE co-scholastic areas graded on the latest completed exam;
 * - a teacher on leave today with half their periods covered, so
 *   Substitutions shows both covered and uncovered periods;
 * - certificate and concession requests from parents waiting in Approvals;
 * - next academic year created (not current) so Year-end promotion can be tried.
 *
 * Used by the full demo seed and, on its own, to top up an already-seeded
 * Demo School:  npm run db:seed:principal
 *
 * Safe to re-run: each part only runs while its data is missing. Demo School
 * only; never run this against a real school.
 */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { DEFAULT_CO_SCHOLASTIC_AREAS } from "../src/lib/co-scholastic";
import { defaultPoints } from "../src/lib/conduct";
import { OBSERVATION_CRITERIA, overallRating } from "../src/lib/observations";
import { slotTimes } from "../src/lib/ptm";
import { schoolToday, weekStartOf } from "../src/lib/school-day";

type Db = Prisma.TransactionClient | PrismaClient;

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261016);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const chance = (p: number) => rand() < p;
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

const TODAY = schoolToday();
const day = (offset: number) => new Date(TODAY.getTime() + offset * 86_400_000);
const name = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

export type PrincipalSeedResult = {
  events: number;
  ptmSessions: number;
  ptmBookings: number;
  conduct: number;
  lessonPlans: number;
  observations: number;
  coScholasticGrades: number;
  substitutions: number;
  requests: number;
  nextYear: number;
};

export async function seedPrincipalToolkit(db: Db, schoolId: string): Promise<PrincipalSeedResult> {
  const result: PrincipalSeedResult = { events: 0, ptmSessions: 0, ptmBookings: 0, conduct: 0, lessonPlans: 0, observations: 0, coScholasticGrades: 0, substitutions: 0, requests: 0, nextYear: 0 };
  const leaders = await db.user.findMany({
    where: { schoolId, isActive: true, role: { in: ["PRINCIPAL", "ACADEMIC_COORDINATOR", "SCHOOL_ADMIN"] } },
    select: { id: true, role: true, email: true, staff: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "asc" },
  });
  const principal = leaders.find((l) => l.role === "PRINCIPAL") ?? leaders[0];
  const coordinator = leaders.find((l) => l.role === "ACADEMIC_COORDINATOR") ?? principal;
  if (!principal) return result;
  const who = (u: Leader) => (u.staff ? name(u.staff) : u.email);

  result.events = await seedEvents(db, schoolId, principal.id);
  Object.assign(result, await seedPtm(db, schoolId, principal.id));
  result.conduct = await seedConduct(db, schoolId, principal, who);
  result.lessonPlans = await seedLessonPlans(db, schoolId, coordinator, who);
  result.observations = await seedObservations(db, schoolId, [principal, coordinator], who);
  result.coScholasticGrades = await seedCoScholastic(db, schoolId, principal.id);
  result.substitutions = await seedCover(db, schoolId, principal.id);
  result.requests = await seedRequests(db, schoolId);
  result.nextYear = await seedNextYear(db, schoolId);
  return result;
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

async function seedEvents(db: Db, schoolId: string, createdById: string) {
  if ((await db.schoolEvent.count({ where: { schoolId } })) > 0) return 0;
  // Events fall on school days: anything landing on a weekly off-day moves to the next working day.
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } });
  const working = new Set(school?.workingDays ?? [1, 2, 3, 4, 5, 6]);
  const on = (offset: number) => {
    let d = day(offset);
    while (!working.has(d.getUTCDay())) d = new Date(d.getTime() + 86_400_000);
    return d;
  };
  const classes = await db.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" }, select: { id: true } });
  const senior = classes.slice(-2).map((c) => c.id);
  const rows: Prisma.SchoolEventCreateManyInput[] = [
    { title: "Inter-house quiz finals", type: "COMPETITION", startDate: on(2), endDate: on(2), startTime: "11:00", endTime: "12:30", location: "Assembly hall", description: "Houses send four students each. Audience: Classes 4 and up." },
    { title: "Staff meeting: Term 2 planning", type: "MEETING", audience: "STAFF", startDate: on(3), endDate: on(3), startTime: "14:30", endTime: "15:30", location: "Staff room" },
    { title: "Annual Sports Day", type: "SPORTS", startDate: on(9), endDate: on(9), startTime: "08:00", endTime: "13:00", location: "School ground", description: "Children come in house T-shirts with water bottles. Parents are welcome from 9 am." },
    { title: "Science exhibition", type: "GENERAL", startDate: on(14), endDate: on(15), startTime: "10:00", endTime: "14:00", location: "Labs block", description: "Projects by Classes 6 and up. Families can visit both days." },
    { title: "Field trip: Science Centre", type: "TRIP", audience: "FAMILIES", classIds: senior, startDate: on(18), endDate: on(18), startTime: "08:30", endTime: "15:00", description: "Signed consent form and ₹250 to the class teacher by Friday. Packed lunch." },
    { title: "Diwali celebration", type: "CELEBRATION", startDate: on(21), endDate: on(21), startTime: "10:00", endTime: "12:00", description: "Rangoli, diya painting and a short assembly. Ethnic wear allowed." },
    { title: "Annual day rehearsals", type: "CULTURAL", startDate: on(25), endDate: on(29), description: "Students in the annual day programme stay till 3:30 pm." },
    { title: "Book fair", type: "GENERAL", startDate: on(-4), endDate: on(-3), location: "Library" },
  ].map((e) => ({ schoolId, createdById, audience: "EVERYONE", classIds: [], ...e }) as Prisma.SchoolEventCreateManyInput);
  await db.schoolEvent.createMany({ data: rows });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Parent–teacher meetings
// ---------------------------------------------------------------------------

const PARENT_NOTES = ["Maths homework is taking very long", "How can she improve in Hindi?", "He's been anxious about exams", "Friendship issues in class", "Reading at home: what level?", null, null, null];
const TEACHER_NOTES = [
  "Doing well overall. Needs to practise tables daily; 10 minutes at home will help.",
  "Participates actively. Handwriting needs attention. Shared practice sheets.",
  "Bright but distracted after lunch. Agreed to check the homework diary every evening.",
  "Good improvement since the unit test. Encourage reading 20 minutes a day.",
  "Quiet in class; parents will encourage her to ask doubts. Will check in again in two weeks.",
];

async function seedPtm(db: Db, schoolId: string, createdById: string) {
  if ((await db.ptmSession.count({ where: { schoolId } })) > 0) return { ptmSessions: 0, ptmBookings: 0 };
  const sections = await db.section.findMany({ where: { schoolId, classTeacherId: { not: null } }, include: { students: { where: { status: "ACTIVE" }, select: { id: true } } } });
  const guardianUserOf = new Map(
    (await db.studentGuardian.findMany({ where: { student: { schoolId } }, select: { studentId: true, guardian: { select: { userId: true } } } })).map((g) => [g.studentId, g.guardian.userId])
  );

  const past = await db.ptmSession.create({
    data: { schoolId, title: "Term 1 PTM", date: day(-20), startTime: "09:00", endTime: "12:00", slotMinutes: 10, instructions: "Please bring the Unit Test 1 answer sheets.", bookingOpen: false, createdById },
  });
  const next = await db.ptmSession.create({
    data: { schoolId, title: "Mid-term PTM", date: day(6), startTime: "09:00", endTime: "12:00", slotMinutes: 10, instructions: "Collect the mid-term report card from the class teacher. Enter by Gate 2.", createdById },
  });

  const rows: Prisma.PtmBookingCreateManyInput[] = [];
  for (const s of sections) {
    const slots = slotTimes("09:00", "12:00", 10);
    s.students.forEach((st, i) => {
      if (i >= slots.length) return;
      // Past: most families came. Next: about half have booked so far.
      if (chance(0.85)) {
        const came = chance(0.85);
        rows.push({ schoolId, sessionId: past.id, studentId: st.id, staffId: s.classTeacherId!, slotTime: slots[i], bookedById: guardianUserOf.get(st.id) ?? null, status: came ? "ATTENDED" : "NO_SHOW", parentNote: pick(PARENT_NOTES), teacherNote: came && chance(0.7) ? pick(TEACHER_NOTES) : null });
      }
      if (chance(0.5)) rows.push({ schoolId, sessionId: next.id, studentId: st.id, staffId: s.classTeacherId!, slotTime: slots[i], bookedById: guardianUserOf.get(st.id) ?? null, parentNote: pick(PARENT_NOTES) });
    });
  }
  await db.ptmBooking.createMany({ data: rows, skipDuplicates: true });
  return { ptmSessions: 2, ptmBookings: rows.length };
}

// ---------------------------------------------------------------------------
// Conduct
// ---------------------------------------------------------------------------

type Leader = { id: string; email: string; staff: { firstName: string; lastName: string } | null };

const CONCERNS: [string, string, "LOW" | "MEDIUM" | "HIGH", string][] = [
  ["HOMEWORK", "Homework not done for the third day", "LOW", "Reminded; note sent in the diary."],
  ["PUNCTUALITY", "Late to school after break", "LOW", "Spoke to the student."],
  ["DISCIPLINE", "Disrupting the class repeatedly", "MEDIUM", "Moved seat; will call parents if it continues."],
  ["DEVICE", "Phone found in bag during class", "MEDIUM", "Phone kept in the office; returned to the parent."],
  ["UNIFORM", "Not in proper uniform", "LOW", "Reminded."],
  ["BULLYING", "Teasing a younger student at the bus stop", "MEDIUM", "Both students counselled; parents informed."],
];
const MERITS: [string, string][] = [
  ["ACHIEVEMENT", "First place in the district drawing competition"],
  ["HELPFULNESS", "Helped a new classmate settle in"],
  ["LEADERSHIP", "Led the class assembly confidently"],
  ["IMPROVEMENT", "Big improvement in Maths since the unit test"],
  ["SPORTS", "Selected for the inter-school football team"],
  ["HELPFULNESS", "Returned a lost wallet to the office"],
];

async function seedConduct(db: Db, schoolId: string, principal: Leader, who: (u: Leader) => string) {
  if ((await db.conductRecord.count({ where: { schoolId } })) > 0) return 0;
  const students = await db.student.findMany({
    where: { schoolId, status: "ACTIVE" },
    select: { id: true, guardians: { select: { guardian: { select: { userId: true, user: { select: { email: true } } } } } }, section: { select: { classTeacher: { select: { userId: true, firstName: true, lastName: true } } } } },
    orderBy: { admissionNumber: "asc" },
  });
  if (students.length < 6) return 0;
  // The demo parent logins should see something shared with them.
  const demoFamily = students.filter((s) => s.guardians.some((g) => g.guardian.user?.email?.startsWith("demo.parent") || g.guardian.user?.email?.startsWith("parent1@")));
  const reporter = (s: (typeof students)[number]) => (s.section.classTeacher ? { id: s.section.classTeacher.userId, name: name(s.section.classTeacher) } : { id: principal.id, name: who(principal) });

  const rows: Prisma.ConductRecordCreateManyInput[] = [];
  const add = (s: (typeof students)[number], r: Partial<Prisma.ConductRecordCreateManyInput> & { kind: "CONCERN" | "MERIT"; category: string; title: string }) => {
    const rep = reporter(s);
    const severity = r.severity ?? "LOW";
    const resolved = r.status === "RESOLVED" || r.kind === "MERIT";
    rows.push({
      id: randomUUID(),
      schoolId,
      studentId: s.id,
      severity,
      occurredOn: day(-randInt(1, 28)),
      points: defaultPoints(r.kind, severity as "LOW" | "MEDIUM" | "HIGH"),
      reportedById: rep.id,
      reportedByName: rep.name,
      status: resolved ? "RESOLVED" : "OPEN",
      resolvedAt: resolved ? day(-1) : null,
      ...r,
    });
  };

  // One student with repeated concerns this month: shows up as a behaviour alert.
  const repeat = students[3];
  for (const [i, c] of [CONCERNS[0], CONCERNS[2], CONCERNS[3]].entries()) add(repeat, { kind: "CONCERN", category: c[0], title: c[1], severity: c[2], actionTaken: c[3], occurredOn: day(-(i * 6 + 2)), followUpOn: i === 2 ? day(1) : null });
  // A serious concern still open, with a follow-up due.
  add(students[7], { kind: "CONCERN", category: "BULLYING", title: "Fight during lunch break, minor injury to a classmate", severity: "HIGH", occurredOn: day(-2), actionTaken: "Both families called in. First aid given.", followUpOn: day(0) });
  // A confidential counselling note (leadership only).
  add(students[11], { kind: "CONCERN", category: "WELLBEING", title: "Withdrawn and tearful; family situation at home", severity: "MEDIUM", confidential: true, occurredOn: day(-5), actionTaken: "Referred to the school counsellor; weekly check-ins.", reportedById: principal.id, reportedByName: who(principal) });
  // A mix of everyday concerns (some resolved) and merits.
  for (let i = 0; i < 12; i++) {
    const s = students[(i * 7 + 13) % students.length];
    const c = pick(CONCERNS);
    add(s, { kind: "CONCERN", category: c[0], title: c[1], severity: c[2], actionTaken: c[3], status: chance(0.6) ? "RESOLVED" : "OPEN", resolutionNote: "Spoke with the student and parents; behaviour improved." });
  }
  for (let i = 0; i < 14; i++) {
    const s = students[(i * 5 + 2) % students.length];
    const m = pick(MERITS);
    add(s, { kind: "MERIT", category: m[0], title: m[1], shareWithParent: chance(0.6) });
  }
  for (const s of demoFamily.slice(0, 2)) {
    add(s, { kind: "MERIT", category: "ACHIEVEMENT", title: "Star of the week for neat, complete homework", shareWithParent: true, occurredOn: day(-1) });
    add(s, { kind: "CONCERN", category: "HOMEWORK", title: "Science notebook not completed", shareWithParent: true, actionTaken: "Please check the notebook this weekend.", occurredOn: day(-3) });
  }
  await db.conductRecord.createMany({ data: rows });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Lesson plans
// ---------------------------------------------------------------------------

const TOPIC_BANK: Record<string, string[]> = {
  default: ["Revision of the last chapter and a short quiz", "New chapter introduction with examples", "Practice exercises and doubt clearing", "Group activity and presentation"],
  Mathematics: ["Fractions: like and unlike fractions, adding fractions", "Decimals on the number line", "Perimeter and area of rectangles", "Word problems on multiplication"],
  English: ["Reading comprehension: 'The Lost Child'", "Grammar: tenses (simple past vs present perfect)", "Letter writing: informal letters", "Poem recitation and meaning"],
  Science: ["Plants: parts and their functions", "States of matter with simple experiments", "Food and nutrition: balanced diet", "Light and shadows activity"],
  Hindi: ["पाठ 5: वाचन और प्रश्न-उत्तर", "व्याकरण: संज्ञा और सर्वनाम", "अनुच्छेद लेखन", "कविता पाठ"],
};

async function seedLessonPlans(db: Db, schoolId: string, reviewer: Leader, who: (u: Leader) => string) {
  if ((await db.lessonPlan.count({ where: { schoolId } })) > 0) return 0;
  const year = await db.academicYear.findFirst({ where: { schoolId, isActive: true }, select: { id: true } });
  if (!year) return 0;
  const pairs = await db.timetableSlot.findMany({ where: { schoolId, academicYearId: year.id }, select: { staffId: true, sectionId: true, subjectId: true, subject: { select: { name: true } } }, distinct: ["staffId", "sectionId", "subjectId"] });
  const thisWeek = weekStartOf(TODAY);
  const lastWeek = new Date(thisWeek.getTime() - 7 * 86_400_000);
  const teachers = [...new Set(pairs.map((p) => p.staffId))];
  const lagging = new Set(teachers.slice(0, 2)); // a couple of teachers haven't planned this week yet

  const rows: Prisma.LessonPlanCreateManyInput[] = [];
  for (const p of pairs) {
    const bank = TOPIC_BANK[p.subject.name] ?? TOPIC_BANK.default;
    const content = () => ({ topics: pick(bank), objectives: "Students can explain the idea in their own words and solve two practice questions.", activities: "Board explanation, pair work, worksheet.", resources: "Textbook, worksheet", assessment: "Exit question at the end of the period; textbook exercise as homework." });
    rows.push({ schoolId, staffId: p.staffId, sectionId: p.sectionId, subjectId: p.subjectId, weekStart: lastWeek, ...content(), status: chance(0.9) ? "APPROVED" : "SUBMITTED", submittedAt: new Date(lastWeek.getTime() - 86_400_000), reviewedById: reviewer.id, reviewedByName: who(reviewer), reviewedAt: lastWeek });
    if (lagging.has(p.staffId) || chance(0.25)) continue;
    const status = chance(0.08) ? "CHANGES_REQUESTED" : chance(0.15) ? "DRAFT" : chance(0.5) ? "APPROVED" : "SUBMITTED";
    rows.push({
      schoolId,
      staffId: p.staffId,
      sectionId: p.sectionId,
      subjectId: p.subjectId,
      weekStart: thisWeek,
      ...content(),
      status,
      submittedAt: status === "DRAFT" ? null : new Date(thisWeek.getTime() - 86_400_000),
      ...(status === "APPROVED" || status === "CHANGES_REQUESTED" ? { reviewedById: reviewer.id, reviewedByName: who(reviewer), reviewedAt: thisWeek } : {}),
      reviewComment: status === "CHANGES_REQUESTED" ? "Please add how you'll check understanding, and split the chapter across two days." : null,
    });
  }
  // Last week's still-SUBMITTED rows shouldn't carry a review.
  for (const r of rows) if (r.status === "SUBMITTED") Object.assign(r, { reviewedById: null, reviewedByName: null, reviewedAt: null });
  await db.lessonPlan.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------

const STRENGTHS = ["Clear explanation with good real-life examples.", "Warm classroom; students were comfortable asking questions.", "Well-paced lesson with a clear objective on the board.", "Good use of group work; every student participated."];
const NEXT_STEPS = ["Check understanding of quieter students, not only those who raise hands.", "Leave five minutes for a recap at the end.", "Give the back benches more turns in discussion.", "Use the smart board video to introduce the topic."];

async function seedObservations(db: Db, schoolId: string, observers: Leader[], who: (u: Leader) => string) {
  if ((await db.classObservation.count({ where: { schoolId } })) > 0) return 0;
  const teachers = await db.staff.findMany({
    where: { schoolId, user: { role: "TEACHER" } },
    select: { id: true, timetableSlots: { take: 1, select: { subject: { select: { name: true } }, section: { select: { name: true, class: { select: { name: true } } } } } } },
    orderBy: { employeeId: "asc" },
  });
  const rows: Prisma.ClassObservationCreateManyInput[] = [];
  // Most teachers observed this term; the last few never, so "due for a visit" has names.
  teachers.slice(0, Math.max(0, teachers.length - 3)).forEach((t, i) => {
    const obs = observers[i % observers.length];
    const base = randInt(2, 4);
    const ratings = Object.fromEntries(OBSERVATION_CRITERIA.map((c) => [c.key, Math.max(1, Math.min(4, base + randInt(-1, 1)))]));
    const shared = i % 5 !== 0;
    const slot = t.timetableSlots[0];
    rows.push({
      schoolId,
      staffId: t.id,
      observerId: obs.id,
      observerName: who(obs),
      observedOn: day(-randInt(5, 80)),
      classLabel: slot ? `${slot.section.class.name}-${slot.section.name}` : null,
      subjectName: slot?.subject.name ?? null,
      ratings,
      overall: overallRating(ratings),
      strengths: pick(STRENGTHS),
      improvements: pick(NEXT_STEPS),
      sharedAt: shared ? day(-3) : null,
      acknowledgedAt: shared && chance(0.5) ? day(-2) : null,
      teacherComment: shared && chance(0.4) ? "Thank you. I'll try the recap and wider questioning next week." : null,
    });
  });
  await db.classObservation.createMany({ data: rows });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Co-scholastic grades
// ---------------------------------------------------------------------------

async function seedCoScholastic(db: Db, schoolId: string, updatedById: string) {
  if ((await db.coScholasticArea.count({ where: { schoolId } })) === 0) {
    await db.coScholasticArea.createMany({ data: DEFAULT_CO_SCHOLASTIC_AREAS.map((n, i) => ({ schoolId, name: n, order: i })) });
  }
  if ((await db.coScholasticGrade.count({ where: { schoolId } })) > 0) return 0;
  const exam = await db.exam.findFirst({ where: { schoolId, status: "COMPLETED" }, orderBy: { endDate: "desc" }, select: { id: true } });
  if (!exam) return 0;
  const [areas, students] = await Promise.all([
    db.coScholasticArea.findMany({ where: { schoolId, isActive: true }, select: { id: true } }),
    db.student.findMany({ where: { schoolId, status: "ACTIVE" }, select: { id: true } }),
  ]);
  const grades = ["A", "A", "B", "B", "B", "C", "C", "D"];
  const rows = students.flatMap((s) => areas.map((a) => ({ schoolId, examId: exam.id, studentId: s.id, areaId: a.id, grade: pick(grades), updatedById })));
  await db.coScholasticGrade.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Cover for an absent teacher (today)
// ---------------------------------------------------------------------------

async function seedCover(db: Db, schoolId: string, createdById: string) {
  if ((await db.substitution.count({ where: { schoolId } })) > 0) return 0;
  const year = await db.academicYear.findFirst({ where: { schoolId, isActive: true }, select: { id: true } });
  const leaveType = await db.leaveType.findFirst({ where: { schoolId, isActive: true }, orderBy: { name: "asc" } });
  if (!year || !leaveType) return 0;
  const dow = TODAY.getUTCDay();
  const today = await db.timetableSlot.findMany({ where: { schoolId, academicYearId: year.id, dayOfWeek: dow, period: { isBreak: false } }, select: { id: true, staffId: true, periodId: true, subjectId: true } });
  if (today.length === 0) return 0; // a weekend or holiday: nothing to cover

  // Someone already away today? Otherwise put the busiest teacher on approved leave.
  const away = await db.leaveRequest.findFirst({ where: { schoolId, status: "APPROVED", startDate: { lte: TODAY }, endDate: { gte: TODAY } }, select: { staffId: true } });
  const load = new Map<string, number>();
  for (const s of today) load.set(s.staffId, (load.get(s.staffId) ?? 0) + 1);
  const absentId = away?.staffId ?? [...load.entries()].sort((a, b) => b[1] - a[1])[0][0];
  if (!away) {
    await db.leaveRequest.create({ data: { schoolId, staffId: absentId, leaveTypeId: leaveType.id, startDate: TODAY, endDate: TODAY, days: 1, reason: "Fever", status: "APPROVED", reviewedById: createdById, reviewedAt: day(-1) } });
  }

  // Cover about half of their periods with free teachers, leaving the rest for Auto-assign.
  const theirs = today.filter((s) => s.staffId === absentId);
  const busy = new Set(today.map((s) => `${s.staffId}:${s.periodId}`));
  const teachers = (await db.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE", id: { not: absentId }, user: { role: "TEACHER" } }, select: { id: true } })).map((t) => t.id);
  const rows: Prisma.SubstitutionCreateManyInput[] = [];
  theirs.forEach((slot, i) => {
    if (i % 2 === 1) return;
    const free = teachers.find((t) => !busy.has(`${t}:${slot.periodId}`));
    if (!free) return;
    busy.add(`${free}:${slot.periodId}`);
    rows.push({ schoolId, date: TODAY, slotId: slot.id, periodId: slot.periodId, absentStaffId: absentId, substituteStaffId: free, createdById });
  });
  await db.substitution.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Family requests waiting in Approvals
// ---------------------------------------------------------------------------

async function seedRequests(db: Db, schoolId: string) {
  if ((await db.certificateRequest.count({ where: { schoolId } })) + (await db.concessionRequest.count({ where: { schoolId } })) > 0) return 0;
  const links = await db.studentGuardian.findMany({
    where: { student: { schoolId, status: "ACTIVE" }, guardian: { userId: { not: null } } },
    select: { studentId: true, guardian: { select: { userId: true, firstName: true, lastName: true, user: { select: { email: true } } } } },
    take: 12,
  });
  const ordered = [...links].sort((a, b) => Number(!!b.guardian.user?.email?.startsWith("demo.parent")) - Number(!!a.guardian.user?.email?.startsWith("demo.parent")));
  if (ordered.length < 3) return 0;
  const by = (l: (typeof ordered)[number]) => ({ requestedById: l.guardian.userId!, requestedByName: name(l.guardian) });
  await db.certificateRequest.createMany({
    data: [
      { schoolId, studentId: ordered[0].studentId, type: "BONAFIDE", purpose: "Passport application", ...by(ordered[0]) },
      { schoolId, studentId: ordered[1].studentId, type: "TRANSFER", purpose: "Family relocating to Pune in December", ...by(ordered[1]) },
      { schoolId, studentId: ordered[2].studentId, type: "CHARACTER", purpose: "Scholarship application", ...by(ordered[2]), status: "REJECTED", reviewComment: "Please collect it in person; a signed copy is needed for this scholarship.", reviewedAt: day(-4) },
    ],
  });
  const concession = await db.feeConcession.findFirst({ where: { schoolId, isActive: true } });
  if (concession) {
    await db.concessionRequest.create({ data: { schoolId, studentId: ordered[0].studentId, concessionId: concession.id, reason: "Our second child joined Class 2 this year. Requesting the sibling concession.", ...by(ordered[0]) } });
  }
  return concession ? 4 : 3;
}

// ---------------------------------------------------------------------------
// The next academic year (not current), so Year-end promotion can be explored
// ---------------------------------------------------------------------------

async function seedNextYear(db: Db, schoolId: string) {
  const current = await db.academicYear.findFirst({ where: { schoolId, isActive: true } });
  if (!current) return 0;
  if (await db.academicYear.findFirst({ where: { schoolId, startDate: { gt: current.startDate } } })) return 0;
  const start = new Date(current.endDate.getTime() + 86_400_000);
  const end = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate() - 1));
  const label = `${start.getUTCFullYear()}-${end.getUTCFullYear()}`;
  await db.academicYear.create({ data: { schoolId, name: label, startDate: start, endDate: end, isActive: false } });
  return 1;
}
