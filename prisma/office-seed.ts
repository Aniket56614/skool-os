/**
 * Admissions, certificates and payroll demo data:
 * - ~16 enquiries across every pipeline stage, with follow-up notes (two
 *   linked to students as admitted, some follow-ups due today or overdue);
 * - bonafide, character and transfer certificates (one cancelled);
 * - a salary for every active staff member, a "Leave Without Pay" type with
 *   approved unpaid leave last month, a lab assistant who joined mid-month, and
 *   payroll for the last two months (one paid, one finalized). This month is
 *   left for you to run.
 *
 * Used by the full demo seed and, on its own, to top up an already-seeded
 * Demo School:  npm run db:seed:office
 *
 * Safe to re-run: each part only runs while its data is missing. Demo School
 * only; never run this against a real school.
 */
import { randomUUID } from "node:crypto";
import type { AdmissionStage, EnquirySource, Prisma, PrismaClient } from "@prisma/client";
import { formatSerial, STAGE_LABELS } from "../src/lib/admissions";
import { serialPrefix, snapshotOf, type CertificateDetails } from "../src/lib/certificates";
import { countWorkingDays, listWorkingDates } from "../src/lib/working-days";
import { buildPayslips } from "../src/lib/payroll-build";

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

const rand = mulberry32(20261013);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const randInt = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const digits = (n: number) => Array.from({ length: n }, () => randInt(0, 9)).join("");
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randInt(0, 25))).join("");

const now = new Date();
const TODAY = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const day = (offset: number) => new Date(TODAY.getTime() + offset * 86_400_000);
const at = (offset: number, hour: number) => new Date(day(offset).getTime() + (hour - 5.5) * 3_600_000); // IST wall-clock hour
const round100 = (n: number) => Math.round(n / 100) * 100;

