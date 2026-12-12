import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { computeMonthlySummary } from "@/lib/attendance-stats";
import { gradingPolicy } from "@/lib/exam-access";
import { gradeForPercentage } from "@/lib/grading";
import {
  tool,
  familyRole,
  childParams,
  childSchema,
  daysBefore,
  iso,
  round1,
  rupees,
  fullName,
  classLabel,
  currentAcademicYearId,
  familyStudents,
} from "./toolkit";

// ---------------------------------------------------------------------------
// Parent / student tools — limited to the user's own linked students
// ---------------------------------------------------------------------------

const NO_CHILD = { note: "No linked student was found for your account." };

const myChildrenProfile = tool({
  name: "my_children_profile",
  description:
    "School details of the user's own child/children (or themself if a student): class, section, roll and admission number, class teacher, house, and school transport (route, stop, pickup and drop times, vehicle).",
  parameters: { type: "object", properties: { ...childParams }, additionalProperties: false },
  schema: z.object(childSchema),
  available: familyRole,
  async run(ctx, { child }) {
    const students = await familyStudents(ctx, child);
    if (students.length === 0) return NO_CHILD;
    const details = await prisma.student.findMany({
      where: { id: { in: students.map((s) => s.id) } },
      include: {
        class: true,
        section: { include: { classTeacher: { select: { firstName: true, lastName: true } } } },
        house: true,
        transport: { include: { stop: true, route: { include: { vehicle: { select: { registrationNumber: true } } } } } },
      },
    });
    return {
      children: details.map((s) => ({
        name: fullName(s),
        class: classLabel(s),
        rollNumber: s.rollNumber,
        admissionNumber: s.admissionNumber,
        classTeacher: s.section.classTeacher ? fullName(s.section.classTeacher) : null,
        house: s.house?.name ?? null,
        transport: s.transport
          ? {
              route: s.transport.route.name,
              stop: s.transport.stop.name,
              pickupTime: s.transport.stop.pickupTime,
              dropTime: s.transport.stop.dropTime,
              vehicle: s.transport.route.vehicle?.registrationNumber ?? null,
            }
          : "not using school transport",
      })),
    };
  },
});

const myChildrenAttendance = tool({
  name: "my_children_attendance",
  description: "Attendance of the user's own child/children (or themself if a student) over the last N days: percentage, absences with dates, and today's status.",
  parameters: {
    type: "object",
    properties: { ...childParams, days: { type: "integer", description: "Look-back window in days (1-180). Default 30." } },
    additionalProperties: false,
  },
  schema: z.object({ ...childSchema, days: z.number().int().min(1).max(180).default(30) }),
  available: familyRole,
  async run(ctx, { child, days }) {
    const students = await familyStudents(ctx, child);
    if (students.length === 0) return NO_CHILD;
    const result = await Promise.all(
      students.map(async (st) => {
        const records = await prisma.studentAttendance.findMany({
          where: { schoolId: ctx.schoolId, studentId: st.id, date: { gte: daysBefore(ctx.today, days - 1), lte: ctx.today } },
          orderBy: { date: "desc" },
        });
        const summary = computeMonthlySummary(records);
        const today = records.find((r) => iso(r.date) === iso(ctx.today));
        return {
          student: fullName(st),
          windowDays: days,
          percent: summary.percentage,
          daysMarked: summary.totalMarked,
          absent: summary.counts.ABSENT,
          late: summary.counts.LATE,
          onLeave: summary.counts.LEAVE,
          todayStatus: today ? today.status.toLowerCase() : "not marked yet",
          absentDates: records.filter((r) => r.status === "ABSENT").map((r) => iso(r.date)),
        };
      })
    );
    return { children: result };
  },
});

