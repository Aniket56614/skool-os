"use client";

import Link from "next/link";
import { DataTable, exportHref, type DataColumn } from "@/components/tables/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { PhoneText } from "@/components/shared/phone-text";

export type StaffRow = {
  id: string;
  name: string;
  employeeId: string;
  designation: string;
  department: string | null;
  roleLabel: string;
  status: string;
  email: string | null;
  phone: string | null;
  joiningDate: string; // ISO
  photoUrl: string | null;
};

const COLUMNS: DataColumn<StaffRow>[] = [
  {
    id: "name",
    header: "Name",
    sortField: "name",
    hideable: false,
    cell: (r) => (
      <Link href={`/staff/${r.id}`} className="group/name flex items-center gap-3">
        <PersonAvatar name={r.name} photoUrl={r.photoUrl} />
        <span className="min-w-0">
          <span className="block font-medium group-hover/name:underline">{r.name}</span>
          {r.email ? <span className="block text-xs text-subtle-foreground">{r.email}</span> : null}
        </span>
      </Link>
    ),
  },
  { id: "employeeId", header: "Employee ID", sortField: "employeeId", cell: (r) => <span className="font-mono text-xs text-muted-foreground">{r.employeeId}</span> },
  { id: "designation", header: "Designation", cell: (r) => r.designation },
  { id: "department", header: "Department", cell: (r) => <span className="text-muted-foreground">{r.department ?? "—"}</span> },
  { id: "role", header: "Role", cell: (r) => <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{r.roleLabel}</span> },
  { id: "phone", header: "Phone", defaultVisible: false, cell: (r) => <span className="text-muted-foreground tabular-nums">{r.phone ? <PhoneText phone={r.phone} /> : "—"}</span> },
  {
    id: "joiningDate",
    header: "Joined",
    sortField: "joiningDate",
    defaultVisible: false,
    cell: (r) => <span className="text-muted-foreground tabular-nums">{new Date(r.joiningDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>,
  },
];

const SORT_OPTIONS = [
  { value: "createdAt:desc", label: "Recently added" },
  { value: "name:asc", label: "Name (A–Z)" },
  { value: "name:desc", label: "Name (Z–A)" },
  { value: "employeeId:asc", label: "Employee ID" },
  { value: "joiningDate:desc", label: "Recently joined" },
];

export function StaffTable({
  rows,
  toolbar,
  empty,
  exportQuery,
}: {
  rows: StaffRow[];
  toolbar: React.ReactNode;
  empty: React.ReactNode;
  /** Current filters as a query string, for the export. */
  exportQuery: string;
}) {
  return (
    <DataTable
      rows={rows}
      columns={COLUMNS}
      getRowId={(r) => r.id}
      rowHref={(r) => `/staff/${r.id}`}
      storageKey="staff"
      exportHref={(ids) => exportHref("/api/staff/export", exportQuery, ids)}
      defaultSort="createdAt:desc"
      sortOptions={SORT_OPTIONS}
      toolbar={toolbar}
      empty={empty}
      mobileCard={(r) => (
        <div className="flex items-center gap-3">
          <PersonAvatar name={r.name} photoUrl={r.photoUrl} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{r.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {r.designation}
              {r.department ? ` · ${r.department}` : ""}
            </p>
          </div>
          <StatusBadge status={r.status} dot={false} />
        </div>
      )}
    />
  );
}
