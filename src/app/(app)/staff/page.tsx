import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import type { EmploymentStatus, Prisma } from "@prisma/client";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { StaffFilters } from "@/components/staff/staff-filters";
import { Button } from "@/components/ui/button";
import { StaffTable } from "@/components/staff/staff-table";
import { Users, Plus, Upload } from "lucide-react";
import { ROLE_LABELS } from "@/lib/rbac";

const PAGE_SIZE = 15;

export default async function StaffPage({ searchParams }: PageProps<"/staff">) {
  const session = await requirePermission("staff.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;

  const q = typeof sp.q === "string" ? sp.q : "";
  const status = typeof sp.status === "string" ? sp.status : "ALL";
  const departmentId = typeof sp.departmentId === "string" ? sp.departmentId : "ALL";
  const sort = typeof sp.sort === "string" ? sp.sort : "createdAt:desc";
  const page = Math.max(1, Number(sp.page) || 1);

  const [sortField, sortDir] = sort.split(":") as [string, "asc" | "desc"];
  const orderBy: Prisma.StaffOrderByWithRelationInput | Prisma.StaffOrderByWithRelationInput[] =
    sortField === "name"
      ? [{ firstName: sortDir }, { lastName: sortDir }]
      : sortField === "employeeId"
        ? { employeeId: sortDir }
        : sortField === "joiningDate"
          ? { joiningDate: sortDir }
          : { createdAt: sortDir };

  const where: Prisma.StaffWhereInput = {
    schoolId: session.schoolId,
    ...(status !== "ALL" ? { employmentStatus: status as EmploymentStatus } : {}),
    ...(departmentId !== "ALL" ? { departmentId } : {}),
    ...(q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
            { employeeId: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [staff, total, departments] = await Promise.all([
    prisma.staff.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { department: true, user: true },
    }),
    prisma.staff.count({ where }),
    prisma.department.findMany({ where: { schoolId: session.schoolId }, orderBy: { name: "asc" } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canManage = roleCan(session, "staff.manage");

  function buildHref(overrides: Record<string, string>) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "ALL") params.set("status", status);
    if (departmentId !== "ALL") params.set("departmentId", departmentId);
    if (sort !== "createdAt:desc") params.set("sort", sort);
    if (page !== 1) params.set("page", String(page));
    for (const [k, v] of Object.entries(overrides)) {
      if (v === "") params.delete(k);
      else params.set(k, v);
    }
    return `/staff?${params.toString()}`;
  }

  return (
    <div>
      <PageHeader
        title="Staff"
        icon={Users}
        tone="violet"
        description={`${total} staff member${total === 1 ? "" : "s"}${q || status !== "ALL" || departmentId !== "ALL" ? " match your filters" : ""}`}
        actions={
          canManage ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href="/staff/import">
                  <Upload className="h-4 w-4" /> Import
                </Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/staff/new">
                  <Plus className="h-4 w-4" /> Add Staff
                </Link>
              </Button>
            </>
          ) : undefined
        }
      />

      <StaffTable
        exportQuery={new URLSearchParams({ q, status, departmentId }).toString()}
        toolbar={<StaffFilters departments={departments.map((d) => ({ id: d.id, name: d.name }))} />}
        rows={staff.map((s) => ({
          id: s.id,
          name: `${s.firstName} ${s.lastName}`,
          employeeId: s.employeeId,
          designation: s.designation,
          department: s.department?.name ?? null,
          roleLabel: ROLE_LABELS[s.user.role],
          status: s.employmentStatus,
          email: s.email ?? s.user.email,
          phone: s.phone,
          joiningDate: s.joiningDate.toISOString(),
          photoUrl: s.photoUrl,
        }))}
        empty={
          <EmptyState
            icon={Users}
            tone="violet"
            bordered={false}
            title={q || status !== "ALL" || departmentId !== "ALL" ? "No staff match these filters" : "No staff yet"}
            description={q || status !== "ALL" || departmentId !== "ALL" ? "Try a different search, or clear the filters." : "Add your first teacher or staff member to get started."}
            action={
              canManage && !q && status === "ALL" ? (
                <Button asChild size="sm">
                  <Link href="/staff/new">
                    <Plus /> Add Staff
                  </Link>
                </Button>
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
