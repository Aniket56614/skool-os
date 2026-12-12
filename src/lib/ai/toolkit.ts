import "server-only";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { roleCan, type Permission } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";

/**
 * Shared building blocks for the assistant's tools (see the SECURITY MODEL
 * note in ./tools). Every scope helper derives what a user may see from the
 * session, never from arguments the model supplies.
 */

export const MAX_LIST = 25;

export type Ctx = { session: SessionPayload; schoolId: string; today: Date };

export type ToolDef<S extends z.ZodType> = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: S;
  available: (session: SessionPayload) => boolean;
  run: (ctx: Ctx, args: z.infer<S>) => Promise<unknown>;
};

export function tool<S extends z.ZodType>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

export const isStaffRole = (s: SessionPayload) => s.role !== "PARENT" && s.role !== "STUDENT" && !!s.schoolId;
export const staffCan = (perm: Permission) => (s: SessionPayload) => isStaffRole(s) && roleCan(s, perm);
export const familyRole = (s: SessionPayload) => (s.role === "PARENT" || s.role === "STUDENT") && !!s.schoolId;
export const anyoneCan = (perm: Permission) => (s: SessionPayload) => !!s.schoolId && roleCan(s, perm);

export const noParams = { type: "object", properties: {}, additionalProperties: false };

/** JSON-schema + zod pair for the optional class/section filter many tools take. */
export const classParams = {
  class: { type: "string", description: "Class name, e.g. 'Class 5' or '5'. Omit for all classes." },
  section: { type: "string", description: "Section name, e.g. 'A'. Needs a class." },
};
export const classSchema = { class: z.string().trim().max(40).optional(), section: z.string().trim().max(20).optional() };

export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const parseDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

export function daysBefore(from: Date, n: number) {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() - n);
  return d;
}

export const daysAfter = (from: Date, n: number) => daysBefore(from, -n);

export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const round1 = (n: number) => Math.round(n * 10) / 10;
export const pct = (n: number, d: number) => (d > 0 ? round1((n / d) * 100) : null);
export const rupees = (n: unknown) => Math.round(Number(n ?? 0));
export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
export const classLabel = (s: { class: { name: string }; section: { name: string } }) => `${s.class.name} ${s.section.name}`;

/** Case/spacing-insensitive name match for things like "class 5" vs "Class 5" vs "5". */
const normalise = (s: string) => s.toLowerCase().replace(/\b(class|grade|std|standard)\b/g, "").replace(/[^a-z0-9]/g, "");

/** Splits a free-text person query into words so "riya sharma" matches first + last name. */
export function nameWhere(query: string) {
  const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  const like = (w: string) => ({ contains: w, mode: "insensitive" as const });
  return { AND: words.map((w) => ({ OR: [{ firstName: like(w) }, { lastName: like(w) }] })) };
}

/**
 * Resolves a class (and optional section) the model named into ids within the
 * user's school. Returns null when nothing was asked for, or an error string.
 */
export async function resolveClassFilter(
  ctx: Ctx,
  args: { class?: string; section?: string }
): Promise<{ classId: string; sectionId?: string; label: string } | { error: string } | null> {
  if (!args.class) return null;
  const classes = await prisma.schoolClass.findMany({
    where: { schoolId: ctx.schoolId },
    include: { sections: { select: { id: true, name: true } } },
  });
  const wanted = normalise(args.class);
  const cls = classes.find((c) => normalise(c.name) === wanted) ?? classes.find((c) => normalise(c.name).includes(wanted));
  if (!cls) return { error: `No class called "${args.class}". Classes are: ${classes.map((c) => c.name).join(", ")}.` };
  if (!args.section) return { classId: cls.id, label: cls.name };
  const sec = cls.sections.find((s) => normalise(s.name) === normalise(args.section!));
  if (!sec) return { error: `${cls.name} has no section "${args.section}". Sections: ${cls.sections.map((s) => s.name).join(", ")}.` };
  return { classId: cls.id, sectionId: sec.id, label: `${cls.name} ${sec.name}` };
}

// ---------------------------------------------------------------------------
// Scope helpers
// ---------------------------------------------------------------------------

/** Teachers see attendance only for sections where they are the class teacher (same rule as the attendance report). */
export async function attendanceSectionScope(ctx: Ctx): Promise<{ sectionId?: { in: string[] } }> {
  if (ctx.session.role !== "TEACHER") return {};
  const sections = await prisma.section.findMany({
    where: { schoolId: ctx.schoolId, classTeacherId: ctx.session.staffId ?? "none" },
    select: { id: true },
  });
  return { sectionId: { in: sections.map((s) => s.id) } };
}

/** (class, subject) pairs a teacher actually teaches, from the timetable. Non-teachers are unrestricted (null). */
export async function teachingPairs(ctx: Ctx): Promise<{ classId: string; subjectId: string }[] | null> {
  if (ctx.session.role !== "TEACHER") return null;
  const slots = await prisma.timetableSlot.findMany({
    where: { schoolId: ctx.schoolId, staffId: ctx.session.staffId ?? "none" },
    select: { subjectId: true, section: { select: { classId: true } } },
  });
  const seen = new Set<string>();
  const pairs: { classId: string; subjectId: string }[] = [];
  for (const s of slots) {
    const key = `${s.section.classId}:${s.subjectId}`;
    if (!seen.has(key)) {
      seen.add(key);
      pairs.push({ classId: s.section.classId, subjectId: s.subjectId });
    }
  }
  return pairs;
}

export async function currentAcademicYearId(schoolId: string): Promise<string | null> {
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { currentAcademicYearId: true } });
  if (school?.currentAcademicYearId) return school.currentAcademicYearId;
  const latest = await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" }, select: { id: true } });
  return latest?.id ?? null;
}

/** The students a parent (their children) or student (themself) may ask about. */
export async function linkedStudents(ctx: Ctx) {
  const include = { class: true, section: true } as const;
  if (ctx.session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: ctx.session.userId, schoolId: ctx.schoolId },
      include: { students: { include: { student: { include } } } },
    });
    return (guardian?.students ?? []).map((l) => l.student).filter((s) => s.status === "ACTIVE");
  }
  const self = await prisma.student.findFirst({ where: { userId: ctx.session.userId, schoolId: ctx.schoolId }, include });
  return self ? [self] : [];
}

export type LinkedStudent = Awaited<ReturnType<typeof linkedStudents>>[number];

/** Picks which of a family's linked students a question is about (by first name), or all of them. */
export async function familyStudents(ctx: Ctx, child?: string): Promise<LinkedStudent[]> {
  const students = await linkedStudents(ctx);
  if (!child) return students;
  const wanted = child.toLowerCase();
  const match = students.filter((s) => fullName(s).toLowerCase().includes(wanted));
  return match.length > 0 ? match : students;
}

export const childParams = { child: { type: "string", description: "Child's name, if the parent has more than one. Omit for all." } };
export const childSchema = { child: z.string().trim().max(60).optional() };

export function markPct(m: { marksObtained: unknown; examSubject: { maxMarks: unknown } }) {
  return (Number(m.marksObtained) / Number(m.examSubject.maxMarks)) * 100;
}

/** Students with this attendance status counted as attended (same weighting as the attendance reports). */
export function attendedScore(status: string) {
  if (status === "PRESENT" || status === "LATE") return 1;
  if (status === "HALF_DAY") return 0.5;
  return 0;
}
