"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, Users } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type DriverStudentRow = {
  id: string;
  name: string;
  photoUrl: string | null;
  classLabel: string;
  stopName: string;
  pickupTime: string | null;
  dropTime: string | null;
  pickupStatus: string | null;
  dropStatus: string | null;
  contactName: string | null;
  contactPhone: string | null;
};

function stateBadge(status: string | null) {
  if (!status) return <span className="text-sm text-muted-foreground">Not recorded</span>;
  const labels: Record<string, string> = { PICKED_UP: "Picked up", NOT_BOARDING: "Not boarding", ABSENT: "Absent", DROPPED: "Dropped", NOT_DROPPED: "Not dropped" };
  return <StatusBadge status={status} label={labels[status] ?? status} />;
}

export function DriverStudentsList({ students }: { students: DriverStudentRow[] }) {
  const [query, setQuery] = useState("");
  const filtered = students.filter((student) => student.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{filtered.length} assigned student{filtered.length === 1 ? "" : "s"}</p>
        <label className="relative block w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <span className="sr-only">Search assigned students</span>
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search students" className="pl-9" />
        </label>
      </div>
      {filtered.length === 0 ? <EmptyState icon={Users} title={students.length ? "No matching students" : "No students assigned"} description={students.length ? "Try a different name." : "Your students will appear here after they are assigned to your route."} compact /> : (
        <div className="card-surface overflow-hidden">
          <Table>
            <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Pickup stop</TableHead><TableHead>Pickup</TableHead><TableHead>Drop</TableHead><TableHead>Family contact</TableHead></TableRow></TableHeader>
            <TableBody>
              {filtered.map((student) => (
                <TableRow key={student.id}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <PersonAvatar name={student.name} photoUrl={student.photoUrl} size="sm" />
                      <div className="min-w-0"><p className="font-medium">{student.name}</p><p className="text-xs text-muted-foreground">{student.classLabel}</p></div>
                    </div>
                  </TableCell>
                  <TableCell>{student.stopName}</TableCell>
                  <TableCell><div className="space-y-1"><span className="text-xs text-muted-foreground">{student.pickupTime ?? "Time not set"}</span>{stateBadge(student.pickupStatus)}</div></TableCell>
                  <TableCell><div className="space-y-1"><span className="text-xs text-muted-foreground">{student.dropTime ?? "Time not set"}</span>{stateBadge(student.dropStatus)}</div></TableCell>
                  <TableCell>
                    {student.contactPhone ? <div className="space-y-1"><p className="text-sm">{student.contactName ?? "Emergency contact"}</p><a className="text-sm font-medium text-primary hover:underline" href={`tel:${student.contactPhone.replace(/[^\d+]/g, "")}`}>Call contact</a></div> : <span className="text-sm text-muted-foreground">No phone on file</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="mt-4"><Button asChild><Link href="/transport/trips">Open trip attendance</Link></Button></div>
    </div>
  );
}
