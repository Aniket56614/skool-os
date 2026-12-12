import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import type { Prisma, StudentStatus } from "@prisma/client";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { StudentFilters } from "@/components/students/student-filters";
import { Button } from "@/components/ui/button";
import { StudentsTable } from "@/components/students/students-table";
import { ParentLoginsDialog } from "@/components/students/parent-logins";
import { GraduationCap, IdCard, Plus, Upload } from "lucide-react";

const PAGE_SIZE = 15;

export default async function StudentsPage({ searchParams }: PageProps<"/students">) {
  const session = await requirePermission("students.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;

  const q = typeof sp.q === "string" ? sp.q : "";
  const status = typeof sp.status === "string" ? sp.status : "ALL";
  const classId = typeof sp.classId === "string" ? sp.classId : "ALL";
  const sectionId = typeof sp.sectionId === "string" ? sp.sectionId : "ALL";
  const sort = typeof sp.sort === "string" ? sp.sort : "createdAt:desc";
  const page = Math.max(1, Number(sp.page) || 1);
  // "this-month" = admitted since the 1st (UTC), matching the dashboard's admissions count.
  const admitted = sp.admitted === "this-month" ? "this-month" : null;
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [sortField, sortDir] = sort.split(":") as [string, "asc" | "desc"];
  const orderBy: Prisma.StudentOrderByWithRelationInput | Prisma.StudentOrderByWithRelationInput[] =
    sortField === "name"
      ? [{ firstName: sortDir }, { lastName: sortDir }]
      : sortField === "admissionNumber"
        ? { admissionNumber: sortDir }
        : sortField === "admissionDate"
          ? { admissionDate: sortDir }
          : { createdAt: sortDir };

  const where: Prisma.StudentWhereInput = {
    schoolId: session.schoolId,
    ...(status !== "ALL" ? { status: status as StudentStatus } : {}),
    ...(classId !== "ALL" ? { classId } : {}),
    ...(sectionId !== "ALL" ? { sectionId } : {}),
    ...(admitted ? { admissionDate: { gte: monthStart } } : {}),
    ...(q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
            { admissionNumber: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [students, total, classes, sections] = await Promise.all([
    prisma.student.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { class: true, section: true },
    }),
    prisma.student.count({ where }),
    prisma.schoolClass.findMany({ where: { schoolId: session.schoolId }, orderBy: { order: "asc" } }),
    prisma.section.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canManage = roleCan(session, "students.manage");
  const canImport = roleCan(session, "students.import");

  function buildHref(overrides: Record<string, string>) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "ALL") params.set("status", status);
    if (classId !== "ALL") params.set("classId", classId);
    if (sectionId !== "ALL") params.set("sectionId", sectionId);
    if (sort !== "createdAt:desc") params.set("sort", sort);
    if (admitted) params.set("admitted", admitted);
    if (page !== 1) params.set("page", String(page));
    for (const [k, v] of Object.entries(overrides)) {
      if (v === "") params.delete(k);
      else params.set(k, v);
    }
    return `/students?${params.toString()}`;
  }

  return (
    <div>
      <PageHeader
        title="Students"
        icon={GraduationCap}
        tone="blue"
        description={
          admitted ? (
            <>
              {total.toLocaleString("en-IN")} student{total === 1 ? "" : "s"} admitted this month ·{" "}
              <Link href={buildHref({ admitted: "", page: "" })} className="text-primary hover:underline">
                Show all students
              </Link>
            </>
          ) : (
            `${total.toLocaleString("en-IN")} student${total === 1 ? "" : "s"}${q || status !== "ALL" || classId !== "ALL" ? " match your filters" : " enrolled"}`
          )
        }
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/students/import">
                  <Upload className="h-4 w-4" /> Import
                </Link>
              </Button>
            ) : null}
            {canManage ? (
              <ParentLoginsDialog
                classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                sections={sections.map((s) => ({ id: s.id, name: s.name, classId: s.classId }))}
                initialClassId={classId !== "ALL" ? classId : ""}
                initialSectionId={sectionId !== "ALL" ? sectionId : ""}
              />
            ) : null}
            {canManage ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/students/id-cards${classId !== "ALL" ? `?classId=${classId}${sectionId !== "ALL" ? `&sectionId=${sectionId}` : ""}` : ""}`}>
                  <IdCard className="h-4 w-4" /> ID cards
                </Link>
              </Button>
            ) : null}
            {canManage ? (
              <Button asChild size="sm">
                <Link href="/students/new">
                  <Plus className="h-4 w-4" /> Add Student
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <StudentsTable
        exportQuery={new URLSearchParams({ q, status, classId, sectionId }).toString()}
        toolbar={
          <StudentFilters
            classes={classes.map((c) => ({ id: c.id, name: c.name }))}
            sections={sections.map((s) => ({ id: s.id, name: s.name, classId: s.classId }))}
          />
        }
        rows={students.map((s) => ({
          id: s.id,
          name: `${s.firstName} ${s.lastName}`,
          admissionNumber: s.admissionNumber,
          className: s.class.name,
          sectionName: s.section.name,
          gender: s.gender,
          admissionDate: s.admissionDate.toISOString(),
          status: s.status,
          photoUrl: s.photoUrl,
          rollNumber: s.rollNumber,
        }))}
        empty={
          <EmptyState
            icon={GraduationCap}
            tone="blue"
            bordered={false}
            title={q || status !== "ALL" || classId !== "ALL" ? "No students match these filters" : "No students yet"}
            description={
              q || status !== "ALL" || classId !== "ALL"
                ? "Try a different search, or clear the filters."
                : "Add your first student, or import a whole class from a spreadsheet."
            }
            action={
              canManage && !q && status === "ALL" && classId === "ALL" ? (
                <>
                  <Button asChild size="sm">
                    <Link href="/students/new">
                      <Plus /> Add Student
                    </Link>
                  </Button>
                  {canImport ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href="/students/import">
                        <Upload /> Import
                      </Link>
                    </Button>
                  ) : null}
                </>
              ) : undefined
            }
          />
        }
      />

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalItems={total}
        pageSize={PAGE_SIZE}
        buildHref={(p) => buildHref({ page: String(p) })}
      />
    </div>
  );
}
