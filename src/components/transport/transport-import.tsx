"use client";

import { importTransportStudents, type TransportStudentImportRow } from "@/actions/transport-import";
import type { LibraryImportResult } from "@/actions/library-import";
import { CsvImporter, type CsvNormalizer } from "@/components/shared/csv-importer";
import { createdUpdated } from "@/components/library/library-import";
import { TRANSPORT_STUDENT_COLUMNS } from "@/lib/import-columns";

const REQUIRED = ["admissionNumber", "route", "stop"];

const normalize: CsvNormalizer<TransportStudentImportRow> = (records, headers) => {
  const missing = REQUIRED.filter((k) => !headers.includes(k));
  if (missing.length > 0) {
    const labels = missing.map((k) => TRANSPORT_STUDENT_COLUMNS.find((c) => c.key === k)?.label ?? k);
    return { rows: [], error: `Missing column(s): ${labels.join(", ")}. Use the template or an exported file.` };
  }
  return {
    rows: records
      .map((r, i) => ({ row: i + 2, admissionNumber: r.admissionNumber ?? "", route: r.route ?? "", stop: r.stop ?? "" }))
      .filter((r) => r.admissionNumber || r.route || r.stop),
  };
};

export function TransportStudentImport() {
  return (
    <CsvImporter<TransportStudentImportRow, LibraryImportResult>
      templateHref="/api/transport/students?template=1"
      columns={TRANSPORT_STUDENT_COLUMNS}
      noun="transport assignments"
      instructions={
        <>
          <p>
            One row per student, in the same columns as <strong>Export</strong>. Only <strong>Admission Number</strong>,{" "}
            <strong>Route</strong> and <strong>Stop</strong> are read; class, bus, driver and times come from the route when you export,
            so you can leave them blank.
          </p>
          <p>
            <strong>Route</strong> and <strong>Stop</strong> must match the names on the Transport pages (a stop can also be given by its
            number on the route). A student already on transport is <strong>moved</strong> to the new route or stop. Rows that would put
            a bus over its seats are skipped.
          </p>
        </>
      }
      normalize={normalize}
      previewColumns={[
        { header: "Admission No.", cell: (r) => r.admissionNumber },
        { header: "Route", cell: (r) => r.route },
        { header: "Stop", cell: (r) => r.stop },
      ]}
      onImport={importTransportStudents}
      renderResultExtra={createdUpdated}
    />
  );
}
