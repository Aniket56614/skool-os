"use client";

import { useState } from "react";
import { importStaffAttendance, importStudentAttendance, type AttendanceImportRow } from "@/actions/attendance";
import { CsvImporter, type CsvNormalizer } from "@/components/shared/csv-importer";
import { Input } from "@/components/ui/input";
import { isBlankAttendanceCell, isDateHeader, parseImportDate } from "@/lib/import";

type Target = "students" | "staff";

const CONFIG = {
  students: { keyColumn: "admissionNumber", keyLabel: "Admission No.", template: "student-attendance", action: importStudentAttendance },
  staff: { keyColumn: "employeeId", keyLabel: "Employee ID", template: "staff-attendance", action: importStaffAttendance },
} as const;

/**
 * Accepts two layouts:
 *  - Register: one row per person, one column per day (what the template downloads).
 *  - List: one row per person per day, with `date` and `status` columns.
 * Both are flattened to one row per person per day. Blank register cells are
 * ignored so holidays and Sundays can simply be left empty.
 */
function makeNormalizer(keyColumn: string): CsvNormalizer<AttendanceImportRow> {
  return (records, headers) => {
    if (!headers.includes(keyColumn)) {
      return { rows: [], error: `Missing the "${keyColumn}" column. Use the template.` };
    }

    const rows: AttendanceImportRow[] = [];
    let register = false;
    if (headers.includes("date") && headers.includes("status")) {
      records.forEach((r, i) => {
        if (isBlankAttendanceCell(r.status)) return;
        rows.push({ row: i + 2, key: r[keyColumn] ?? "", date: r.date ?? "", status: r.status, remarks: r.remarks });
      });
    } else {
      const dateColumns = headers.filter(isDateHeader);
      if (dateColumns.length === 0) {
        return { rows: [], error: 'No date columns found. Add columns named like 2026-06-01, or use "date" and "status" columns.' };
      }
      register = true;
      records.forEach((r, i) => {
        for (const col of dateColumns) {
          if (isBlankAttendanceCell(r[col])) continue;
          rows.push({ row: i + 2, key: r[keyColumn] ?? "", date: col, status: r[col] });
        }
      });
    }

    const times = rows.map((r) => parseImportDate(r.date)?.getTime()).filter((t): t is number => t !== undefined);
    const fmt = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const people = new Set(rows.map((r) => r.key)).size;
    const summary =
      times.length > 0
        ? `${rows.length.toLocaleString("en-IN")} attendance mark(s) for ${people} ${people === 1 ? "person" : "people"}, ` +
          `${fmt(times.reduce((a, b) => Math.min(a, b)))} to ${fmt(times.reduce((a, b) => Math.max(a, b)))}${register ? " (register layout)" : ""}. Check these dates look right before importing.`
        : undefined;
    return { rows, summary };
  };
}

export function AttendanceImport({ target, defaultMonth }: { target: Target; defaultMonth: string }) {
  const config = CONFIG[target];
  const [month, setMonth] = useState(defaultMonth);

  return (
    <CsvImporter<AttendanceImportRow>
      templateHref={`/api/import-templates/${config.template}?month=${month}`}
      templateControls={
        <Input type="month" value={month} max={defaultMonth} onChange={(e) => setMonth(e.target.value)} className="h-9 w-44" />
      }
      noun="attendance marks"
      chunkSize={2000}
      instructions={
        <>
          <p>
            Pick a month and download the register. It already lists your {target === "students" ? "active students" : "staff"} with
            one column per day. Fill each cell with a code and upload it. Repeat for each month you want to bring in.
          </p>
          <p>
            <strong>P</strong> present · <strong>A</strong> absent · <strong>LT</strong> late · <strong>HD</strong> half day ·{" "}
            <strong>LV</strong> leave. Leave a cell blank for holidays or days with no record. Re-importing a day replaces what
            was there before.
            {target === "students" ? " Parents are not notified about imported absences." : null}
          </p>
        </>
      }
      normalize={makeNormalizer(config.keyColumn)}
      previewColumns={[
        { header: "Row", cell: (r) => r.row },
        { header: config.keyLabel, cell: (r) => r.key },
        { header: "Date", cell: (r) => r.date },
        { header: "Status", cell: (r) => r.status },
      ]}
      onImport={config.action}
    />
  );
}
