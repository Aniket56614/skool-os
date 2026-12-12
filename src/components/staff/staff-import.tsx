"use client";

import { importStaff, type StaffImportResult, type StaffImportRow } from "@/actions/staff";
import { CsvImporter, type CsvNormalizer } from "@/components/shared/csv-importer";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toCsv } from "@/lib/import";
import { STAFF_COLUMNS } from "@/lib/import-columns";
import { KeyRound } from "lucide-react";

const normalize: CsvNormalizer<StaffImportRow> = (records, headers) => {
  const required = ["employeeId", "firstName", "lastName", "email", "phone", "role", "designation", "joiningDate"];
  const missing = required.filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    const labels = missing.map((k) => STAFF_COLUMNS.find((c) => c.key === k)?.label ?? k);
    return { rows: [], error: `Missing column(s): ${labels.join(", ")}. Use the template.` };
  }
  return {
    rows: records.map((r, i) => ({
      row: i + 2, // header is row 1
      employeeId: r.employeeId ?? "",
      firstName: r.firstName ?? "",
      lastName: r.lastName ?? "",
      email: r.email ?? "",
      phone: r.phone ?? "",
      role: r.role ?? "",
      designation: r.designation ?? "",
      department: r.department,
      gender: r.gender,
      dob: r.dob,
      joiningDate: r.joiningDate ?? "",
      subjects: r.subjects,
      address: r.address,
    })),
  };
};

function downloadCredentials(results: StaffImportResult[]) {
  const rows = [
    ["name", "email", "role", "tempPassword", "emailed"],
    ...results.flatMap((r) => r.credentials.map((c) => [c.name, c.email, c.role, c.tempPassword, c.emailSent ? "yes" : "no"])),
  ];
  const url = URL.createObjectURL(new Blob([`﻿${toCsv(rows)}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `staff-logins-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function StaffImport() {
  return (
    <CsvImporter<StaffImportRow, StaffImportResult>
      templateHref="/api/import-templates/staff"
      columns={STAFF_COLUMNS}
      noun="staff members"
      // Each login needs a password hash, which is deliberately slow; small chunks keep progress moving.
      chunkSize={20}
      instructions={
        <>
          <p>One row per staff member. Each person gets a login, and their temporary password is emailed to them. They must change it on first sign-in.</p>
          <p>
            <strong>role</strong>: TEACHER, ACCOUNTANT, HR_ADMIN, PRINCIPAL, VICE_PRINCIPAL, ACADEMIC_COORDINATOR,
            SCHOOL_ADMIN, TRANSPORT_MANAGER, DRIVER, LIBRARIAN or LAB_ASSISTANT. <strong>department</strong> and <strong>subjects</strong> (codes or
            names, separated by <code>;</code>) are optional but must already exist in School Setup. Dates can be
            YYYY-MM-DD or DD-MM-YYYY.
          </p>
        </>
      }
      normalize={normalize}
      previewColumns={[
        { header: "Employee ID", cell: (r) => r.employeeId },
        { header: "Name", cell: (r) => `${r.firstName} ${r.lastName}` },
        { header: "Email", cell: (r) => r.email },
        { header: "Role", cell: (r) => r.role },
        { header: "Designation", cell: (r) => r.designation },
      ]}
      onImport={importStaff}
      renderResultExtra={(results) => {
        const logins = results.flatMap((r) => r.credentials);
        const notEmailed = logins.filter((c) => !c.emailSent).length;
        return logins.length > 0 ? (
          <Alert>
            <KeyRound className="h-4 w-4" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {notEmailed === 0
                  ? `Login details were emailed to all ${logins.length} staff member(s).`
                  : `${notEmailed} of ${logins.length} login email(s) could not be sent. Download the temporary passwords now and share them. They won't be shown again.`}
              </span>
              <Button size="sm" variant="outline" onClick={() => downloadCredentials(results)}>
                Download logins
              </Button>
            </AlertDescription>
          </Alert>
        ) : null;
      }}
    />
  );
}
