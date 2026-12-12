"use client";

import { importEquipment, importLabs, type EquipmentImportRow, type LabImportRow } from "@/actions/labs-import";
import type { LibraryImportResult } from "@/actions/library-import";
import { CsvImporter, type CsvNormalizer } from "@/components/shared/csv-importer";
import { createdUpdated } from "@/components/library/library-import";
import { LAB_COLUMNS, LAB_EQUIPMENT_COLUMNS, type ImportColumn } from "@/lib/import-columns";

function missingColumns(headers: string[], required: string[], columns: readonly ImportColumn[]) {
  const missing = required.filter((h) => !headers.includes(h));
  if (missing.length === 0) return undefined;
  return `Missing column(s): ${missing.map((k) => columns.find((c) => c.key === k)?.label ?? k).join(", ")}. Use the template or an exported file.`;
}

const normalizeLabs: CsvNormalizer<LabImportRow> = (records, headers) => {
  const error = missingColumns(headers, ["name", "type"], LAB_COLUMNS);
  if (error) return { rows: [], error };
  return {
    rows: records
      .map((r, i) => ({
        row: i + 2, // header is row 1
        name: r.name ?? "",
        type: r.type ?? "",
        location: r.location,
        capacity: r.capacity,
        inCharge: r.inCharge,
        status: r.status,
        notes: r.notes,
      }))
      .filter((r) => r.name || r.type),
  };
};

const normalizeEquipment: CsvNormalizer<EquipmentImportRow> = (records, headers) => {
  const error = missingColumns(headers, ["lab", "item", "quantity"], LAB_EQUIPMENT_COLUMNS);
  if (error) return { rows: [], error };
  return {
    rows: records
      .map((r, i) => ({
        row: i + 2,
        lab: r.lab ?? "",
        item: r.item ?? "",
        quantity: r.quantity ?? "",
        damaged: r.damaged,
        lastChecked: r.lastChecked,
        notes: r.notes,
      }))
      .filter((r) => r.lab || r.item),
  };
};

export function LabImport() {
  return (
    <CsvImporter<LabImportRow, LibraryImportResult>
      templateHref="/api/labs/export?type=labs&template=1"
      columns={LAB_COLUMNS}
      noun="labs"
      instructions={
        <>
          <p>
            One row per lab, in the same columns as <strong>Export</strong>. A lab whose name already exists is <strong>updated</strong>.
          </p>
          <p>
            <strong>Type</strong>: Computer, Physics, Chemistry, Biology, Language or Other. <strong>In-charge Employee ID</strong> must
            be an active teacher or lab assistant; they can then manage only that lab. <strong>Status</strong>: Open or Closed (blank =
            Open).
          </p>
        </>
      }
      normalize={normalizeLabs}
      previewColumns={[
        { header: "Lab", cell: (r) => r.name },
        { header: "Type", cell: (r) => r.type },
        { header: "In-charge", cell: (r) => r.inCharge || "—" },
        { header: "Status", cell: (r) => r.status || "Open" },
      ]}
      onImport={importLabs}
      renderResultExtra={createdUpdated}
    />
  );
}

export function EquipmentImport({ ownLabsOnly }: { ownLabsOnly: boolean }) {
  return (
    <CsvImporter<EquipmentImportRow, LibraryImportResult>
      templateHref="/api/labs/export?type=equipment&template=1"
      columns={LAB_EQUIPMENT_COLUMNS}
      noun="equipment items"
      instructions={
        <>
          <p>
            One row per item, in the same columns as <strong>Export</strong>. <strong>Lab Name</strong> must match an existing lab, and an
            item already listed in that lab is <strong>updated</strong> rather than added twice.
          </p>
          <p>
            <strong>Damaged</strong> is how many of the <strong>Quantity</strong> don&apos;t work (blank = 0).
            {ownLabsOnly ? " Rows for labs you are not in charge of are skipped." : ""}
          </p>
        </>
      }
      normalize={normalizeEquipment}
      previewColumns={[
        { header: "Lab", cell: (r) => r.lab },
        { header: "Item", cell: (r) => r.item },
        { header: "Quantity", cell: (r) => r.quantity },
        { header: "Damaged", cell: (r) => r.damaged || "0" },
      ]}
      onImport={importEquipment}
      renderResultExtra={createdUpdated}
    />
  );
}
