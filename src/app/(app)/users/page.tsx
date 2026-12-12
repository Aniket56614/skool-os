import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { ROLE_LABELS } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shared/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleUserActiveButton } from "@/components/users/toggle-user-active-button";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { EmptyState } from "@/components/shared/empty-state";
import { SortMenu } from "@/components/shared/sort-menu";
import { readSort } from "@/lib/sort";
import { UserCog } from "lucide-react";

const SORT_OPTIONS = [
  { value: "createdAt:desc", label: "Recently added" },
  { value: "name:asc", label: "Name (A–Z)" },
  { value: "name:desc", label: "Name (Z–A)" },
];

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Deactivated" },
  { value: "never", label: "Never signed in" },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

/** "Today", "3 days ago", "5 Sep" — the full timestamp goes in a tooltip. */
function lastSeen(date: Date | null) {
  if (!date) return "Never signed in";
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: days > 300 ? "numeric" : undefined,
  });
}

export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  const session = await requirePermission("users.manage");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const sort = readSort(sp.sort, ["createdAt", "name"], "createdAt:desc");
  const status: StatusFilter = STATUS_FILTERS.some((f) => f.value === sp.status) ? (sp.status as StatusFilter) : "all";

  const allUsers = await prisma.user.findMany({
    where: { schoolId: session.schoolId },
    include: {
      staff: true,
      guardian: {
        select: { firstName: true, lastName: true, photoUrl: true, students: { select: { student: { select: { firstName: true, lastName: true } } } } },
      },
      student: { select: { firstName: true, lastName: true, photoUrl: true, class: { select: { name: true } }, section: { select: { name: true } } } },
    },
    orderBy: sort.field === "name" ? [{ staff: { firstName: sort.dir } }, { staff: { lastName: sort.dir } }, { email: sort.dir }] : { createdAt: sort.dir },
  });

  // One query feeds both the counts and the filtered list.
  const matches = (u: (typeof allUsers)[number], f: StatusFilter) => f === "all" || (f === "active" ? u.isActive : f === "inactive" ? !u.isActive : !u.lastLoginAt);
  const counts = Object.fromEntries(STATUS_FILTERS.map((f) => [f.value, allUsers.filter((u) => matches(u, f.value)).length])) as Record<StatusFilter, number>;
  const users = allUsers
    .filter((u) => matches(u, status))
    .map((u) => ({
      ...u,
      name: (() => {
        const p = u.staff ?? u.guardian ?? u.student;
        return p ? `${p.firstName} ${p.lastName}` : u.email;
      })(),
      photoUrl: (u.staff ?? u.guardian ?? u.student)?.photoUrl ?? null,
      // Who a family login belongs to, shown in brackets after the name.
      family: u.guardian
        ? u.guardian.students.length
          ? `Parent of ${u.guardian.students.map((s) => `${s.student.firstName} ${s.student.lastName}`).join(", ")}`
          : "Parent"
        : u.student
          ? `Student, ${u.student.class.name}-${u.student.section.name}`
          : null,
      isSelf: u.id === session.userId,
    }));

  function filterHref(value: StatusFilter) {
    const params = new URLSearchParams();
    if (value !== "all") params.set("status", value);
    if (typeof sp.sort === "string") params.set("sort", sp.sort);
    const qs = params.toString();
    return qs ? `/users?${qs}` : "/users";
  }

  const youTag = <span className="rounded-md bg-primary/12 px-1.5 py-px text-[0.6875rem] font-medium text-primary">You</span>;

  return (
    <div>
      <PageHeader
        icon={UserCog}
        title="User Accounts"
        description={`${counts.active} of ${counts.all} account${counts.all === 1 ? "" : "s"} can sign in`}
        actions={<SortMenu options={SORT_OPTIONS} defaultValue="createdAt:desc" showLabel />}
      />

      <div className="surface overflow-hidden">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5 border-b px-3 py-2.5 sm:px-4">
          {STATUS_FILTERS.map((f) => {
            const selected = f.value === status;
            return (
              <Link
                key={f.value}
                href={filterHref(f.value)}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                  selected ? "bg-surface-raised text-foreground ring-1 ring-border-strong ring-inset" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                )}
              >
                {f.label}
                <span className={cn("tabular-nums", selected ? "text-primary" : "text-subtle-foreground")}>{counts[f.value]}</span>
              </Link>
            );
          })}
        </nav>

        {users.length === 0 ? (
          <EmptyState icon={UserCog} bordered={false} title="No accounts here" description={status === "all" ? "Accounts appear when staff are added or parents and students are given portal access." : "No accounts match this filter."} />
        ) : (
          <>
            {/* Phones: avatar + two lines, action on the right. */}
            <ul className="divide-y md:hidden">
              {users.map((u) => (
                <li key={u.id} className={cn("flex items-center gap-3 px-4 py-3", !u.isActive && "opacity-60")}>
                  <PersonAvatar name={u.name} photoUrl={u.photoUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[0.9375rem] font-medium">
                      <span className="min-w-0 break-words">{u.name}</span>
                      {u.isSelf ? youTag : null}
                    </p>
                    <p className="text-[0.8125rem] text-muted-foreground">
                      {ROLE_LABELS[u.role]} · {u.isActive ? lastSeen(u.lastLoginAt) : "Deactivated"}
                    </p>
                  </div>
                  {u.isSelf ? null : <ToggleUserActiveButton userId={u.id} isActive={u.isActive} />}
                </li>
              ))}
            </ul>

            <div className="max-md:hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-0 text-right">
                      <span className="sr-only">Action</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>
                        <div className={cn("flex items-center gap-3", !u.isActive && "opacity-60")}>
                          <PersonAvatar name={u.name} photoUrl={u.photoUrl} />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 font-medium">
                              <span className="truncate">
                                {u.name}
                                {u.family ? <span className="font-normal text-muted-foreground"> ({u.family})</span> : null}
                              </span>
                              {u.isSelf ? youTag : null}
                            </p>
                            {u.name !== u.email ? <p className="truncate text-xs text-subtle-foreground">{u.email}</p> : null}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{ROLE_LABELS[u.role]}</span>
                      </TableCell>
                      <TableCell className={cn("tabular-nums", u.lastLoginAt ? "text-muted-foreground" : "text-subtle-foreground")}>
                        <span title={u.lastLoginAt?.toLocaleString("en-IN")}>{lastSeen(u.lastLoginAt)}</span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={u.isActive ? "ACTIVE" : "INACTIVE"} label={u.isActive ? "Active" : "Deactivated"} />
                      </TableCell>
                      <TableCell className="text-right">{u.isSelf ? null : <ToggleUserActiveButton userId={u.id} isActive={u.isActive} />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
