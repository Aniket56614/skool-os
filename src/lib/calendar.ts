import "server-only";

import type { EventAudience, SchoolEventType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";
import { familyStudents } from "@/lib/family";
import { dayKey } from "@/lib/school-day";

export const EVENT_TYPE_LABELS: Record<SchoolEventType, string> = {
  GENERAL: "Event",
  MEETING: "Meeting",
  SPORTS: "Sports",
  CULTURAL: "Cultural",
  CELEBRATION: "Celebration",
  COMPETITION: "Competition",
  TRIP: "Trip / excursion",
  OTHER: "Other",
};

export const AUDIENCE_LABELS: Record<EventAudience, string> = {
  EVERYONE: "Everyone",
  STAFF: "Staff only",
  FAMILIES: "Parents & students",
};

export type CalendarKind = "event" | "holiday" | "exam" | "ptm" | "fee";

export type CalendarItem = {
  id: string;
  kind: CalendarKind;
  title: string;
  /** "YYYY-MM-DD", inclusive. */
  start: string;
  end: string;
  startTime?: string | null;
  endTime?: string | null;
  label: string;
  location?: string | null;
  description?: string | null;
  href?: string;
  /** Only school events can be edited from the calendar. */
  event?: {
    type: SchoolEventType;
    audience: EventAudience;
    classIds: string[];
  };
};

export const KIND_LABELS: Record<CalendarKind, string> = {
  event: "Events",
  holiday: "Holidays",
  exam: "Exams",
  ptm: "Parent–teacher meetings",
  fee: "Fee due dates",
};

/**
 * Everything on the school calendar between two dates, limited to what the
 * viewer is invited to: families see whole-school and family events (and
 * class events for their children's classes), their children's exams, PTMs
 * and their own fee due dates; staff see every event plus the school-wide
 * exam, PTM and fee schedule their permissions cover.
 */
export async function loadCalendar(session: SessionPayload, from: Date, to: Date): Promise<CalendarItem[]> {
  const schoolId = session.schoolId!;
  const family = session.role === "PARENT" || session.role === "STUDENT";
  const children = family ? await familyStudents(session) : [];
  const classIds = [...new Set(children.map((c) => c.classId))];
  const sectionIds = [...new Set(children.map((c) => c.sectionId))];
  const overlaps = { startDate: { lte: to }, endDate: { gte: from } };

  const canExams = roleCan(session, "exams.view");
  const canPtm = roleCan(session, "ptm.manage") || roleCan(session, "ptm.conduct") || roleCan(session, "ptm.book");
  const canFees = roleCan(session, "fees.view");

  const [events, holidays, exams, ptms, fees] = await Promise.all([
    prisma.schoolEvent.findMany({
      where: {
        schoolId,
        ...overlaps,
        ...(family
          ? { audience: { in: ["EVERYONE", "FAMILIES"] }, OR: [{ classIds: { isEmpty: true } }, { classIds: { hasSome: classIds } }] }
          : {}),
      },
      orderBy: [{ startDate: "asc" }, { startTime: "asc" }],
    }),
    prisma.holiday.findMany({ where: { schoolId, date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    canExams
      ? prisma.exam.findMany({
          where: { schoolId, status: { not: "DRAFT" }, ...overlaps, ...(family ? { subjects: { some: { classId: { in: classIds } } } } : {}) },
          select: { id: true, name: true, startDate: true, endDate: true, examType: true },
        })
      : Promise.resolve([]),
    canPtm
      ? prisma.ptmSession.findMany({
          where: {
            schoolId,
            date: { gte: from, lte: to },
            ...(family ? { OR: [{ sectionIds: { isEmpty: true } }, { sectionIds: { hasSome: sectionIds } }] } : {}),
          },
          select: { id: true, title: true, date: true, startTime: true, endTime: true, instructions: true },
        })
      : Promise.resolve([]),
    canFees
      ? family
        ? prisma.studentFeeItem.groupBy({
            by: ["dueDate", "installmentLabel"],
            where: { schoolId, studentId: { in: children.map((c) => c.id) }, dueDate: { gte: from, lte: to }, status: { in: ["PENDING", "PARTIAL", "OVERDUE"] } },
          })
        : prisma.feeStructureItem.groupBy({
            by: ["dueDate", "installmentLabel"],
            where: { feeStructure: { schoolId }, dueDate: { gte: from, lte: to } },
          })
      : Promise.resolve([]),
  ]);

  const items: CalendarItem[] = [
    ...events.map((e) => ({
      id: e.id,
      kind: "event" as const,
      title: e.title,
      start: dayKey(e.startDate),
      end: dayKey(e.endDate),
      startTime: e.startTime,
      endTime: e.endTime,
      label: EVENT_TYPE_LABELS[e.type],
      location: e.location,
      description: e.description,
      event: { type: e.type, audience: e.audience, classIds: e.classIds },
    })),
    ...holidays.map((h) => ({ id: h.id, kind: "holiday" as const, title: h.name, start: dayKey(h.date), end: dayKey(h.date), label: "Holiday" })),
    ...exams.map((e) => ({
      id: e.id,
      kind: "exam" as const,
      title: e.name,
      start: dayKey(e.startDate),
      end: dayKey(e.endDate),
      label: e.examType ?? "Exam",
      href: `/exams/${e.id}`,
    })),
    ...ptms.map((p) => ({
      id: p.id,
      kind: "ptm" as const,
      title: p.title,
      start: dayKey(p.date),
      end: dayKey(p.date),
      startTime: p.startTime,
      endTime: p.endTime,
      label: "Parent–teacher meeting",
      description: p.instructions,
      href: `/ptm/${p.id}`,
    })),
    ...fees.map((f) => ({
      id: `fee:${dayKey(f.dueDate)}:${f.installmentLabel}`,
      kind: "fee" as const,
      title: `Fees due: ${f.installmentLabel}`,
      start: dayKey(f.dueDate),
      end: dayKey(f.dueDate),
      label: "Fee due date",
      href: "/fees",
    })),
  ];
  return items.sort((a, b) => a.start.localeCompare(b.start) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
}
