/**
 * Demo data for the "Demo School" — fills every module so dashboards, reports,
 * alerts, the AI assistant, transport, library, labs, admissions, certificates,
 * payroll, the calendar, PTMs, conduct, lesson plans, observations and cover
 * all have something to show.
 *
 *   npm run db:seed:demo
 *
 * - Everything is created inside ONE transaction: it either all lands or none of it does.
 * - Re-running is safe: it detects the seed (staff DS-T01) and exits without changes.
 * - Dates are relative to "today", so the data always looks current.
 * - All seeded logins share one demo password. Never run this against a real school.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { runAlertScan } from "../src/lib/alerts/engine";
import { notifyUsers } from "../src/lib/notifications";
import { ensureDemoAccounts } from "../src/lib/demo-accounts";
import { seedLibraryAndLabs } from "./library-labs-seed";
import { seedOfficeData } from "./office-seed";
import { seedPrincipalToolkit } from "./principal-seed";

const prisma = new PrismaClient();
const DEMO_PASSWORD = "Demo@12345";
const EMAIL_DOMAIN = "demo-school.local";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
const rand = mulberry32(20260920);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const chance = (p: number) => rand() < p;
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const randn = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const weighted = <T>(items: readonly (readonly [T, number])[]): T => {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [item, w] of items) {
    if ((r -= w) < 0) return item;
  }
  return items[items.length - 1][0];
};
const id = () => randomUUID();

const nowDate = new Date();
const TODAY = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()));
const day = (offset: number) => new Date(TODAY.getTime() + offset * 86_400_000);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const phone = () => `9${randInt(100000000, 999999999)}`;

async function bulk<T>(insert: (rows: T[]) => Promise<unknown>, rows: T[], size = 800) {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

type Tx = Prisma.TransactionClient;

const SUBJECTS = [
  { name: "English", code: "ENG" },
  { name: "Mathematics", code: "MATH" },
  { name: "Science", code: "SCI" },
  { name: "Social Studies", code: "SST" },
  { name: "Hindi", code: "HIN" },
  { name: "Computer Science", code: "CS" },
] as const;

const BOY_NAMES = ["Aarav", "Vivaan", "Aditya", "Arnav", "Kabir", "Rohan", "Ishaan", "Reyansh", "Krish", "Dev", "Yash", "Atharv", "Shaurya", "Harsh", "Manav", "Nikhil", "Tejas", "Om", "Parth", "Sahil"];
const GIRL_NAMES = ["Ananya", "Diya", "Saanvi", "Aadhya", "Myra", "Kiara", "Ira", "Navya", "Riya", "Sara", "Anika", "Pihu", "Tara", "Meera", "Kavya", "Isha", "Prisha", "Trisha", "Zoya", "Nisha"];
const LAST_NAMES = ["Sharma", "Verma", "Patil", "Nair", "Reddy", "Khan", "Gupta", "Iyer", "Joshi", "Kulkarni", "Singh", "Mehta", "Shah", "Desai", "Pillai"];
const FATHER_NAMES = ["Rajesh", "Sunil", "Deepak", "Mahesh", "Kiran", "Anand", "Prakash", "Manoj", "Vinod", "Ashok"];
const MOTHER_NAMES = ["Sneha", "Anjali", "Pooja", "Sunita", "Kavita", "Rekha", "Shilpa", "Meena", "Nandini", "Swati"];

const TEACHER_DEFS: { first: string; last: string; gender: "MALE" | "FEMALE"; subject: number }[] = [
  { first: "Kavita", last: "Joshi", gender: "FEMALE", subject: 0 },
  { first: "Arjun", last: "Mehta", gender: "MALE", subject: 1 },
  { first: "Neha", last: "Sharma", gender: "FEMALE", subject: 1 },
  { first: "Vikram", last: "Singh", gender: "MALE", subject: 2 },
  { first: "Anita", last: "Desai", gender: "FEMALE", subject: 2 },
  { first: "Rohit", last: "Kulkarni", gender: "MALE", subject: 3 },
  { first: "Pooja", last: "Iyer", gender: "FEMALE", subject: 3 },
  { first: "Sanjay", last: "Gupta", gender: "MALE", subject: 4 },
  { first: "Ritu", last: "Malhotra", gender: "FEMALE", subject: 4 },
  { first: "Amit", last: "Bhatt", gender: "MALE", subject: 5 },
  { first: "Divya", last: "Menon", gender: "FEMALE", subject: 5 },
];

const OTHER_STAFF = [
  { key: "principal", first: "Meera", last: "Kapoor", role: "PRINCIPAL", designation: "Principal", dept: "Administration", gender: "FEMALE" },
  { key: "vp", first: "Rahul", last: "Verma", role: "VICE_PRINCIPAL", designation: "Vice Principal", dept: "Administration", gender: "MALE" },
  { key: "coordinator", first: "Sunita", last: "Rao", role: "ACADEMIC_COORDINATOR", designation: "Academic Coordinator", dept: "Academics", gender: "FEMALE" },
  { key: "hr", first: "Anil", last: "Mehta", role: "HR_ADMIN", designation: "HR Manager", dept: "Administration", gender: "MALE" },
  { key: "accountant", first: "Priya", last: "Nair", role: "ACCOUNTANT", designation: "Accountant", dept: "Accounts", gender: "FEMALE" },
  { key: "transport", first: "Suresh", last: "Patil", role: "TRANSPORT_MANAGER", designation: "Transport Manager", dept: "Transport", gender: "MALE" },
  { key: "driver1", first: "Ramesh", last: "Yadav", role: "DRIVER", designation: "Bus Driver", dept: "Transport", gender: "MALE" },
  { key: "driver2", first: "Mohan", last: "Singh", role: "DRIVER", designation: "Bus Driver", dept: "Transport", gender: "MALE" },
  { key: "driver3", first: "Iqbal", last: "Khan", role: "DRIVER", designation: "Van Driver", dept: "Transport", gender: "MALE" },
  { key: "librarian", first: "Lata", last: "Deshmukh", role: "LIBRARIAN", designation: "Librarian", dept: "Academics", gender: "FEMALE" },
  { key: "labAssistant", first: "Manish", last: "Pawar", role: "LAB_ASSISTANT", designation: "Lab Assistant", dept: "Academics", gender: "MALE" },
] as const;

// ---------------------------------------------------------------------------
// Main seed
// ---------------------------------------------------------------------------

async function seed(tx: Tx, passwordHash: string) {
  const school = await tx.school.findUniqueOrThrow({ where: { slug: "demo-school" } });
  const schoolId = school.id;
  const year = await tx.academicYear.findFirstOrThrow({ where: { schoolId }, orderBy: { startDate: "desc" } });
  const academicYearId = year.id;

  const demoAdminUser = await tx.user.findFirstOrThrow({ where: { schoolId, role: "SCHOOL_ADMIN" } });
  const demoTeacherStaff = await tx.staff.findFirstOrThrow({ where: { schoolId, employeeId: "DEMO-TCH" } });
  const demoTeacherUser = await tx.user.findFirstOrThrow({ where: { id: demoTeacherStaff.userId } });
  const demoStudent = await tx.student.findFirstOrThrow({ where: { schoolId, admissionNumber: "DEMO-STU" } });
  const demoParentUser = await tx.user.findFirstOrThrow({ where: { schoolId, role: "PARENT" } });

  // --- Departments, houses, rooms ------------------------------------------
  const deptNames = ["Academics", "Administration", "Accounts", "Transport"];
  const deptId: Record<string, string> = {};
  await tx.department.createMany({ data: deptNames.map((name) => ({ id: (deptId[name] = id()), schoolId, name })) });
  await tx.house.createMany({
    data: [
      { schoolId, name: "Red House", color: "#dc2626" },
      { schoolId, name: "Blue House", color: "#2563eb" },
      { schoolId, name: "Green House", color: "#16a34a" },
      { schoolId, name: "Yellow House", color: "#ca8a04" },
    ],
  });
  const houses = await tx.house.findMany({ where: { schoolId } });
  await tx.room.createMany({
    data: Array.from({ length: 10 }, (_, i) => ({ schoolId, name: `Room ${101 + i}`, capacity: 30 })),
  });

  // --- Classes, sections, subjects ------------------------------------------
  const class1 = await tx.schoolClass.findFirstOrThrow({ where: { schoolId, name: "Class 1" } });
  const sectionA1 = await tx.section.findFirstOrThrow({ where: { schoolId, classId: class1.id, name: "A" } });
  const classIds: string[] = [class1.id];
  for (let n = 2; n <= 5; n++) {
    const c = await tx.schoolClass.create({ data: { schoolId, name: `Class ${n}`, order: n - 1 } });
    classIds.push(c.id);
  }
  type SectionInfo = { id: string; classIdx: number; classId: string; name: string; label: string; classTeacherStaffId: string | null };
  const sections: SectionInfo[] = [];
  for (let c = 0; c < 5; c++) {
    for (const name of ["A", "B"]) {
      if (c === 0 && name === "A") {
        sections.push({ id: sectionA1.id, classIdx: 0, classId: classIds[0], name, label: "Class 1 A", classTeacherStaffId: demoTeacherStaff.id });
      } else {
        sections.push({ id: id(), classIdx: c, classId: classIds[c], name, label: `Class ${c + 1} ${name}`, classTeacherStaffId: null });
      }
    }
  }

  const subjectIds = SUBJECTS.map(() => id());
  await tx.subject.createMany({
    data: SUBJECTS.map((s, i) => ({ id: subjectIds[i], schoolId, name: s.name, code: s.code, departmentId: deptId.Academics })),
  });

  // --- Staff & logins --------------------------------------------------------
  const userRows: Prisma.UserCreateManyInput[] = [];
  const staffRows: Prisma.StaffCreateManyInput[] = [];
  const staffSubjectRows: Prisma.StaffSubjectCreateManyInput[] = [];
  type StaffRef = { staffId: string; userId: string; name: string };
  const addStaff = (
    empId: string, first: string, last: string, role: Prisma.UserCreateManyInput["role"],
    designation: string, dept: string, gender: "MALE" | "FEMALE"
  ): StaffRef => {
    const userId = id();
    const staffId = id();
    const email = `${first}.${last}@${EMAIL_DOMAIN}`.toLowerCase();
    userRows.push({ id: userId, schoolId, email, passwordHash, role, phone: phone(), mustChangePassword: false });
    staffRows.push({
      id: staffId, schoolId, userId, employeeId: empId, firstName: first, lastName: last, gender, designation,
      departmentId: deptId[dept], phone: phone(), email, joiningDate: day(-randInt(200, 2500)),
    });
    return { staffId, userId, name: `${first} ${last}` };
  };

  const subjectTeachers: StaffRef[][] = SUBJECTS.map(() => []);
  subjectTeachers[0].push({ staffId: demoTeacherStaff.id, userId: demoTeacherUser.id, name: "Demo Teacher" });
  staffSubjectRows.push({ staffId: demoTeacherStaff.id, subjectId: subjectIds[0] });
  const newTeachers: StaffRef[] = [];
  TEACHER_DEFS.forEach((t, i) => {
    const ref = addStaff(`DS-T${String(i + 1).padStart(2, "0")}`, t.first, t.last, "TEACHER", `${SUBJECTS[t.subject].name} Teacher`, "Academics", t.gender);
    subjectTeachers[t.subject].push(ref);
    newTeachers.push(ref);
    staffSubjectRows.push({ staffId: ref.staffId, subjectId: subjectIds[t.subject] });
  });
  const others: Record<string, StaffRef> = {};
  OTHER_STAFF.forEach((s, i) => {
    others[s.key] = addStaff(`DS-${s.role.slice(0, 3)}${i + 1}`, s.first, s.last, s.role, s.designation, s.dept, s.gender);
  });

  // Class teachers: one distinct teacher per remaining section.
  sections.filter((s) => !s.classTeacherStaffId).forEach((s, i) => (s.classTeacherStaffId = newTeachers[i].staffId));
  const staffToUser = new Map<string, string>([[demoTeacherStaff.id, demoTeacherUser.id], ...[...newTeachers, ...Object.values(others)].map((r) => [r.staffId, r.userId] as [string, string])]);

  await bulk((data) => tx.user.createMany({ data }), userRows);
  await bulk((data) => tx.staff.createMany({ data }), staffRows);
  await bulk((data) => tx.staffSubject.createMany({ data }), staffSubjectRows);
  await bulk((data) => tx.section.createMany({ data }), sections.filter((s) => s.id !== sectionA1.id).map((s) => ({ id: s.id, schoolId, classId: s.classId, name: s.name, classTeacherId: s.classTeacherStaffId })));
  const classTeacherUser = (s: SectionInfo) => staffToUser.get(s.classTeacherStaffId!)!;

  const principalUserId = others.principal.userId;
  const accountantUserId = others.accountant.userId;
  const coordinatorUserId = others.coordinator.userId;

  // --- Students & guardians --------------------------------------------------
  type StudentInfo = { id: string; userId: string | null; guardianId: string | null; classIdx: number; sectionIdx: number; ability: number; name: string; admission: string; sectionId: string; classId: string; global: number };
  const students: StudentInfo[] = [];
  const studentRows: Prisma.StudentCreateManyInput[] = [];
  const guardianRows: Prisma.GuardianCreateManyInput[] = [];
  const linkRows: Prisma.StudentGuardianCreateManyInput[] = [];
  const extraUserRows: Prisma.UserCreateManyInput[] = [];
  // Indices are counted among NEW students only (0-based) — the pre-existing
  // demo student is seeded separately and must never shift this numbering,
  // otherwise a login like "parent1@" could silently map to no one.
  const parentLoginIdx = new Set([0, 16, 33, 50, 66, 82]);
  const studentLoginIdx = new Set([8, 40, 75]);
  let seq = 1;
  let global = 0;
  let newIdx = 0;
  let parentLoginCount = 0;
  let studentLoginCount = 0;

  students.push({ id: demoStudent.id, userId: demoStudent.userId, guardianId: null, classIdx: 0, sectionIdx: 0, ability: 70, name: "Demo Student", admission: "DEMO-STU", sectionId: sectionA1.id, classId: class1.id, global: global++ });
  sections.forEach((sec, sIdx) => {
    const count = sIdx === 0 ? 9 : 10;
    for (let k = 0; k < count; k++) {
      const female = (k + sIdx) % 2 === 0;
      const first = female ? GIRL_NAMES[(global * 3 + k) % GIRL_NAMES.length] : BOY_NAMES[(global * 7 + k) % BOY_NAMES.length];
      const last = LAST_NAMES[(global * 5 + sIdx) % LAST_NAMES.length];
      const studentId = id();
      const guardianId = id();
      const admission = `DS-2026-${String(seq++).padStart(3, "0")}`;
      let userId: string | null = null;
      if (studentLoginIdx.has(newIdx)) {
        studentLoginCount++;
        userId = id();
        extraUserRows.push({ id: userId, schoolId, email: `student${studentLoginCount}@${EMAIL_DOMAIN}`, passwordHash, role: "STUDENT", mustChangePassword: false });
      }
      let guardianUserId: string | null = null;
      let parentEmail: string | null = null;
      if (parentLoginIdx.has(newIdx)) {
        parentLoginCount++;
        parentEmail = `parent${parentLoginCount}@${EMAIL_DOMAIN}`;
        guardianUserId = id();
        extraUserRows.push({ id: guardianUserId, schoolId, email: parentEmail, passwordHash, role: "PARENT", mustChangePassword: false });
      }
      const father = chance(0.5);
      studentRows.push({
        id: studentId, schoolId, userId, admissionNumber: admission, firstName: first, lastName: last,
        dob: new Date(Date.UTC(2020 - sec.classIdx - randInt(0, 1), randInt(0, 11), randInt(1, 28))),
        gender: female ? "FEMALE" : "MALE", classId: sec.classId, sectionId: sec.id, rollNumber: String(k + (sIdx === 0 ? 2 : 1)),
        houseId: houses[global % houses.length].id, admissionDate: day(-randInt(120, 900)),
        phone: phone(), address: `${randInt(1, 99)}, Lake View Colony, Pune`, bloodGroup: pick(["A+", "B+", "O+", "AB+", "O-"]),
        emergencyContactName: father ? pick(FATHER_NAMES) : pick(MOTHER_NAMES), emergencyContactPhone: phone(),
      });
      guardianRows.push({
        id: guardianId, schoolId, userId: guardianUserId, firstName: father ? pick(FATHER_NAMES) : pick(MOTHER_NAMES), lastName: last,
        relation: father ? "Father" : "Mother", phone: phone(), email: parentEmail,
        occupation: pick(["Engineer", "Doctor", "Business", "Teacher", "Accountant", "Consultant"]),
      });
      linkRows.push({ studentId, guardianId, isPrimary: true });
      students.push({ id: studentId, userId, guardianId, classIdx: sec.classIdx, sectionIdx: sIdx, ability: clamp(64 + randn() * 13, 32, 92), name: `${first} ${last}`, admission, sectionId: sec.id, classId: sec.classId, global: global++ });
      newIdx++;
    }
  });
  await bulk((data) => tx.user.createMany({ data }), extraUserRows);
  await bulk((data) => tx.student.createMany({ data }), studentRows);
  await bulk((data) => tx.guardian.createMany({ data }), guardianRows);
  await bulk((data) => tx.studentGuardian.createMany({ data }), linkRows);
  const parentUserByStudent = new Map<string, string>();
  guardianRows.forEach((g, i) => {
    if (g.userId) parentUserByStudent.set(studentRows[i].id!, g.userId);
  });
  parentUserByStudent.set(demoStudent.id, demoParentUser.id);
  const sectionOf = new Map(sections.map((s) => [s.id, s]));

  // --- Timetable --------------------------------------------------------------
  const existingPeriods = await tx.timetablePeriod.findMany({ where: { schoolId } });
  const maxOrder = Math.max(...existingPeriods.map((p) => p.order));
  await tx.timetablePeriod.createMany({
    data: [
      { schoolId, name: "Period 5", order: maxOrder + 1, startTime: "11:15", endTime: "12:00" },
      { schoolId, name: "Period 6", order: maxOrder + 2, startTime: "12:00", endTime: "12:45" },
    ],
  });
  const teachingPeriods = (await tx.timetablePeriod.findMany({ where: { schoolId, isBreak: false }, orderBy: { order: "asc" } })).slice(0, 6);
  const slotRows: Prisma.TimetableSlotCreateManyInput[] = [];
  for (let d = 1; d <= 6; d++) {
    teachingPeriods.forEach((period, p) => {
      const seen = new Map<number, number>();
      sections.forEach((sec, s) => {
        const k = (s + p + d) % SUBJECTS.length;
        const occurrence = seen.get(k) ?? 0;
        seen.set(k, occurrence + 1);
        slotRows.push({
          schoolId, sectionId: sec.id, subjectId: subjectIds[k], staffId: subjectTeachers[k][occurrence].staffId,
          periodId: period.id, dayOfWeek: d, academicYearId,
        });
      });
    });
  }
  await bulk((data) => tx.timetableSlot.createMany({ data }), slotRows);

  // --- Holidays & attendance ---------------------------------------------------
  const holidays = [
    ["2026-08-15", "Independence Day"], ["2026-09-14", "Ganesh Chaturthi"], ["2026-10-02", "Gandhi Jayanti"],
    ["2026-11-08", "Diwali"], ["2026-12-25", "Christmas"], ["2027-01-26", "Republic Day"],
  ] as const;
  await tx.holiday.createMany({ data: holidays.map(([date, name]) => ({ schoolId, academicYearId, date: new Date(`${date}T00:00:00Z`), name })) });
  const holidaySet = new Set<string>(holidays.map(([d]) => d));
  const schoolDays: Date[] = [];
  for (let o = -44; o <= 0; o++) {
    const d = day(o);
    if (d.getUTCDay() !== 0 && !holidaySet.has(iso(d))) schoolDays.push(d);
  }
  const chronic = new Set([students[17].id, students[42].id, students[73].id]);
  const streakStudent = students[28].id;
  const lastThreeDays = new Set(schoolDays.slice(-3).map(iso));
  const attendanceRows: Prisma.StudentAttendanceCreateManyInput[] = [];
  for (const d of schoolDays) {
    for (const st of students) {
      let status: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "LEAVE";
      if (st.id === streakStudent && lastThreeDays.has(iso(d))) status = "ABSENT";
      else if (chronic.has(st.id)) status = chance(0.6) ? "PRESENT" : "ABSENT";
      else status = weighted([["PRESENT", 91], ["ABSENT", 5], ["LATE", 2.5], ["HALF_DAY", 1], ["LEAVE", 0.5]] as const);
      attendanceRows.push({
        schoolId, studentId: st.id, sectionId: st.sectionId, date: d, status,
        remarks: status === "ABSENT" && chance(0.3) ? "Informed by parent: unwell" : null,
        markedById: classTeacherUser(sectionOf.get(st.sectionId)!),
      });
    }
  }
  await bulk((data) => tx.studentAttendance.createMany({ data, skipDuplicates: true }), attendanceRows, 1000);

  const staffAttendanceRows: Prisma.StaffAttendanceCreateManyInput[] = [];
  const attendanceStaff = [{ staffId: demoTeacherStaff.id }, ...newTeachers, others.principal, others.vp, others.coordinator, others.hr, others.accountant, others.transport];
  for (const d of schoolDays) {
    for (const s of attendanceStaff) {
      staffAttendanceRows.push({
        schoolId, staffId: s.staffId, date: d, markedById: demoAdminUser.id,
        status: weighted([["PRESENT", 94], ["ABSENT", 2], ["LATE", 2], ["LEAVE", 2]] as const),
      });
    }
  }
  await bulk((data) => tx.staffAttendance.createMany({ data, skipDuplicates: true }), staffAttendanceRows, 1000);

  // --- Leave ---------------------------------------------------------------------
  const leaveTypes = await tx.leaveType.findMany({ where: { schoolId } });
  const lt = (name: string) => leaveTypes.find((l) => l.name === name)!;
  const leaveStaff = [{ staffId: demoTeacherStaff.id }, ...newTeachers, others.principal, others.vp, others.coordinator, others.hr, others.accountant, others.transport];
  const leaveRequests: { staff: string; type: string; start: number; end: number; status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED"; reason: string }[] = [
    { staff: newTeachers[1].staffId, type: "Casual Leave", start: -1, end: 2, status: "APPROVED", reason: "Family function out of town" },
    { staff: newTeachers[4].staffId, type: "Sick Leave", start: 0, end: 1, status: "APPROVED", reason: "Viral fever, doctor's advice" },
    { staff: newTeachers[6].staffId, type: "Casual Leave", start: 6, end: 7, status: "PENDING", reason: "Sister's wedding" },
    { staff: newTeachers[8].staffId, type: "Earned Leave", start: 14, end: 18, status: "PENDING", reason: "Planned vacation" },
    { staff: demoTeacherStaff.id, type: "Sick Leave", start: 9, end: 9, status: "PENDING", reason: "Medical check-up" },
    { staff: newTeachers[2].staffId, type: "Casual Leave", start: -12, end: -11, status: "APPROVED", reason: "Personal work" },
    { staff: newTeachers[5].staffId, type: "Sick Leave", start: -20, end: -18, status: "APPROVED", reason: "Dengue recovery" },
    { staff: newTeachers[7].staffId, type: "Casual Leave", start: -8, end: -8, status: "REJECTED", reason: "Short notice trip during exams" },
    { staff: others.hr.staffId, type: "Earned Leave", start: -30, end: -26, status: "APPROVED", reason: "Annual holiday" },
    { staff: newTeachers[3].staffId, type: "Casual Leave", start: 20, end: 21, status: "CANCELLED", reason: "Plans changed" },
  ];
  const usedByStaffType = new Map<string, number>();
  const leaveRows: Prisma.LeaveRequestCreateManyInput[] = leaveRequests.map((l) => {
    const days = l.end - l.start + 1;
    if (l.status === "APPROVED") usedByStaffType.set(`${l.staff}:${l.type}`, (usedByStaffType.get(`${l.staff}:${l.type}`) ?? 0) + days);
    return {
      schoolId, staffId: l.staff, leaveTypeId: lt(l.type).id, startDate: day(l.start), endDate: day(l.end), days, reason: l.reason, status: l.status,
      reviewedById: l.status === "PENDING" ? null : demoAdminUser.id, reviewedAt: l.status === "PENDING" ? null : day(l.start - 2),
      reviewComment: l.status === "REJECTED" ? "Exams are in progress; please reschedule." : null,
    };
  });
  await tx.leaveRequest.createMany({ data: leaveRows });
  await tx.leaveBalance.createMany({
    data: leaveStaff.flatMap((s) =>
      leaveTypes.map((t) => ({
        schoolId, staffId: s.staffId, leaveTypeId: t.id, academicYearId, allocated: t.defaultAnnualQuota,
        used: Math.min(t.defaultAnnualQuota, (usedByStaffType.get(`${s.staffId}:${t.name}`) ?? 0) + randInt(0, 3)),
      }))
    ),
  });

  // --- Fees ----------------------------------------------------------------------
  const [tuition, activity, transportCat] = await Promise.all(
    ["Tuition Fee", "Activity Fee", "Transport Fee"].map((name) => tx.feeCategory.create({ data: { schoolId, name, description: `${name} for the academic year` } }))
  );
  void transportCat;
  await tx.lateFeeRule.create({ data: { schoolId, name: "Standard late fee", gracePeriodDays: 7, valueType: "FLAT", value: 100 } });
  const siblingDiscount = await tx.feeConcession.create({ data: { schoolId, name: "Sibling Discount", type: "DISCOUNT", valueType: "PERCENTAGE", value: 10, description: "10% off tuition for a second child" } });
  const meritScholarship = await tx.feeConcession.create({ data: { schoolId, name: "Merit Scholarship", type: "SCHOLARSHIP", valueType: "FLAT", value: 2000, description: "Awarded for top rank in the previous year" } });

  const tuitionBase = [9000, 9500, 10000, 10500, 11000];
  const feeItemDefs = [
    { key: "T1", label: "Term 1", cat: tuition.id, due: -110, isTuition: true },
    { key: "ACT", label: "Annual", cat: activity.id, due: -100, isTuition: false },
    { key: "T2", label: "Term 2", cat: tuition.id, due: -15, isTuition: true },
    { key: "T3", label: "Term 3", cat: tuition.id, due: 75, isTuition: true },
  ];
  const structureItemId: Record<string, string> = {};
  for (let c = 0; c < 5; c++) {
    const structure = await tx.feeStructure.create({ data: { schoolId, academicYearId, classId: classIds[c], name: `Class ${c + 1} Fees ${year.name}` } });
    for (const def of feeItemDefs) {
      const item = await tx.feeStructureItem.create({
        data: { feeStructureId: structure.id, feeCategoryId: def.cat, installmentLabel: def.label, amount: def.isTuition ? tuitionBase[c] : 3000, dueDate: day(def.due) },
      });
      structureItemId[`${c}:${def.key}`] = item.id;
    }
  }

  const sibling = new Set([students[3].id, students[14].id, students[33].id, students[52].id, students[66].id, students[81].id, students[90].id]);
  const merit = new Set([students[8].id, students[47].id, students[77].id]);
  const waivedStudent = students[60].id;
  const feeItemRows: Prisma.StudentFeeItemCreateManyInput[] = [];
  const concessionRows: Prisma.StudentFeeItemConcessionCreateManyInput[] = [];
  const paymentPlans: { studentId: string; itemId: string; amount: number; dueOffset: number; label: string }[] = [];

  for (const st of students) {
    for (const def of feeItemDefs) {
      const base = def.isTuition ? tuitionBase[st.classIdx] : 3000;
      const itemId = id();
      let concession = 0;
      if (def.isTuition && sibling.has(st.id)) {
        concession = Math.round(base * 0.1);
        concessionRows.push({ schoolId, feeItemId: itemId, concessionId: siblingDiscount.id, amount: concession, grantedById: demoAdminUser.id, remarks: "Sibling studying in the school" });
      }
      if (def.key === "T1" && merit.has(st.id)) {
        concession += 2000;
        concessionRows.push({ schoolId, feeItemId: itemId, concessionId: meritScholarship.id, amount: 2000, grantedById: principalUserId, remarks: "Top rank last year" });
      }

      let lateFee = 0;
      let paid = 0;
      let status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE" | "WAIVED" = "PENDING";
      const outcome = def.key === "T1" ? weighted([["paid", 88], ["partial", 6], ["unpaid", 6]] as const)
        : def.key === "ACT" ? weighted([["paid", 90], ["partial", 0], ["unpaid", 10]] as const)
        : def.key === "T2" ? weighted([["paid", 45], ["partial", 15], ["unpaid", 40]] as const)
        : weighted([["paid", 10], ["partial", 0], ["unpaid", 90]] as const);

      if (def.key === "T1" && st.id === waivedStudent) {
        status = "WAIVED";
      } else {
        if (outcome === "unpaid" && def.due < 0 && chance(def.key === "T1" ? 1 : 0.5)) lateFee = 100;
        const payable = base - concession + lateFee;
        if (outcome === "paid") paid = payable;
        else if (outcome === "partial") paid = Math.round(payable / 2);
        status = paid >= payable ? "PAID" : paid > 0 ? "PARTIAL" : lateFee > 0 ? "OVERDUE" : "PENDING";
        if (paid > 0) paymentPlans.push({ studentId: st.id, itemId, amount: paid, dueOffset: def.due, label: def.label });
      }
      feeItemRows.push({
        id: itemId, schoolId, studentId: st.id, academicYearId, feeCategoryId: def.cat, sourceStructureItemId: structureItemId[`${st.classIdx}:${def.key}`],
        installmentLabel: def.label, amount: base, dueDate: day(def.due), concessionAmount: concession, lateFeeAmount: lateFee, paidAmount: paid, status,
        remarks: status === "WAIVED" ? "Fee waived by principal (financial hardship)" : null,
      });
    }
  }
  await bulk((data) => tx.studentFeeItem.createMany({ data }), feeItemRows);
  await bulk((data) => tx.studentFeeItemConcession.createMany({ data }), concessionRows);

  // Payments, allocations, receipts — dated around each item's due date, never in the future.
  const dated = paymentPlans
    .map((p) => ({ ...p, date: day(Math.min(0, p.dueOffset + randInt(-15, 20))) }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const paymentRows: Prisma.FeePaymentCreateManyInput[] = [];
  const allocationRows: Prisma.FeePaymentAllocationCreateManyInput[] = [];
  const receiptRows: Prisma.FeeReceiptCreateManyInput[] = [];
  dated.forEach((p, i) => {
    const paymentId = id();
    const mode = weighted([["UPI", 40], ["CASH", 25], ["ONLINE_GATEWAY", 15], ["BANK_TRANSFER", 10], ["CARD", 5], ["CHEQUE", 5]] as const);
    paymentRows.push({
      id: paymentId, schoolId, studentId: p.studentId, academicYearId, amount: p.amount, paymentDate: p.date, mode,
      referenceNumber: mode === "CASH" ? null : `TXN${randInt(100000000, 999999999)}`,
      gatewayProvider: mode === "ONLINE_GATEWAY" ? "Razorpay" : null, gatewayOrderId: mode === "ONLINE_GATEWAY" ? `order_${randInt(10 ** 9, 10 ** 10)}` : null,
      gatewayPaymentId: mode === "ONLINE_GATEWAY" ? `pay_${randInt(10 ** 9, 10 ** 10)}` : null,
      remarks: `${p.label} installment`, receivedById: accountantUserId,
    });
    allocationRows.push({ paymentId, feeItemId: p.itemId, amount: p.amount });
    receiptRows.push({ schoolId, paymentId, receiptNumber: `RCPT-${TODAY.getUTCFullYear()}-${String(i + 1).padStart(4, "0")}`, issuedAt: p.date });
  });
  await bulk((data) => tx.feePayment.createMany({ data }), paymentRows);
  await bulk((data) => tx.feePaymentAllocation.createMany({ data }), allocationRows);
  await bulk((data) => tx.feeReceipt.createMany({ data }), receiptRows);
  if (paymentRows.length >= 2) {
    await tx.feePayment.update({ where: { id: paymentRows[5].id! }, data: { status: "PARTIALLY_REFUNDED" } });
    await tx.feeRefund.createMany({
      data: [
        { schoolId, paymentId: paymentRows[5].id!, amount: 500, reason: "Duplicate activity fee charged", status: "COMPLETED", processedById: accountantUserId, processedAt: day(-40) },
        { schoolId, paymentId: paymentRows[paymentRows.length - 1].id!, amount: 1000, reason: "Student withdrew from transport add-on", status: "PENDING" },
      ],
    });
  }

  // --- Exams & marks -----------------------------------------------------------------
  const examDefs = [
    { name: "Unit Test 1", type: "Unit Test", start: -75, end: -70, status: "COMPLETED" as const, max: 50, pass: 18, mod: 0 },
    { name: "Mid-Term Exam", type: "Term Exam", start: -30, end: -24, status: "COMPLETED" as const, max: 100, pass: 35, mod: 1 },
    { name: "Unit Test 2", type: "Unit Test", start: 12, end: 16, status: "SCHEDULED" as const, max: 50, pass: 18, mod: 2 },
  ];
  const markRows: Prisma.ExamMarkCreateManyInput[] = [];
  const subjectBase = [2, -3, -2, 1, 3, 5];
  for (const def of examDefs) {
    const exam = await tx.exam.create({
      data: { schoolId, academicYearId, name: def.name, examType: def.type, startDate: day(def.start), endDate: day(def.end), status: def.status, createdById: coordinatorUserId },
    });
    for (let c = 0; c < 5; c++) {
      const examSubjectRows: Prisma.ExamSubjectCreateManyInput[] = SUBJECTS.map((_, k) => ({
        id: id(), schoolId, examId: exam.id, classId: classIds[c], subjectId: subjectIds[k], examDate: day(def.start + k), startTime: "09:00", endTime: def.max === 100 ? "12:00" : "10:30",
        maxMarks: def.max, passingMarks: def.pass,
      }));
      await tx.examSubject.createMany({ data: examSubjectRows });
      if (def.status !== "COMPLETED") continue;
      for (const st of students.filter((s) => s.classIdx === c)) {
        examSubjectRows.forEach((es, k) => {
          if (chance(0.01)) {
            markRows.push({ schoolId, examSubjectId: es.id!, studentId: st.id, isAbsent: true, marksObtained: null, enteredById: subjectTeachers[k][0].userId, enteredAt: day(def.end + 3) });
            return;
          }
          let pct = st.ability + subjectBase[k] + randn() * 8;
          if (c === 3 && k === 2) pct -= 27; // Class 4 Science: weak subject
          if (c === 2 && k === 1) pct += def.mod === 0 ? 12 : -9; // Class 3 Maths: sharp drop between exams
          pct = clamp(pct, 8, 99);
          markRows.push({ schoolId, examSubjectId: es.id!, studentId: st.id, marksObtained: Math.round((pct / 100) * def.max), enteredById: subjectTeachers[k][0].userId, enteredAt: day(def.end + 3) });
        });
      }
    }
  }
  await bulk((data) => tx.examMark.createMany({ data }), markRows, 1000);

  // --- Syllabus ------------------------------------------------------------------------
  const unitDefs = [{ name: "Foundations", target: -60 }, { name: "Core Concepts", target: -10 }, { name: "Applications", target: 50 }];
  const unitRows: Prisma.SyllabusUnitCreateManyInput[] = [];
  const topicRows: Prisma.SyllabusTopicCreateManyInput[] = [];
  for (let c = 0; c < 5; c++) {
    SUBJECTS.forEach((subject, k) => {
      unitDefs.forEach((u, ui) => {
        const unitId = id();
        unitRows.push({ id: unitId, schoolId, academicYearId, classId: classIds[c], subjectId: subjectIds[k], name: `${subject.name}: ${u.name}`, order: ui + 1, targetDate: day(u.target) });
        for (let t = 0; t < 4; t++) {
          let done = ui === 0 ? true : ui === 1 ? t < 3 : t === 0 && chance(0.4);
          if (c === 1 && k === 1) done = ui === 0 ? t < 2 : false; // Class 2 Maths lagging
          if (c === 4 && k === 2) done = ui === 0 ? t < 3 : ui === 1 ? t < 1 : false; // Class 5 Science lagging
          topicRows.push({
            unitId, name: `${u.name} — topic ${t + 1}`, order: t + 1, isCompleted: done,
            completedAt: done ? day(-randInt(8, 70)) : null, completedById: done ? subjectTeachers[k][0].staffId : null,
          });
        }
      });
    });
  }
  await bulk((data) => tx.syllabusUnit.createMany({ data }), unitRows);
  await bulk((data) => tx.syllabusTopic.createMany({ data }), topicRows);

  // --- Homework --------------------------------------------------------------------------
  const homeworkRows: Prisma.HomeworkCreateManyInput[] = [];
  const submissionRows: Prisma.HomeworkSubmissionCreateManyInput[] = [];
  sections.forEach((sec, s) => {
    [{ due: -7, p: 0.85 }, { due: 2, p: 0.2 }, { due: 6, p: 0.05 }].forEach((slot, i) => {
      const k = (s + i * 2) % SUBJECTS.length;
      const homeworkId = id();
      homeworkRows.push({
        id: homeworkId, schoolId, sectionId: sec.id, subjectId: subjectIds[k], title: `${SUBJECTS[k].name} worksheet ${i + 1}`,
        instructions: `Complete the ${SUBJECTS[k].name} worksheet ${i + 1} neatly and submit before the due date.`, dueDate: day(slot.due), createdById: subjectTeachers[k][0].userId,
      });
      for (const st of students.filter((x) => x.sectionId === sec.id)) {
        if (chance(slot.p)) submissionRows.push({ homeworkId, studentId: st.id, submittedAt: day(slot.due - randInt(0, 2)) });
      }
    });
  });
  await bulk((data) => tx.homework.createMany({ data }), homeworkRows);
  await bulk((data) => tx.homeworkSubmission.createMany({ data }), submissionRows);

  // --- Notices -----------------------------------------------------------------------------
  const noticeDefs: { title: string; description: string; priority: "LOW" | "NORMAL" | "HIGH" | "URGENT"; publish: number; expiry: number | null; audiences: ("SCHOOL" | "PARENTS" | "TEACHERS" | "STAFF" | "STUDENTS" | "CLASSES")[] }[] = [
    { title: "Heavy rain alert — early dismissal today", description: "Due to the IMD red alert, classes end at 12:00 noon today. Buses will leave at 12:15. Parents picking up children are requested to arrive by 12:10.", priority: "URGENT", publish: 0, expiry: 2, audiences: ["SCHOOL"] },
    { title: "Parent-Teacher Meeting — Saturday", description: "The Term 2 parent-teacher meeting will be held this Saturday from 9:00 AM to 1:00 PM. Please meet the class teacher and review your child's Mid-Term report card.", priority: "HIGH", publish: -2, expiry: 5, audiences: ["PARENTS"] },
    { title: "Unit Test 2 schedule published", description: "Unit Test 2 begins in twelve days. The detailed timetable is available under Examinations. Syllabus: Units 1 and 2 of every subject.", priority: "HIGH", publish: -1, expiry: 16, audiences: ["CLASSES"] },
    { title: "Term 2 fee reminder", description: "Term 2 tuition fee is now due. Kindly pay through the parent portal or at the school office to avoid the late fee of ₹100.", priority: "HIGH", publish: -5, expiry: 10, audiences: ["PARENTS"] },
    { title: "Staff meeting — assessment moderation", description: "All teachers to attend the assessment moderation meeting in the staff room after school on Friday.", priority: "NORMAL", publish: -1, expiry: 4, audiences: ["TEACHERS"] },
    { title: "Annual Day rehearsals begin", description: "Rehearsals for Annual Day start next Monday. Students selected for performances will receive a separate note from their class teacher.", priority: "NORMAL", publish: -6, expiry: 30, audiences: ["STUDENTS", "PARENTS"] },
    { title: "Library returns", description: "All library books must be returned before the exam week.", priority: "LOW", publish: -20, expiry: -3, audiences: ["SCHOOL"] },
  ];
  for (const n of noticeDefs) {
    const notice = await tx.notice.create({
      data: { schoolId, title: n.title, description: n.description, priority: n.priority, publishDate: day(n.publish), expiryDate: n.expiry === null ? null : day(n.expiry), createdById: principalUserId },
    });
    const audienceRows: Prisma.NoticeAudienceCreateManyInput[] = n.audiences.flatMap((a): Prisma.NoticeAudienceCreateManyInput[] =>
      a === "CLASSES" ? classIds.map((classId) => ({ noticeId: notice.id, audienceType: "CLASS", classId })) : [{ noticeId: notice.id, audienceType: a }]
    );
    await tx.noticeAudience.createMany({ data: audienceRows });
  }

  // --- Tasks --------------------------------------------------------------------------------
  const taskDefs: { title: string; description: string; type: "GENERAL" | "APPROVAL"; status: "PENDING" | "IN_PROGRESS" | "SUBMITTED" | "DONE"; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT"; by: string; to: string; due: number | null }[] = [
    { title: "Submit Term 2 question papers", description: "Upload moderated question papers for all classes.", type: "GENERAL", status: "IN_PROGRESS", priority: "HIGH", by: principalUserId, to: newTeachers[1].userId, due: -4 },
    { title: "Update syllabus tracker for Class 3", description: "Mark completed topics for the last two units.", type: "GENERAL", status: "PENDING", priority: "MEDIUM", by: coordinatorUserId, to: newTeachers[3].userId, due: -2 },
    { title: "Prepare computer lab inventory report", description: "List all working and faulty systems.", type: "GENERAL", status: "PENDING", priority: "URGENT", by: principalUserId, to: newTeachers[9].userId, due: -6 },
    { title: "Collect field-trip consent forms", description: "Class 4 Science Museum visit.", type: "GENERAL", status: "IN_PROGRESS", priority: "MEDIUM", by: coordinatorUserId, to: newTeachers[7].userId, due: 5 },
    { title: "Approve field trip — Class 4 (Science Museum)", description: "Requesting approval for a half-day trip. Transport and costs attached.", type: "APPROVAL", status: "PENDING", priority: "HIGH", by: newTeachers[3].userId, to: principalUserId, due: 3 },
    { title: "Approve purchase of 10 classroom projectors", description: "Quotation from the approved vendor, ₹4.2 lakh.", type: "APPROVAL", status: "PENDING", priority: "MEDIUM", by: demoAdminUser.id, to: principalUserId, due: 8 },
    { title: "Approve Sports Day budget", description: "Proposed budget of ₹85,000.", type: "APPROVAL", status: "PENDING", priority: "MEDIUM", by: newTeachers[4].userId, to: others.vp.userId, due: 6 },
    { title: "Finalise Annual Day performance list", description: "Confirm participants for each item.", type: "GENERAL", status: "DONE", priority: "LOW", by: principalUserId, to: newTeachers[0].userId, due: -3 },
    { title: "Verify transport route changes", description: "Confirm stop timings for the East route.", type: "GENERAL", status: "SUBMITTED", priority: "MEDIUM", by: principalUserId, to: others.transport.userId, due: 2 },
    { title: "Reconcile Term 1 fee ledger", description: "Match bank statement with receipts.", type: "GENERAL", status: "IN_PROGRESS", priority: "HIGH", by: principalUserId, to: accountantUserId, due: -1 },
    { title: "Mark Unit Test answer sheets", description: "Class 1 A and Class 1 B English papers.", type: "GENERAL", status: "PENDING", priority: "MEDIUM", by: coordinatorUserId, to: demoTeacherUser.id, due: 1 },
  ];
  for (const t of taskDefs) {
    const task = await tx.task.create({
      data: {
        schoolId, title: t.title, description: t.description, type: t.type, status: t.status, priority: t.priority, createdById: t.by, assignedToId: t.to,
        dueDate: t.due === null ? null : day(t.due), resolvedAt: t.status === "DONE" ? day(-3) : null,
      },
    });
    if (t.status === "IN_PROGRESS" || t.status === "SUBMITTED") {
      await tx.taskComment.create({ data: { taskId: task.id, authorId: t.to, body: t.status === "SUBMITTED" ? "Submitted for your review." : "Working on this, will finish soon." } });
    }
  }

  // --- Parent–teacher messages ------------------------------------------------------------------
  const messageRows: Prisma.MessageCreateManyInput[] = [];
  [students[0], students[10], students[20], students[30], students[40]].forEach((st, i) => {
    const parentUser = parentUserByStudent.get(st.id);
    if (!parentUser) return;
    const teacher = classTeacherUser(sectionOf.get(st.sectionId)!);
    const t0 = new Date(TODAY.getTime() - (i + 1) * 86_400_000 + 9 * 3_600_000);
    messageRows.push(
      { schoolId, studentId: st.id, senderId: parentUser, recipientId: teacher, body: "Good morning ma'am/sir, my child was unwell yesterday. Could you please share the homework that was given?", readAt: new Date(t0.getTime() + 3_600_000), createdAt: t0 },
      { schoolId, studentId: st.id, senderId: teacher, recipientId: parentUser, body: "Good morning. I've noted it — the worksheet is on the Homework page and is due in two days. Hope your child recovers soon.", readAt: i % 2 === 0 ? new Date(t0.getTime() + 7_200_000) : null, createdAt: new Date(t0.getTime() + 5_400_000) }
    );
    if (i < 2) messageRows.push({ schoolId, studentId: st.id, senderId: parentUser, recipientId: teacher, body: "Thank you. Also, could we meet on Saturday to discuss the Mid-Term marks?", readAt: null, createdAt: new Date(t0.getTime() + 9_000_000) });
  });
  await bulk((data) => tx.message.createMany({ data }), messageRows);

  // --- Transport ----------------------------------------------------------------------------------
  const vehicleDefs = [
    { key: "v1", reg: "MH12AB1201", type: "BUS" as const, model: "Tata Starbus", cap: 40, status: "ACTIVE" as const, ins: 200, fit: 150, gps: "GPS-1001" },
    { key: "v2", reg: "MH12CD3344", type: "MINI_BUS" as const, model: "Force Traveller", cap: 25, status: "ACTIVE" as const, ins: 18, fit: 240, gps: "GPS-1002" },
    { key: "v3", reg: "MH12EF5566", type: "VAN" as const, model: "Maruti Eeco", cap: 12, status: "ACTIVE" as const, ins: 90, fit: 60, gps: null },
    { key: "v4", reg: "MH12GH7788", type: "BUS" as const, model: "Ashok Leyland Viking", cap: 45, status: "MAINTENANCE" as const, ins: -10, fit: 30, gps: null },
  ];
  const vehicleId: Record<string, string> = {};
  await tx.vehicle.createMany({
    data: vehicleDefs.map((v) => ({
      id: (vehicleId[v.key] = id()), schoolId, registrationNumber: v.reg, type: v.type, makeModel: v.model, capacity: v.cap, status: v.status,
      insuranceExpiry: day(v.ins), fitnessExpiry: day(v.fit), gpsDeviceId: v.gps, notes: v.status === "MAINTENANCE" ? "Engine overhaul in progress" : null,
    })),
  });
  const driverDefs = [
    { key: "d1", ref: others.driver1, name: "Ramesh Yadav", lic: "MH1220190011234", exp: 300 },
    { key: "d2", ref: others.driver2, name: "Mohan Singh", lic: "MH1220180045678", exp: -20 },
    { key: "d3", ref: others.driver3, name: "Iqbal Khan", lic: "MH1220210098765", exp: 25 },
  ];
  const driverId: Record<string, string> = {};
  await tx.driver.createMany({
    data: driverDefs.map((d) => ({ id: (driverId[d.key] = id()), schoolId, staffId: d.ref.staffId, name: d.name, phone: phone(), licenseNumber: d.lic, licenseExpiry: day(d.exp) })),
  });

  const routeDefs = [
    { key: "north", name: "North Route", vehicle: "v1", driver: "d1", attendant: "Sarla Bai", limit: 25, stops: [["Baner Chowk", 18.559, 73.786, "07:05"], ["Aundh Gaon", 18.558, 73.808, "07:15"], ["Pashan Circle", 18.535, 73.795, "07:25"], ["Sus Road", 18.545, 73.766, "07:35"], ["University Gate", 18.552, 73.825, "07:45"]] },
    { key: "east", name: "East Route", vehicle: "v2", driver: "d2", attendant: "Kamal Jadhav", limit: 15, stops: [["Viman Nagar", 18.567, 73.914, "07:10"], ["Kalyani Nagar", 18.548, 73.902, "07:22"], ["Koregaon Park", 18.536, 73.893, "07:34"], ["Camp", 18.514, 73.879, "07:46"]] },
    { key: "south", name: "South Route", vehicle: "v3", driver: "d3", attendant: null, limit: 8, stops: [["Katraj", 18.452, 73.865, "07:15"], ["Sahakar Nagar", 18.487, 73.852, "07:27"], ["Swargate", 18.502, 73.863, "07:40"], ["Parvati", 18.497, 73.842, "07:50"]] },
  ];
  const routeStops: Record<string, { id: string; lat: number; lng: number }[]> = {};
  const routeInfo: Record<string, { id: string; limit: number; assigned: number }> = {};
  for (const r of routeDefs) {
    const route = await tx.transportRoute.create({
      data: { schoolId, name: r.name, description: `Morning pickup and afternoon drop — ${r.stops.length} stops`, vehicleId: vehicleId[r.vehicle], driverId: driverId[r.driver], attendantName: r.attendant },
    });
    routeInfo[r.key] = { id: route.id, limit: r.limit, assigned: 0 };
    routeStops[r.key] = [];
    for (let i = 0; i < r.stops.length; i++) {
      const [name, lat, lng, pickup] = r.stops[i] as [string, number, number, string];
      const stop = await tx.routeStop.create({
        data: { routeId: route.id, name, sequence: i + 1, pickupTime: pickup, dropTime: `${String(15 + Math.floor((i * 12 + 30) / 60)).padStart(2, "0")}:${String((i * 12 + 30) % 60).padStart(2, "0")}`, address: `${name}, Pune`, latitude: lat, longitude: lng },
      });
      routeStops[r.key].push({ id: stop.id, lat, lng });
    }
  }
  const transportRows: Prisma.StudentTransportCreateManyInput[] = [];
  students.forEach((st, i) => {
    const key = i % 4 === 0 ? "north" : i % 7 === 1 ? "east" : i % 13 === 2 ? "south" : null;
    if (!key || routeInfo[key].assigned >= routeInfo[key].limit) return;
    routeInfo[key].assigned++;
    transportRows.push({ schoolId, studentId: st.id, routeId: routeInfo[key].id, stopId: routeStops[key][i % routeStops[key].length].id });
  });
  await tx.studentTransport.createMany({ data: transportRows });

  const locationRows: Prisma.VehicleLocationCreateManyInput[] = [];
  for (const [vKey, rKey] of [["v1", "north"], ["v2", "east"]] as const) {
    const stops = routeStops[rKey];
    for (let m = 14; m >= 0; m--) {
      const progress = ((14 - m) / 14) * (stops.length - 1);
      const from = stops[Math.floor(progress)];
      const to = stops[Math.min(stops.length - 1, Math.floor(progress) + 1)];
      const f = progress - Math.floor(progress);
      locationRows.push({
        vehicleId: vehicleId[vKey], latitude: from.lat + (to.lat - from.lat) * f, longitude: from.lng + (to.lng - from.lng) * f,
        speedKph: Math.round(18 + rand() * 22), heading: Math.round(rand() * 360), recordedAt: new Date(nowDate.getTime() - (m * 3 + 3) * 60_000),
      });
    }
  }
  await tx.vehicleLocation.createMany({ data: locationRows });

  // --- Library & labs (shared with `npm run db:seed:library`) --------------------------------------
  const libraryLabs = await seedLibraryAndLabs(tx, schoolId, { passwordHash, emailDomain: EMAIL_DOMAIN });

  // --- Admissions, certificates & payroll (shared with `npm run db:seed:office`); after staff, leave and attendance exist.
  const office = await seedOfficeData(tx, schoolId);

  // --- Calendar, PTMs, conduct, lesson plans, observations, cover, requests (shared with `npm run db:seed:principal`).
  const toolkit = await seedPrincipalToolkit(tx, schoolId);


  return {
    schoolId,
    parentUsers: [...parentUserByStudent.values()],
    counts: {
      students: students.length, staff: staffRows.length + 2, sections: sections.length, timetableSlots: slotRows.length,
      attendance: attendanceRows.length + staffAttendanceRows.length, feeItems: feeItemRows.length, payments: paymentRows.length,
      examMarks: markRows.length, syllabusTopics: topicRows.length, homework: homeworkRows.length, notices: noticeDefs.length,
      tasks: taskDefs.length, messages: messageRows.length, vehicles: vehicleDefs.length, routes: routeDefs.length, transportStudents: transportRows.length,
      books: libraryLabs.books, libraryLoans: libraryLabs.loans, labs: libraryLabs.labs, labBookings: libraryLabs.labBookings,
      ...office,
      ...toolkit,
    },
  };
}

/** Gives the dedicated demo.driver login a usable route, including on an
 * already-seeded Demo School where the full seed intentionally exits early. */
