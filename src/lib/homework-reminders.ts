import "server-only";

import { prisma } from "@/lib/db";
import { guardianUserIdsForStudents, notifyUsers } from "@/lib/notifications";
import { schoolTodayKey } from "@/lib/homework";

/**
 * The evening-before nudge: for every homework due tomorrow (school time)
 * that hasn't been reminded yet, notify each student who hasn't handed in,
 * plus their guardians. `reminderSentAt` makes reruns harmless.
 */
export async function runHomeworkReminders(schoolId: string, now = new Date()) {
  const tomorrow = new Date(Date.parse(schoolTodayKey("Asia/Kolkata", now)) + 86_400_000);
  const homeworks = await prisma.homework.findMany({
    where: { schoolId, dueDate: tomorrow, reminderSentAt: null },
    include: { subject: { select: { name: true } } },
  });

  let notified = 0;
  for (const hw of homeworks) {
    const pending = await prisma.student.findMany({
      where: { sectionId: hw.sectionId, status: "ACTIVE", homeworkSubmissions: { none: { homeworkId: hw.id, submittedAt: { not: null } } } },
      select: { id: true, userId: true },
    });
    if (pending.length > 0) {
      const guardianIds = await guardianUserIdsForStudents(pending.map((s) => s.id));
      const userIds = [...pending.flatMap((s) => (s.userId ? [s.userId] : [])), ...guardianIds];
      await notifyUsers({
        schoolId,
        category: "HOMEWORK",
        title: "Homework due tomorrow",
        body: `${hw.subject.name}: "${hw.title}" is due tomorrow and hasn't been handed in yet.`,
        userIds,
        familyOfStudentIds: pending.map((s) => s.id),
        relatedEntityType: "Homework",
        relatedEntityId: hw.id,
      });
      notified += userIds.length;
    }
    await prisma.homework.update({ where: { id: hw.id }, data: { reminderSentAt: now } });
  }
  return { homework: homeworks.length, notified };
}
