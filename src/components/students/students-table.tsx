"use client";

import Link from "next/link";
import { DataTable, exportHref, type DataColumn } from "@/components/tables/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { PersonAvatar } from "@/components/shared/person-avatar";

export type StudentRow = {
  id: string;
  name: string;
  admissionNumber: string;
  className: string;
  sectionName: string;
  gender: string;
  admissionDate: string; // ISO
  status: string;
  photoUrl: string | null;
  rollNumber: string | null;
};

const SORT_OPTIONS = [
  { value: "createdAt:desc", label: "Recently added" },
  { value: "name:asc", label: "Name (A–Z)" },
  { value: "name:desc", label: "Name (Z–A)" },
  { value: "admissionNumber:asc", label: "Admission no." },
  { value: "admissionDate:desc", label: "Recently admitted" },
];

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const COLUMNS: DataColumn<StudentRow>[] = [
  {
    id: "name",
    header: "Student",
    sortField: "name",
    hideable: false,
    cell: (r) => (
      <Link href={`/students/${r.id}`} className="group/name flex items-center gap-3">
        <PersonAvatar name={r.name} photoUrl={r.photoUrl} />
        <span className="font-medium group-hover/name:underline">{r.name}</span>
      </Link>
    ),
  },
  { id: "admissionNumber", header: "Admission No.", sortField: "admissionNumber", cell: (r) => <span className="font-mono text-xs text-muted-foreground">{r.admissionNumber}</span> },
  { id: "class", header: "Class", cell: (r) => <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{r.className} · {r.sectionName}</span> },
  { id: "roll", header: "Roll No.", defaultVisible: false, cell: (r) => <span className="text-muted-foreground tabular-nums">{r.rollNumber ?? "—"}</span> },
  { id: "gender", header: "Gender", cell: (r) => <span className="text-muted-foreground capitalize">{r.gender.toLowerCase()}</span> },
  { id: "admissionDate", header: "Admitted", sortField: "admissionDate", cell: (r) => <span className="text-muted-foreground tabular-nums">{fmt(r.admissionDate)}</span> },
  { id: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
];

export function StudentsTable({
  rows,
  toolbar,
  empty,
  exportQuery,
}: {
  rows: StudentRow[];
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
      rowHref={(r) => `/students/${r.id}`}
      storageKey="students"
      exportHref={(ids) => exportHref("/api/students/export", exportQuery, ids)}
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
              {r.className}-{r.sectionName} · {r.admissionNumber}
            </p>
          </div>
          <StatusBadge status={r.status} dot={false} />
        </div>
      )}
    />
  );
}