async function seedDemoDriverRoute(schoolId: string) {
  const staff = await prisma.staff.findFirst({ where: { schoolId, employeeId: "DEMO-DRV" }, select: { id: true } });
  if (!staff) return { created: false, students: 0 };

  const driver = await prisma.driver.findUnique({ where: { staffId: staff.id }, include: { route: { select: { id: true } } } });
  if (!driver || driver.route) return { created: false, students: 0 };

  const vehicle = await prisma.vehicle.upsert({
    where: { schoolId_registrationNumber: { schoolId, registrationNumber: "DEMO-DRV-01" } },
    update: {},
    create: { schoolId, registrationNumber: "DEMO-DRV-01", type: "MINI_BUS", makeModel: "Demo school van", capacity: 18, status: "ACTIVE" },
  });
  const route = await prisma.transportRoute.upsert({
    where: { schoolId_name: { schoolId, name: "Demo Driver Route" } },
    update: { driverId: driver.id, vehicleId: vehicle.id },
    create: {
      schoolId,
      name: "Demo Driver Route",
      description: "Demo morning pickup and afternoon drop route.",
      driverId: driver.id,
      vehicleId: vehicle.id,
      attendantName: "Demo Attendant",
    },
  });

  const stopDefs = [
    { name: "Baner Pickup", sequence: 1, pickupTime: "07:15", dropTime: "15:20", address: "Baner Road, Pune", latitude: 18.559, longitude: 73.786 },
    { name: "Aundh Circle", sequence: 2, pickupTime: "07:30", dropTime: "15:35", address: "Aundh, Pune", latitude: 18.558, longitude: 73.808 },
    { name: "School Gate", sequence: 3, pickupTime: "07:45", dropTime: "15:50", address: "Demo School, Pune", latitude: 18.552, longitude: 73.825 },
  ];
  const stops: { id: string }[] = [];
  for (const definition of stopDefs) {
    let stop = await prisma.routeStop.findFirst({ where: { routeId: route.id, sequence: definition.sequence } });
    if (!stop) stop = await prisma.routeStop.create({ data: { routeId: route.id, ...definition } });
    stops.push(stop);
  }

  const assigned = await prisma.studentTransport.count({ where: { schoolId, routeId: route.id } });
  if (assigned > 0) return { created: true, students: assigned };

  const availableStudents = await prisma.student.findMany({
    where: { schoolId, transport: null },
    select: { id: true },
    orderBy: { admissionNumber: "asc" },
    take: 6,
  });
  if (availableStudents.length > 0) {
    await prisma.studentTransport.createMany({
      data: availableStudents.map((student, index) => ({
        schoolId,
        studentId: student.id,
        routeId: route.id,
        stopId: stops[Math.floor(index / 2) % stops.length].id,
      })),
    });
  }
  return { created: true, students: availableStudents.length };
}

