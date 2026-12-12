import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * Hard-deleting a student or staff member is only for records created by
 * mistake (a duplicate, a bad import row). Almost every table hanging off them
 * cascades, so a delete would silently wipe attendance, marks or payments;
 * these checks refuse whenever any such history exists, and the person is
 * marked Left/Resigned instead.
 */

type Blocker = [label: string, count: number];

function describe(blockers: Blocker[]): string | null {
  const found = blockers.filter(([, count]) => count > 0).map(([label, count]) => `${count} ${label}`);
  return found.length > 0 ? found.join(", ") : null;
}

/** What stops this student being deleted, as readable text, or null when nothing does. */
export async function studentDeletionBlockers(studentId: string): Promise<string | null> {
  const where = { studentId };
  const counts = await prisma.$transaction([
    prisma.studentAttendance.count({ where }),
    prisma.examMark.count({ where }),
    prisma.examStudentRemark.count({ where }),
    prisma.coScholasticGrade.count({ where }),
    prisma.homeworkSubmission.count({ where }),
    prisma.feePayment.count({ where }),
    prisma.paymentOrder.count({ where }),
    // Generated fee items nobody has touched go with the student; anything paid, waived or adjusted is history.
    prisma.studentFeeItem.count({
      where: { studentId, OR: [{ status: { not: "PENDING" } }, { paidAmount: { gt: 0 } }, { concessionAmount: { gt: 0 } }, { lateFeeAmount: { gt: 0 } }] },
    }),
    prisma.libraryLoan.count({ where }),
    prisma.certificate.count({ where }),
    prisma.certificateRequest.count({ where }),
    prisma.concessionRequest.count({ where }),
    prisma.studentPromotion.count({ where }),
    prisma.studentLeaveRequest.count({ where }),
    prisma.conductRecord.count({ where }),
    prisma.ptmBooking.count({ where }),
    prisma.message.count({ where }),
    prisma.transportTripStudent.count({ where }),
  ]);
  const labels = [
    "attendance record(s)",
    "exam mark(s)",
    "report card remark(s)",
    "co-scholastic grade(s)",
    "homework submission(s)",
    "fee payment(s)",
    "online payment attempt(s)",
    "paid or adjusted fee item(s)",
    "library loan(s)",
    "certificate(s)",
    "certificate request(s)",
    "concession request(s)",
    "promotion record(s)",
    "leave request(s)",
    "conduct record(s)",
    "PTM booking(s)",
    "message(s)",
    "transport trip record(s)",
  ];
  return describe(labels.map((label, i) => [label, counts[i]]));
}

/** What stops this staff member being deleted, as readable text, or null when nothing does. */
export async function staffDeletionBlockers(staffId: string): Promise<string | null> {
  const where = { staffId };
  const counts = await prisma.$transaction([
    prisma.staffAttendance.count({ where }),
    prisma.timetableSlot.count({ where }),
    prisma.section.count({ where: { classTeacherId: staffId } }),
    prisma.leaveRequest.count({ where }),
    prisma.payslip.count({ where }),
    prisma.lessonPlan.count({ where }),
    prisma.classObservation.count({ where }),
    prisma.substitution.count({ where: { OR: [{ absentStaffId: staffId }, { substituteStaffId: staffId }] } }),
    prisma.libraryLoan.count({ where }),
    prisma.ptmBooking.count({ where }),
    prisma.syllabusTopic.count({ where: { completedById: staffId } }),
  ]);
  const labels = [
    "attendance record(s)",
    "timetable lesson(s)",
    "class teacher assignment(s)",
    "leave request(s)",
    "payslip(s)",
    "lesson plan(s)",
    "classroom observation(s)",
    "substitution(s)",
    "library loan(s)",
    "PTM booking(s)",
    "completed syllabus topic(s)",
  ];
  return describe(labels.map((label, i) => [label, counts[i]]));
}

export function isForeignKeyError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003";
}

/**
 * Removes logins left without an owner. A login that other records still point
 * to (it sent a message, created something) can't be deleted, so it is switched
 * off instead — either way nobody can sign in with it.
 */
export async function removeOrphanLogins(userIds: string[]): Promise<void> {
  for (const id of userIds) {
    try {
      await prisma.user.delete({ where: { id } });
    } catch (err) {
      if (!isForeignKeyError(err)) throw err;
      await prisma.user.update({ where: { id }, data: { isActive: false } });
    }
  }
}