const myChildrenResults = tool({
  name: "my_children_results",
  description:
    "Published exam results (completed exams this academic year) for the user's own child/children (or themself if a student): marks, percentage and grade per subject, overall percentage, and teacher remarks.",
  parameters: {
    type: "object",
    properties: { ...childParams, exam: { type: "string", description: "Exam name or part of it. Omit for all completed exams." } },
    additionalProperties: false,
  },
  schema: z.object({ ...childSchema, exam: z.string().trim().max(60).optional() }),
  available: (s) => familyRole(s) && roleCan(s, "exams.view"),
  async run(ctx, { child, exam }) {
    const students = await familyStudents(ctx, child);
    if (students.length === 0) return NO_CHILD;
    const [yearId, policy] = await Promise.all([currentAcademicYearId(ctx.schoolId), gradingPolicy(ctx.schoolId)]);
    const result = await Promise.all(
      students.map(async (st) => {
        // Only COMPLETED exams, as on the family Exams page.
        const examWhere = {
          status: "COMPLETED" as const,
          ...(yearId ? { academicYearId: yearId } : {}),
          ...(exam ? { name: { contains: exam, mode: "insensitive" as const } } : {}),
        };
        const [marks, remarks] = await Promise.all([
          prisma.examMark.findMany({
            where: { schoolId: ctx.schoolId, studentId: st.id, examSubject: { exam: examWhere } },
            include: { examSubject: { include: { subject: true, exam: true } } },
            orderBy: [{ examSubject: { exam: { startDate: "desc" } } }, { examSubject: { subject: { name: "asc" } } }],
          }),
          prisma.examStudentRemark.findMany({ where: { schoolId: ctx.schoolId, studentId: st.id, exam: examWhere }, select: { examId: true, remark: true } }),
        ]);
        const exams = new Map<string, { exam: string; subjects: unknown[]; obtained: number; max: number }>();
        for (const m of marks) {
          const e = exams.get(m.examSubject.examId) ?? { exam: m.examSubject.exam.name, subjects: [], obtained: 0, max: 0 };
          const max = Number(m.examSubject.maxMarks);
          if (m.isAbsent || m.isExempt || m.marksObtained === null) {
            e.subjects.push({ subject: m.examSubject.subject.name, result: m.isAbsent ? "absent" : m.isExempt ? "exempt" : "not entered" });
          } else {
            const got = Number(m.marksObtained);
            const p = (got / max) * 100;
            e.obtained += got;
            e.max += max;
            e.subjects.push({ subject: m.examSubject.subject.name, marks: `${got}/${max}`, percent: round1(p), grade: gradeForPercentage(p, policy.bands), passed: got >= Number(m.examSubject.passingMarks) });
          }
          exams.set(m.examSubject.examId, e);
        }
        return {
          student: fullName(st),
          results: [...exams.entries()].map(([examId, e]) => ({
            exam: e.exam,
            overallPercent: e.max ? round1((e.obtained / e.max) * 100) : null,
            subjects: e.subjects,
            remark: remarks.find((r) => r.examId === examId)?.remark ?? null,
          })),
          note: exams.size === 0 ? "No published results yet." : undefined,
        };
      })
    );
    return { children: result };
  },
});

const myChildrenPayments = tool({
  name: "my_children_fee_payments",
  description: "Fee payments already made for the user's own child/children (or themself if a student): date, amount, mode and receipt number.",
  parameters: { type: "object", properties: { ...childParams }, additionalProperties: false },
  schema: z.object(childSchema),
  available: (s) => familyRole(s) && roleCan(s, "fees.view"),
  async run(ctx, { child }) {
    const students = await familyStudents(ctx, child);
    if (students.length === 0) return NO_CHILD;
    const result = await Promise.all(
      students.map(async (st) => {
        const payments = await prisma.feePayment.findMany({
          where: { schoolId: ctx.schoolId, studentId: st.id, status: { not: "FAILED" } },
          include: { receipt: { select: { receiptNumber: true } } },
          orderBy: { paymentDate: "desc" },
          take: 15,
        });
        return {
          student: fullName(st),
          currency: "INR",
          totalPaid: rupees(payments.reduce((sum, p) => sum + Number(p.amount), 0)),
          payments: payments.map((p) => ({
            date: iso(p.paymentDate),
            amount: rupees(p.amount),
            mode: p.mode.toLowerCase().replace("_", " "),
            receipt: p.receipt?.receiptNumber ?? null,
            status: p.status.toLowerCase().replace("_", " "),
          })),
        };
      })
    );
    return { children: result };
  },
});

const myChildrenLeave = tool({
  name: "my_children_leave_requests",
  description: "Leave requests the parent has made for their child/children, and whether each was approved, rejected or is still pending.",
  parameters: { type: "object", properties: { ...childParams }, additionalProperties: false },
  schema: z.object(childSchema),
  available: (s) => familyRole(s) && roleCan(s, "leave.applyStudent"),
  async run(ctx, { child }) {
    const students = await familyStudents(ctx, child);
    if (students.length === 0) return NO_CHILD;
    const requests = await prisma.studentLeaveRequest.findMany({
      where: { schoolId: ctx.schoolId, studentId: { in: students.map((s) => s.id) } },
      include: { student: { select: { firstName: true, lastName: true } } },
      orderBy: { startDate: "desc" },
      take: 15,
    });
    return {
      requests: requests.map((r) => ({
        student: fullName(r.student),
        from: iso(r.startDate),
        to: iso(r.endDate),
        days: r.days,
        reason: r.reason.slice(0, 200),
        status: r.status.toLowerCase(),
        reviewComment: r.reviewComment,
      })),
    };
  },
});

export const FAMILY_TOOLS = [myChildrenProfile, myChildrenAttendance, myChildrenResults, myChildrenPayments, myChildrenLeave] as const;