async function main() {
  // Creates the Demo School and its base admin/teacher/student/parent logins if missing.
  const { schoolId } = await ensureDemoAccounts();
  const school = await prisma.school.findUniqueOrThrow({ where: { id: schoolId } });
  if (await prisma.staff.findFirst({ where: { schoolId: school.id, employeeId: "DS-T01" } })) {
    const driverSeed = await seedDemoDriverRoute(school.id);
    if (driverSeed.created) console.log(`Added Demo Driver Route with ${driverSeed.students} assigned students.`);
    console.log("Demo data is already seeded (staff DS-T01 exists). Nothing to do.");
    return;
  }

  console.log("Seeding the Demo School — this takes a minute…");
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const result = await prisma.$transaction((tx) => seed(tx, passwordHash), { timeout: 600_000, maxWait: 60_000 });
  const driverSeed = await seedDemoDriverRoute(result.schoolId);
  if (driverSeed.created) {
    result.counts.routes += 1;
    result.counts.vehicles += 1;
    result.counts.transportStudents += driverSeed.students;
  }

  console.log("Data inserted:", result.counts);
  if (driverSeed.created) console.log(`Added Demo Driver Route with ${driverSeed.students} assigned students.`);
  console.log("Running the alert scan…");
  const scan = await runAlertScan(result.schoolId);
  console.log("Alerts:", scan);

  const anyParent = result.parentUsers[0];
  if (anyParent) {
    await notifyUsers({ schoolId: result.schoolId, category: "FEES", title: "Term 2 fee due", body: "Term 2 tuition fee is due. Please pay to avoid the late fee.", userIds: result.parentUsers });
    await notifyUsers({ schoolId: result.schoolId, category: "EXAM", title: "Unit Test 2 schedule published", body: "Unit Test 2 begins in 12 days. See Examinations for the timetable.", userIds: result.parentUsers });
    await notifyUsers({ schoolId: result.schoolId, category: "HOMEWORK", title: "New homework assigned", body: "A new worksheet has been assigned. Check the Homework page.", userIds: result.parentUsers });
  }

  console.log(`
Done. Seeded logins all use the password  ${DEMO_PASSWORD}
  principal      meera.kapoor@${EMAIL_DOMAIN}
  vice principal rahul.verma@${EMAIL_DOMAIN}
  coordinator    sunita.rao@${EMAIL_DOMAIN}
  HR             anil.mehta@${EMAIL_DOMAIN}
  accountant     priya.nair@${EMAIL_DOMAIN}
  transport mgr  suresh.patil@${EMAIL_DOMAIN}
  driver         ramesh.yadav@${EMAIL_DOMAIN}  (also mohan.singh@, iqbal.khan@)
  librarian      lata.deshmukh@${EMAIL_DOMAIN}
  lab assistant  manish.pawar@${EMAIL_DOMAIN}
  teachers       arjun.mehta@, neha.sharma@, vikram.singh@ ... @${EMAIL_DOMAIN}
  parents        parent1@ ... parent6@${EMAIL_DOMAIN}
  students       student1@ ... student3@${EMAIL_DOMAIN}
`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
