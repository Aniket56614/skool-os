import "server-only";

import type { Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * Cross-school people search for Super Admins (Find a Person and the command
 * palette): parents, students, staff and profile-less logins, by name,
 * phone, email, admission number or employee ID.
 */

export type PersonKind = "parent" | "student" | "staff" | "login";

export type PersonLogin = { id: string; email: string; role: UserRole; isActive: boolean; lastLoginAt: Date | null };

export type PersonHit = {
  key: string;
  kind: PersonKind;
  name: string;
  /** "Mother", "Inactive", … */
  note: string | null;
  details: string[];
  school: { id: string; name: string };
  login: PersonLogin | null;
};

/** Every word must match the first or last name, so "anita sharma" finds Anita Sharma. */
function nameFilter(q: string): Prisma.StaffWhereInput & Prisma.StudentWhereInput & Prisma.GuardianWhereInput {
  const words = q.split(/\s+/).filter(Boolean).slice(0, 4);
  return {
    AND: words.map((w) => ({ OR: [{ firstName: { contains: w, mode: "insensitive" as const } }, { lastName: { contains: w, mode: "insensitive" as const } }] })),
  };
}

const LOGIN_SELECT = { id: true, email: true, role: true, isActive: true, lastLoginAt: true } as const;
const SCHOOL_SELECT = { select: { id: true, name: true } } as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** A phone number typed with or without +91, spaces or a leading 0: its last 10 digits; null for anything else. */
export function phoneQuery(q: string): string | null {
  const digits = q.replace(/\D/g, "");
  return digits.length >= 6 && digits.length >= q.replace(/[\s+()-]/g, "").length ? digits.slice(-10) : null;
}

/** Up to `limit` matches of each kind (four small queries in parallel). */
export async function searchPeople(raw: string, limit = 25): Promise<PersonHit[]> {
  const q = raw.trim();
  const phone = phoneQuery(q);
  const text = { contains: q, mode: "insensitive" as const };

  const staffWhere: Prisma.StaffWhereInput = phone ? { phone: { contains: phone } } : { OR: [nameFilter(q), { email: text }, { employeeId: text }] };
  const studentWhere: Prisma.StudentWhereInput = phone
    ? { OR: [{ phone: { contains: phone } }, { emergencyContactPhone: { contains: phone } }] }
    : { OR: [nameFilter(q), { email: text }, { admissionNumber: text }] };
  const guardianWhere: Prisma.GuardianWhereInput = phone ? { phone: { contains: phone } } : { OR: [nameFilter(q), { email: text }] };
  // Logins without a profile (or found by their sign-in email/phone only).
  const userWhere: Prisma.UserWhereInput = {
    schoolId: { not: null },
    staff: null,
    student: null,
    guardian: null,
    ...(phone ? { phone: { contains: phone } } : { OR: [{ email: text }, { name: text }] }),
  };

  const [staff, students, guardians, users] = await Promise.all([
    prisma.staff.findMany({ where: staffWhere, take: limit, include: { school: SCHOOL_SELECT, user: { select: LOGIN_SELECT } } }),
    prisma.student.findMany({
      where: studentWhere,
      take: limit,
      include: { school: SCHOOL_SELECT, user: { select: LOGIN_SELECT }, section: { select: { name: true, class: { select: { name: true } } } } },
    }),
    prisma.guardian.findMany({
      where: guardianWhere,
      take: limit,
      include: {
        school: SCHOOL_SELECT,
        user: { select: LOGIN_SELECT },
        students: { take: 4, select: { student: { select: { firstName: true, lastName: true } } } },
      },
    }),
    prisma.user.findMany({ where: userWhere, take: limit, select: { ...LOGIN_SELECT, name: true, phone: true, school: SCHOOL_SELECT } }),
  ]);

  return [
    ...guardians.map((g) => ({
      key: `g:${g.id}`,
      kind: "parent" as const,
      name: `${g.firstName} ${g.lastName}`,
      note: cap(g.relation),
      details: [g.students.length ? `Parent of ${g.students.map((s) => `${s.student.firstName} ${s.student.lastName}`).join(", ")}` : null, g.phone, g.email].filter(Boolean) as string[],
      school: g.school,
      login: g.user,
    })),
    ...students.map((s) => ({
      key: `s:${s.id}`,
      kind: "student" as const,
      name: `${s.firstName} ${s.lastName}`,
      note: s.status === "ACTIVE" ? null : cap(s.status),
      details: [`${s.section.class.name} ${s.section.name}`, s.admissionNumber, s.phone, s.email].filter(Boolean) as string[],
      school: s.school,
      login: s.user,
    })),
    ...staff.map((s) => ({
      key: `t:${s.id}`,
      kind: "staff" as const,
      name: `${s.firstName} ${s.lastName}`,
      note: s.employmentStatus === "ACTIVE" ? null : cap(s.employmentStatus),
      details: [s.employeeId, s.phone, s.email].filter(Boolean) as string[],
      school: s.school,
      login: s.user,
    })),
    ...users.map((u) => ({
      key: `u:${u.id}`,
      kind: "login" as const,
      name: u.name ?? u.email,
      note: null,
      details: [u.email, u.phone].filter(Boolean) as string[],
      school: u.school!,
      login: u,
    })),
  ];
}