/** Calendar month `back` months before this one, as { year, month (1–12) }. */
function monthsAgo(back: number) {
  const d = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth() - back, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export type OfficeSeedResult = { enquiries: number; certificates: number; salaries: number; payrollRuns: number; payslips: number };

export async function seedOfficeData(db: Db, schoolId: string): Promise<OfficeSeedResult> {
  const result: OfficeSeedResult = { enquiries: 0, certificates: 0, salaries: 0, payrollRuns: 0, payslips: 0 };
  const admin = await db.user.findFirst({
    where: { schoolId, role: "SCHOOL_ADMIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, staff: { select: { firstName: true, lastName: true } } },
  });
  // Same name the app shows for a signed-in user: staff name, else email.
  const adminName = admin?.staff ? `${admin.staff.firstName} ${admin.staff.lastName}`.trim() : (admin?.email ?? "School office");

  result.enquiries = await seedAdmissions(db, schoolId, admin?.id ?? null, adminName);
  result.certificates = await seedCertificates(db, schoolId, admin?.id ?? null);
  Object.assign(result, await seedPayroll(db, schoolId, admin?.id ?? null));
  return result;
}

// ---------------------------------------------------------------------------
// Admissions
// ---------------------------------------------------------------------------

const KID_FIRST = ["Advik", "Myra", "Vihaan", "Anvi", "Reyansh", "Kiara", "Ayaan", "Sia", "Atharv", "Navya", "Rudra", "Pari", "Vivaan", "Aaradhya", "Kabir", "Ira"];
const LAST = ["Agarwal", "Bhatt", "Chopra", "Dubey", "Fernandes", "Ghosh", "Jain", "Kapoor", "Menon", "Naidu", "Pandey", "Rathore", "Saxena", "Thakur"];
const PARENT_FIRST = ["Amit", "Neha", "Sanjay", "Ritu", "Vikas", "Pallavi", "Rohit", "Smita", "Gaurav", "Divya"];
const PREV_SCHOOLS = ["Little Stars Play School", "Kidzee", "St. Mary's Convent", "Kendriya Vidyalaya No. 2", "Sunrise Public School", null, null];
const SOURCES: EnquirySource[] = ["WALK_IN", "WALK_IN", "PHONE", "PHONE", "WEBSITE", "REFERRAL", "REFERRAL", "SOCIAL_MEDIA", "NEWSPAPER"];

// [stage, days since enquiry, follow-up offset from today (null = none)]
const PIPELINE: [AdmissionStage, number, number | null][] = [
  ["NEW", 0, 1],
  ["NEW", 1, 0],
  ["NEW", 2, -1],
  ["NEW", 3, 2],
  ["CONTACTED", 5, 0],
  ["CONTACTED", 7, 3],
  ["CONTACTED", 9, -2],
  ["VISITED", 12, 1],
  ["VISITED", 15, 4],
  ["APPLIED", 18, 0],
  ["APPLIED", 22, 5],
  ["OFFERED", 25, 2],
  ["LOST", 30, null],
  ["LOST", 40, null],
];

const NOTES: Record<AdmissionStage, string[]> = {
  NEW: ["Called asking about seats and the fee structure."],
  CONTACTED: ["Called back, shared fee details on WhatsApp. Parents will discuss and visit.", "Mother asked about the school bus route from their area."],
  VISITED: ["Family visited with the child, saw the classrooms and the library. Liked the labs."],
  APPLIED: ["Application form submitted with birth certificate and last report card."],
  OFFERED: ["Interaction done; seat offered. Asked to pay the admission fee within a week."],
  ADMITTED: ["Admission fee paid. Documents verified."],
  LOST: ["Not reachable after two calls."],
};
const LOST_REASONS = ["Chose a school closer to home", "Fees above their budget"];
const PATH: AdmissionStage[] = ["NEW", "CONTACTED", "VISITED", "APPLIED", "OFFERED"];

async function seedAdmissions(db: Db, schoolId: string, adminId: string | null, adminName: string) {
  if ((await db.admissionEnquiry.count({ where: { schoolId } })) > 0) return 0;

  const classes = await db.schoolClass.findMany({ where: { schoolId }, select: { id: true }, orderBy: { order: "asc" } });
  const counters = new Map<number, number>();
  const nextNumber = (createdAt: Date) => {
    const year = createdAt.getUTCFullYear();
    const n = (counters.get(year) ?? 0) + 1;
    counters.set(year, n);
    return formatSerial(`ENQ-${year}-`, n);
  };

  type Row = { enquiry: Prisma.AdmissionEnquiryCreateManyInput; activities: Prisma.AdmissionActivityCreateManyInput[] };
  const rows: Row[] = [];
  const timeline = (enquiryId: string, stage: AdmissionStage, startedDaysAgo: number, lostReason?: string) => {
    const reached = stage === "LOST" ? PATH.slice(0, randInt(1, 3)) : stage === "ADMITTED" ? [...PATH, "ADMITTED" as const] : PATH.slice(0, PATH.indexOf(stage) + 1);
    const out: Prisma.AdmissionActivityCreateManyInput[] = [];
    const step = Math.max(1, Math.floor(startedDaysAgo / Math.max(1, reached.length)));
    reached.forEach((s, i) => {
      const offset = -startedDaysAgo + i * step;
      if (i > 0) out.push({ enquiryId, kind: "STAGE", body: `Moved from ${STAGE_LABELS[reached[i - 1]]} to ${STAGE_LABELS[s]}`, authorId: adminId, authorName: adminName, createdAt: at(offset, 11) });
      out.push({ enquiryId, kind: "NOTE", body: pick(NOTES[s]), authorId: adminId, authorName: adminName, createdAt: at(offset, 12) });
    });
    if (stage === "LOST") {
      out.push({ enquiryId, kind: "STAGE", body: `Moved from ${STAGE_LABELS[reached[reached.length - 1]]} to Lost: ${lostReason}`, authorId: adminId, authorName: adminName, createdAt: at(-2, 16) });
    }
    return out;
  };

  let lost = 0;
  for (const [stage, ago, follow] of PIPELINE) {
    const enquiryId = randomUUID();
    const gender = rand() < 0.5 ? "MALE" : "FEMALE";
    const createdAt = at(-ago, 10);
    const lostReason = stage === "LOST" ? LOST_REASONS[lost++ % LOST_REASONS.length] : undefined;
    const last = pick(LAST);
    rows.push({
      enquiry: {
        id: enquiryId,
        schoolId,
        enquiryNumber: "",
        studentFirstName: pick(KID_FIRST),
        studentLastName: last,
        dob: day(-365 * randInt(4, 13) - randInt(0, 300)),
        gender,
        classId: classes.length ? pick(classes).id : null,
        previousSchool: pick(PREV_SCHOOLS),
        guardianName: `${pick(PARENT_FIRST)} ${last}`,
        guardianRelation: rand() < 0.6 ? "Father" : "Mother",
        guardianPhone: `9${digits(9)}`,
        guardianEmail: rand() < 0.5 ? `${last.toLowerCase()}${randInt(10, 99)}@example.com` : null,
        address: rand() < 0.7 ? `${randInt(1, 220)}, ${pick(["Shivaji Nagar", "MG Road", "Lake View Colony", "Station Road", "Gandhi Chowk"])}` : null,
        source: pick(SOURCES),
        stage,
        followUpOn: follow === null ? null : day(follow),
        lostReason: lostReason ?? null,
        notes: rand() < 0.3 ? "Elder sibling already studies here." : null,
        createdById: adminId,
        createdAt,
      },
      activities: timeline(enquiryId, stage, ago, lostReason),
    });
  }

  // Two admitted families: tie them to the most recently admitted students who have no enquiry yet.
  const recent = await db.student.findMany({
    where: { schoolId, status: "ACTIVE", admissionEnquiry: { is: null }, admissionNumber: { not: "DEMO-STU" } },
    include: { guardians: { where: { isPrimary: true }, include: { guardian: true }, take: 1 } },
    orderBy: { admissionDate: "desc" },
    take: 2,
  });
  for (const s of recent) {
    const enquiryId = randomUUID();
    const g = s.guardians[0]?.guardian;
    const ago = randInt(45, 70);
    const step = Math.floor(ago / 6); // matches the spacing timeline() uses for six steps
    rows.push({
      enquiry: {
        id: enquiryId,
        schoolId,
        enquiryNumber: "",
        studentFirstName: s.firstName,
        studentLastName: s.lastName,
        dob: s.dob,
        gender: s.gender,
        classId: s.classId,
        guardianName: g ? `${g.firstName} ${g.lastName}`.trim() : "Parent",
        guardianRelation: g?.relation ?? null,
        guardianPhone: g?.phone ?? `9${digits(9)}`,
        guardianEmail: g?.email ?? null,
        source: pick(SOURCES),
        stage: "ADMITTED",
        studentId: s.id,
        createdById: adminId,
        createdAt: at(-ago, 10),
      },
      activities: [
        // Everything up to the offer, then the line the Admit button writes.
        ...timeline(enquiryId, "ADMITTED", ago).slice(0, -2),
        { enquiryId, kind: "STAGE", body: `Admitted as ${s.admissionNumber}`, authorId: adminId, authorName: adminName, createdAt: at(-ago + 5 * step, 13) },
      ],
    });
  }

  // Oldest first, so enquiry numbers follow the order they came in.
  rows.sort((a, b) => (a.enquiry.createdAt as Date).getTime() - (b.enquiry.createdAt as Date).getTime());
  for (const r of rows) r.enquiry.enquiryNumber = nextNumber(r.enquiry.createdAt as Date);

  await db.admissionEnquiry.createMany({ data: rows.map((r) => r.enquiry) });
  await db.admissionActivity.createMany({ data: rows.flatMap((r) => r.activities) });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Certificates
// ---------------------------------------------------------------------------

async function seedCertificates(db: Db, schoolId: string, adminId: string | null) {
  if ((await db.certificate.count({ where: { schoolId } })) > 0) return 0;

  const school = await db.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYear: { select: { name: true } } } });
  const yearName = school?.currentAcademicYear?.name ?? null;
  const students = await db.student.findMany({
    where: { schoolId, status: "ACTIVE", admissionNumber: { not: "DEMO-STU" } },
    include: { class: true, section: true, guardians: { include: { guardian: true }, orderBy: { isPrimary: "desc" } } },
    orderBy: { admissionNumber: "asc" },
    take: 40,
  });
  if (students.length < 4) return 0;
  const [a, b, c, leaver] = [students[3], students[11] ?? students[1], students[19] ?? students[2], students[students.length - 1]];

  const defs: { student: typeof a; type: "BONAFIDE" | "CHARACTER" | "TRANSFER"; ago: number; details: CertificateDetails; cancel?: string }[] = [
    { student: a, type: "BONAFIDE", ago: 21, details: { purpose: "passport application" }, cancel: "Issued with the wrong purpose; reissued." },
    { student: a, type: "BONAFIDE", ago: 20, details: { purpose: "passport application (Regional Passport Office)" } },
    { student: b, type: "BONAFIDE", ago: 9, details: { purpose: "opening a minor's savings bank account" } },
    { student: c, type: "CHARACTER", ago: 5, details: { conduct: "Very good", remarks: "Active member of the school eco club." } },
    {
      student: leaver,
      type: "TRANSFER",
      ago: 2,
      details: { leavingDate: day(-3).toISOString().slice(0, 10), reason: "Parents relocating to another city", conduct: "Good", promotion: "NOT_APPLICABLE", feesPaidUpTo: "September" },
    },
  ];

  const counters = new Map<string, number>();
  const rows: Prisma.CertificateCreateManyInput[] = defs.map((d) => {
    const issuedOn = day(-d.ago);
    const prefix = serialPrefix(d.type, issuedOn.getUTCFullYear());
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return {
      schoolId,
      studentId: d.student.id,
      type: d.type,
      serialNumber: formatSerial(prefix, n),
      issuedOn,
      details: d.details as Prisma.InputJsonObject,
      snapshot: snapshotOf(d.student, yearName) as Prisma.InputJsonObject,
      issuedById: adminId,
      cancelledAt: d.cancel ? at(-d.ago + 1, 10) : null,
      cancelReason: d.cancel ?? null,
      createdAt: at(-d.ago, 11),
    };
  });
  await db.certificate.createMany({ data: rows });
  await db.student.update({ where: { id: leaver.id }, data: { status: "TRANSFERRED" } });
  return rows.length;
}

