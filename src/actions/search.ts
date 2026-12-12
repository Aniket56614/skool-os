"use server";

import { prisma } from "@/lib/db";
import { assertAuthenticated } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { LAB_TYPE_LABELS } from "@/lib/labs";
import { classesLabel } from "@/lib/library";
import { searchPeople } from "@/lib/platform-people";
import { PLAN_LABELS } from "@/lib/plans";

export type SearchHit = {
  id: string;
  kind: "student" | "staff" | "class" | "book" | "lab" | "school" | "person";
  title: string;
  subtitle: string;
  href: string;
};

/**
 * Record search for the command palette. Read-only, scoped to the signed-in
 * user's school, and each entity type is only searched when the role could
 * already open that module's list page — so the palette never reveals more
 * than the regular UI does.
 */
export async function globalSearch(query: string): Promise<SearchHit[]> {
  const session = await assertAuthenticated();
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  if (!session.schoolId) return platformSearch(session, q);
  const schoolId = session.schoolId;

  const [students, staff, classes, books, labs] = await Promise.all([
    roleCan(session, "students.view")
      ? prisma.student.findMany({
          where: {
            schoolId,
            OR: [
              { firstName: { contains: q, mode: "insensitive" } },
              { lastName: { contains: q, mode: "insensitive" } },
              { admissionNumber: { contains: q, mode: "insensitive" } },
            ],
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            admissionNumber: true,
            class: { select: { name: true } },
            section: { select: { name: true } },
          },
          orderBy: { firstName: "asc" },
          take: 6,
        })
      : Promise.resolve([]),
    roleCan(session, "staff.view")
      ? prisma.staff.findMany({
          where: {
            schoolId,
            OR: [
              { firstName: { contains: q, mode: "insensitive" } },
              { lastName: { contains: q, mode: "insensitive" } },
              { employeeId: { contains: q, mode: "insensitive" } },
              { designation: { contains: q, mode: "insensitive" } },
            ],
          },
          select: { id: true, firstName: true, lastName: true, employeeId: true, designation: true },
          orderBy: { firstName: "asc" },
          take: 5,
        })
      : Promise.resolve([]),
    roleCan(session, "school.viewSetup")
      ? prisma.schoolClass.findMany({
          where: { schoolId, name: { contains: q, mode: "insensitive" } },
          select: { id: true, name: true, _count: { select: { sections: true } } },
          orderBy: { order: "asc" },
          take: 4,
        })
      : Promise.resolve([]),
    roleCan(session, "library.view")
      ? prisma.libraryBook.findMany({
          where: {
            schoolId,
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { author: { contains: q, mode: "insensitive" } },
              { isbn: { contains: q.replace(/-/g, ""), mode: "insensitive" } },
            ],
          },
          select: { id: true, title: true, author: true, totalCopies: true, section: { select: { name: true } }, classes: { select: { name: true, order: true } }, _count: { select: { loans: { where: { status: "ISSUED" } } } } },
          orderBy: { title: "asc" },
          take: 5,
        })
      : Promise.resolve([]),
    roleCan(session, "labs.view")
      ? prisma.lab.findMany({
          where: { schoolId, OR: [{ name: { contains: q, mode: "insensitive" } }, { location: { contains: q, mode: "insensitive" } }] },
          select: { id: true, name: true, type: true, location: true },
          orderBy: { name: "asc" },
          take: 4,
        })
      : Promise.resolve([]),
  ]);

  return [
    ...students.map((s) => ({
      id: s.id,
      kind: "student" as const,
      title: `${s.firstName} ${s.lastName}`,
      subtitle: `${s.admissionNumber} · ${s.class.name}-${s.section.name}`,
      href: `/students/${s.id}`,
    })),
    ...staff.map((s) => ({
      id: s.id,
      kind: "staff" as const,
      title: `${s.firstName} ${s.lastName}`,
      subtitle: `${s.employeeId} · ${s.designation}`,
      href: `/staff/${s.id}`,
    })),
    ...classes.map((c) => ({
      id: c.id,
      kind: "class" as const,
      title: c.name,
      subtitle: `${c._count.sections} section${c._count.sections === 1 ? "" : "s"}`,
      href: roleCan(session, "students.view") ? `/students?classId=${c.id}` : "/school-setup?tab=classes",
    })),
    ...books.map((b) => ({
      id: b.id,
      kind: "book" as const,
      title: b.title,
      subtitle: [b.author, b.section?.name, classesLabel(b.classes), `${Math.max(0, b.totalCopies - b._count.loans)} of ${b.totalCopies} available`].filter(Boolean).join(" · "),
      href: `/library/books?q=${encodeURIComponent(b.title)}`,
    })),
    ...labs.map((l) => ({
      id: l.id,
      kind: "lab" as const,
      title: l.name,
      subtitle: [LAB_TYPE_LABELS[l.type], l.location].filter(Boolean).join(" · "),
      href: `/labs/${l.id}`,
    })),
  ];
}

/**
 * The palette for Super Admins (who have no school): schools by name, city
 * or address, and, for those who handle support, people across every school.
 * Each school also offers a jump straight to its plan & billing tab.
 */
async function platformSearch(session: Awaited<ReturnType<typeof assertAuthenticated>>, q: string): Promise<SearchHit[]> {
  if (!roleCan(session, "platform.manageSchools")) return [];
  const canPeople = roleCan(session, "platform.support") && q.length >= 3;
  const canPlan = roleCan(session, "platform.plans") || roleCan(session, "platform.billing");
  const text = { contains: q, mode: "insensitive" as const };
  const [schools, people] = await Promise.all([
    prisma.school.findMany({
      where: { OR: [{ name: text }, { city: text }, { slug: text }, { email: text }, { tags: { has: q.toLowerCase() } }] },
      select: { id: true, name: true, city: true, state: true, plan: true, planIsTrial: true, isActive: true },
      orderBy: { name: "asc" },
      take: 5,
    }),
    canPeople ? searchPeople(q, 3) : Promise.resolve([]),
  ]);
  return [
    ...schools.flatMap((s) => {
      const where = [s.city, s.state].filter(Boolean).join(", ");
      const meta = [where, `${PLAN_LABELS[s.plan]}${s.planIsTrial ? " trial" : ""}`, s.isActive ? null : "inactive"].filter(Boolean).join(" · ");
      const hit: SearchHit = { id: s.id, kind: "school", title: s.name, subtitle: meta, href: `/platform/schools/${s.id}` };
      return canPlan
        ? [hit, { id: `${s.id}:plan`, kind: "school" as const, title: `Plan & billing · ${s.name}`, subtitle: "Extend the plan, change modules, raise an invoice", href: `/platform/schools/${s.id}?tab=plan` }]
        : [hit];
    }),
    ...people.slice(0, 6).map((p) => ({
      id: p.key,
      kind: "person" as const,
      title: p.name,
      subtitle: [p.kind === "parent" ? p.note : p.kind === "student" ? "Student" : p.kind === "staff" ? "Staff" : "Login", p.school.name, p.details[0]]
        .filter(Boolean)
        .join(" · "),
      href: `/platform/people?q=${encodeURIComponent(q)}`,
    })),
  ];
}
