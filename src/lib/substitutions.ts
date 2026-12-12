import "server-only";

import { prisma } from "@/lib/db";
import { teachingStaffWhere } from "@/lib/teaching-staff";
import { addDays } from "@/lib/school-day";

export type CoverSlot = {
  slotId: string;
  periodId: string;
  periodName: string;
  periodOrder: number;
  startTime: string;
  endTime: string;
  classLabel: string;
  subjectId: string;
  subjectName: string;
  absentStaffId: string;
  absentName: string;
  absentReason: string;
  substitution: { id: string; staffId: string; name: string; note: string | null } | null;
  /** Free teachers for this period, best first. */
  candidates: { staffId: string; name: string; reason: string }[];
};

export type CoverDay = { yearId: string | null; absent: { staffId: string; name: string; reason: string; periods: number }[]; slots: CoverSlot[] };

/**
 * Everything needed to arrange cover on one date: who is away (approved
 * leave, or marked absent / on leave in staff attendance), every period of
 * theirs that day, and for each period the free teachers ranked by:
 * teaches the same subject → lightest load that day → fewest covers lately.
 */
export async function coverDay(schoolId: string, date: Date): Promise<CoverDay> {
  const year = await prisma.academicYear.findFirst({ where: { schoolId, isActive: true }, select: { id: true } });
  const dayOfWeek = date.getUTCDay();

  const [leave, attendance] = await Promise.all([
    prisma.leaveRequest.findMany({ where: { schoolId, status: "APPROVED", startDate: { lte: date }, endDate: { gte: date } }, include: { leaveType: true, staff: true } }),
    prisma.staffAttendance.findMany({ where: { schoolId, date, status: { in: ["ABSENT", "LEAVE"] } }, include: { staff: true } }),
  ]);
  const absentMap = new Map<string, { name: string; reason: string }>();
  for (const l of leave) absentMap.set(l.staffId, { name: `${l.staff.firstName} ${l.staff.lastName}`, reason: l.leaveType.name });
  for (const a of attendance) if (!absentMap.has(a.staffId)) absentMap.set(a.staffId, { name: `${a.staff.firstName} ${a.staff.lastName}`, reason: a.status === "LEAVE" ? "On leave" : "Absent" });
  if (!year || absentMap.size === 0) return { yearId: year?.id ?? null, absent: [...absentMap.entries()].map(([staffId, a]) => ({ staffId, ...a, periods: 0 })), slots: [] };

  const absentIds = [...absentMap.keys()];
  const [slots, subs, daySlots, teachers, recentSubs] = await Promise.all([
    prisma.timetableSlot.findMany({
      where: { schoolId, academicYearId: year.id, dayOfWeek, staffId: { in: absentIds }, period: { isBreak: false } },
      include: { period: true, subject: true, section: { include: { class: true } } },
    }),
    prisma.substitution.findMany({ where: { schoolId, date }, include: { substitute: { select: { firstName: true, lastName: true } } } }),
    prisma.timetableSlot.findMany({ where: { schoolId, academicYearId: year.id, dayOfWeek }, select: { staffId: true, periodId: true } }),
    prisma.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE", id: { notIn: absentIds }, ...teachingStaffWhere },
      select: { id: true, firstName: true, lastName: true, subjects: { select: { subjectId: true } } },
    }),
    prisma.substitution.groupBy({ by: ["substituteStaffId"], where: { schoolId, date: { gte: addDays(date, -30), lt: date } }, _count: { _all: true } }),
  ]);

  const busy = new Set(daySlots.map((s) => `${s.staffId}:${s.periodId}`));
  for (const s of subs) busy.add(`${s.substituteStaffId}:${s.periodId}`);
  const load = new Map<string, number>();
  for (const s of daySlots) load.set(s.staffId, (load.get(s.staffId) ?? 0) + 1);
  for (const s of subs) load.set(s.substituteStaffId, (load.get(s.substituteStaffId) ?? 0) + 1);
  const recent = new Map(recentSubs.map((r) => [r.substituteStaffId, r._count._all]));
  const subBySlot = new Map(subs.map((s) => [s.slotId, s]));

  const out: CoverSlot[] = slots
    .sort((a, b) => a.period.order - b.period.order || a.section.class.order - b.section.class.order)
    .map((slot) => {
      const sub = subBySlot.get(slot.id);
      const candidates = teachers
        .filter((t) => !busy.has(`${t.id}:${slot.periodId}`))
        .map((t) => ({ t, same: t.subjects.some((s) => s.subjectId === slot.subjectId), load: load.get(t.id) ?? 0, recent: recent.get(t.id) ?? 0 }))
        .sort((a, b) => Number(b.same) - Number(a.same) || a.load - b.load || a.recent - b.recent || a.t.firstName.localeCompare(b.t.firstName))
        .map(({ t, same, load: l, recent: r }) => ({
          staffId: t.id,
          name: `${t.firstName} ${t.lastName}`,
          reason: [same ? `teaches ${slot.subject.name}` : null, `${l} period${l === 1 ? "" : "s"} today`, r ? `${r} cover${r === 1 ? "" : "s"} this month` : null].filter(Boolean).join(" · "),
        }));
      const absent = absentMap.get(slot.staffId)!;
      return {
        slotId: slot.id,
        periodId: slot.periodId,
        periodName: slot.period.name,
        periodOrder: slot.period.order,
        startTime: slot.period.startTime,
        endTime: slot.period.endTime,
        classLabel: `${slot.section.class.name}-${slot.section.name}`,
        subjectId: slot.subjectId,
        subjectName: slot.subject.name,
        absentStaffId: slot.staffId,
        absentName: absent.name,
        absentReason: absent.reason,
        substitution: sub ? { id: sub.id, staffId: sub.substituteStaffId, name: `${sub.substitute.firstName} ${sub.substitute.lastName}`, note: sub.note } : null,
        candidates,
      };
    });

  return {
    yearId: year.id,
    absent: [...absentMap.entries()].map(([staffId, a]) => ({ staffId, ...a, periods: out.filter((s) => s.absentStaffId === staffId).length })).sort((a, b) => b.periods - a.periods),
    slots: out,
  };
}