// ---------------------------------------------------------------------------
// Payroll
// ---------------------------------------------------------------------------

/** Monthly basic pay by role, in rupees. */
function basicFor(designation: string) {
  const d = designation.toLowerCase();
  if (d.includes("vice")) return 52000;
  if (d.includes("principal")) return 65000;
  if (d.includes("coordinator")) return 42000;
  if (d.includes("hr") || d.includes("account")) return 30000;
  if (d.includes("transport manager")) return 26000;
  if (d.includes("driver")) return 13000 + round100(rand() * 2000);
  if (d.includes("librar") || d.includes("lab")) return 17000 + round100(rand() * 3000);
  if (d.includes("teacher") || d.includes("pgt") || d.includes("tgt")) return 26000 + round100(rand() * 12000);
  return 22000 + round100(rand() * 6000);
}

const BANKS = [
  ["State Bank of India", "SBIN"],
  ["HDFC Bank", "HDFC"],
  ["ICICI Bank", "ICIC"],
  ["Canara Bank", "CNRB"],
  ["Bank of Baroda", "BARB"],
] as const;

async function seedPayroll(db: Db, schoolId: string, adminId: string | null) {
  const out = { salaries: 0, payrollRuns: 0, payslips: 0 };

  // Unpaid leave type, so leave can flow into payroll.
  let lwp = await db.leaveType.findFirst({ where: { schoolId, isPaid: false } });
  lwp ??= await db.leaveType.create({ data: { schoolId, name: "Leave Without Pay", defaultAnnualQuota: 0, isPaid: false } });

  // A salary for every active staff member who doesn't have one.
  const unpaid = await db.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE", salaryStructure: { is: null } }, select: { id: true, designation: true, lastName: true } });
  const structures: Prisma.SalaryStructureCreateManyInput[] = unpaid.map((s) => {
    const basic = basicFor(s.designation);
    const da = round100(basic * 0.1);
    const hra = round100(basic * 0.2);
    const conveyance = 1600;
    const otherAllowance = rand() < 0.4 ? round100(500 + rand() * 1000) : 0;
    const gross = basic + da + hra + conveyance + otherAllowance;
    const [bankName, ifscCode] = pick(BANKS);
    return {
      schoolId,
      staffId: s.id,
      basic,
      da,
      hra,
      conveyance,
      otherAllowance,
      pf: Math.min(Math.round(basic * 0.12), 1800),
      esi: gross <= 21000 ? Math.round(gross * 0.0075) : 0,
      professionalTax: gross > 10000 ? 200 : 0,
      tds: gross > 60000 ? round100((gross - 50000) * 0.1) : 0,
      bankName,
      bankAccount: digits(randInt(11, 14)),
      ifsc: `${ifscCode}0${digits(6)}`,
      pan: `${letters(3)}P${(s.lastName[0] ?? "X").toUpperCase()}${digits(4)}${letters(1)}`,
    };
  });
  if (structures.length) await db.salaryStructure.createMany({ data: structures });
  out.salaries = structures.length;

  if ((await db.payrollRun.count({ where: { schoolId } })) > 0) return out;

  const last = monthsAgo(1);
  const prior = monthsAgo(2);
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { workingDays: true } });
  const weekdays = school?.workingDays ?? [1, 2, 3, 4, 5, 6];
  const lastStart = new Date(Date.UTC(last.year, last.month - 1, 1));
  const lastEnd = new Date(Date.UTC(last.year, last.month, 0));
  const holidays = (await db.holiday.findMany({ where: { schoolId, date: { gte: lastStart, lte: lastEnd } }, select: { date: true } })).map((h) => h.date);
  const lastMonthDays = listWorkingDates(lastStart, lastEnd, weekdays, holidays);

  // The lab assistant joined on the 12th of last month, so that month's slip is part-month.
  await db.staff.updateMany({ where: { schoolId, employeeId: "DS-LAB01" }, data: { joiningDate: new Date(Date.UTC(last.year, last.month - 1, 12)) } });

  // Two working days of approved Leave Without Pay last month, for a teacher with no other leave then.
  const teacher = await db.staff.findFirst({
    where: { schoolId, employmentStatus: "ACTIVE", user: { role: "TEACHER" }, leaveRequests: { none: { startDate: { lte: lastEnd }, endDate: { gte: lastStart } } } },
    orderBy: { employeeId: "asc" },
  });
  if (teacher && lastMonthDays.length > 12) {
    const [startDate, endDate] = [lastMonthDays[9], lastMonthDays[10]];
    await db.leaveRequest.create({
      data: {
        schoolId,
        staffId: teacher.id,
        leaveTypeId: lwp.id,
        startDate,
        endDate,
        days: countWorkingDays(startDate, endDate, weekdays, holidays),
        reason: "Personal emergency at home town; paid leave used up",
        status: "APPROVED",
        reviewedById: adminId,
        reviewedAt: new Date(startDate.getTime() - 2 * 86_400_000),
        reviewComment: "Approved as leave without pay.",
      },
    });
    // Approval marks those days as LEAVE in staff attendance, as the app does.
    await db.staffAttendance.deleteMany({ where: { staffId: teacher.id, date: { in: [startDate, endDate] } } });
    if (adminId) {
      await db.staffAttendance.createMany({ data: [startDate, endDate].map((date) => ({ schoolId, staffId: teacher.id, date, status: "LEAVE" as const, markedById: adminId })) });
    }
  }

  // Two months ago: paid. Last month: finalized, waiting to be marked paid.
  for (const [m, status] of [
    [prior, "PAID"],
    [last, "FINALIZED"],
  ] as const) {
    const { rows, workingDays } = await buildPayslips(db, schoolId, m.year, m.month);
    if (rows.length === 0) continue;
    const paidOn = new Date(Date.UTC(m.year, m.month, 1)); // the 1st of the next month
    const run = await db.payrollRun.create({
      data: { schoolId, year: m.year, month: m.month, workingDays, status, finalizedAt: new Date(paidOn.getTime() - 2 * 86_400_000), paidOn: status === "PAID" ? paidOn : null },
    });
    await db.payslip.createMany({ data: rows.map((r) => ({ ...r, runId: run.id })) });
    out.payrollRuns += 1;
    out.payslips += rows.length;
  }
  return out;
}
