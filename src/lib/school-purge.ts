import "server-only";

import { prisma } from "@/lib/db";

/**
 * Permanently deletes a school and every row that belongs to it. Run by the
 * daily purge job once a scheduled deletion's grace period has passed.
 *
 * Every school-scoped table cascades from School, but several intra-school
 * foreign keys are ON DELETE RESTRICT (attendance → markedBy user, student →
 * section, timetable slot → subject, …). Postgres can reject a single
 * cascading delete when it reaches those parents before their children, so the
 * rows holding RESTRICT references are removed first, children before parents.
 */
export async function purgeSchool(schoolId: string): Promise<void> {
  const school = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!school || school.isActive || !school.deletionScheduledAt || school.deletionScheduledAt.getTime() > Date.now()) return;

  const where = { schoolId };
  await prisma.$transaction(
    async (tx) => {
      await tx.pickupPass.deleteMany({ where });
      await tx.questionPaper.deleteMany({ where });
      await tx.questionBankItem.deleteMany({ where });
      await tx.taskComment.deleteMany({ where: { task: where } });
      await tx.attachment.deleteMany({ where });
      await tx.message.deleteMany({ where });
      await tx.studentAttendance.deleteMany({ where });
      await tx.staffAttendance.deleteMany({ where });
      await tx.timetableSlot.deleteMany({ where });
      await tx.studentTransport.deleteMany({ where });
      await tx.feePayment.deleteMany({ where });
      await tx.studentFeeItem.deleteMany({ where });
      await tx.feeStructure.deleteMany({ where });
      await tx.homework.deleteMany({ where });
      await tx.notice.deleteMany({ where });
      await tx.exam.deleteMany({ where });
      await tx.leaveRequest.deleteMany({ where });
      await tx.task.deleteMany({ where });
      await tx.student.deleteMany({ where });
      await tx.school.delete({ where: { id: schoolId } });
      // Its plan history survives (schoolId set null), so churn still counts.
      await tx.schoolPlanEvent.create({
        data: { schoolId: null, schoolName: school.name, kind: "DELETED", toPlan: school.plan, isTrial: school.planIsTrial, actorName: "Scheduled deletion" },
      });

      // Platform-level entry (schoolId null) so it isn't cascaded away with
      // the school's own audit log. Made by the scheduler, not a person.
      await tx.auditLog.create({
        data: {
          schoolId: null,
          userId: null,
          userName: "Scheduled deletion",
          userRole: "SYSTEM",
          action: "DELETE",
          entityType: "School",
          entityId: schoolId,
          entityLabel: school.name,
          previousValue: JSON.parse(JSON.stringify(school)),
          description: "School and all of its data permanently deleted after the 30-day grace period",
        },
      });
    },
    { timeout: 120_000 }
  );
}
