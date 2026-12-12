"use client";

import {
  importFeePayments,
  importOpeningBalances,
  type FeePaymentImportRow,
  type OpeningBalanceImportRow,
} from "@/actions/fees";
import { CsvImporter, type CsvNormalizer } from "@/components/shared/csv-importer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function requireColumns(headers: string[], required: string[]): string | undefined {
  const missing = required.filter((h) => !headers.includes(h));
  return missing.length > 0 ? `Missing column(s): ${missing.join(", ")}. Use the template.` : undefined;
}

const normalizeBalances: CsvNormalizer<OpeningBalanceImportRow> = (records, headers) => {
  const error = requireColumns(headers, ["admissionNumber", "amount"]);
  if (error) return { rows: [], error };
  // The template lists every student; only rows with an amount are dues.
  const rows = records
    .map((r, i) => ({
      row: i + 2,
      admissionNumber: r.admissionNumber ?? "",
      amount: r.amount ?? "",
      dueDate: r.dueDate ?? "",
      category: r.category,
      label: r.label,
      remarks: r.remarks,
    }))
    .filter((r) => r.amount.trim() !== "");
  return {
    rows,
    summary: `${rows.length} student(s) with dues to import (${records.length - rows.length} with a blank amount are ignored).`,
  };
};

const normalizePayments: CsvNormalizer<FeePaymentImportRow> = (records, headers) => {
  const error = requireColumns(headers, ["admissionNumber", "amount", "paymentDate"]);
  if (error) return { rows: [], error };
  return {
    rows: records.map((r, i) => ({
      row: i + 2,
      admissionNumber: r.admissionNumber ?? "",
      amount: r.amount ?? "",
      paymentDate: r.paymentDate ?? "",
      mode: r.mode,
      referenceNumber: r.referenceNumber,
      remarks: r.remarks,
      academicYear: r.academicYear,
    })),
  };
};

export function FeeImport({
  canManage,
  canCollect,
  yearName,
  yearNames,
}: {
  canManage: boolean;
  canCollect: boolean;
  yearName: string;
  /** Every academic year set up for the school, for the past-payments instructions. */
  yearNames: string[];
}) {
  return (
    <Tabs defaultValue={canManage ? "balances" : "payments"}>
      <TabsList>
        {canManage ? <TabsTrigger value="balances">Opening balances</TabsTrigger> : null}
        {canCollect ? <TabsTrigger value="payments">Past payments</TabsTrigger> : null}
      </TabsList>

      {canManage ? (
        <TabsContent value="balances" className="mt-4">
          <CsvImporter<OpeningBalanceImportRow>
            templateHref="/api/import-templates/opening-balances"
            noun="opening balances"
            instructions={
              <>
                <p>
                  Unpaid dues from before you started using this app, such as last year&apos;s pending fees. The
                  template lists every active student. Fill in <strong>amount</strong> for anyone who owes money
                  and leave the rest blank.
                </p>
                <p>
                  Each amount becomes a fee item in <strong>{yearName}</strong>, so it shows in the student&apos;s ledger
                  and reminders. <strong>category</strong> is optional (default &quot;Previous Dues&quot;).
                  Importing the same file twice won&apos;t charge anyone twice.
                </p>
              </>
            }
            normalize={normalizeBalances}
            previewColumns={[
              { header: "Admission No.", cell: (r) => r.admissionNumber },
              { header: "Amount", cell: (r) => `₹${r.amount}` },
              { header: "Due date", cell: (r) => r.dueDate || "Today" },
              { header: "Category", cell: (r) => r.category || "Previous Dues" },
            ]}
            onImport={importOpeningBalances}
          />
        </TabsContent>
      ) : null}

      {canCollect ? (
        <TabsContent value="payments" className="mt-4">
          <CsvImporter<FeePaymentImportRow>
            templateHref="/api/import-templates/fee-payments"
            noun="payments"
            chunkSize={100}
            instructions={
              <>
                <p>
                  Fees you already collected this year before switching, one row per receipt. Each payment is applied
                  to the student&apos;s oldest dues first and gets a receipt number, the same as collecting at the counter.
                </p>
                <p>
                  <strong>Do this last.</strong> First generate fee items from your fee structures (Fee Setup) and
                  import opening balances. A payment larger than what the student owes is skipped.{" "}
                  <strong>mode</strong>: CASH (default), CHEQUE, BANK_TRANSFER, UPI or CARD.
                </p>
                <p>
                  <strong>academicYear</strong> is optional. Leave it blank for {yearName}. For receipts from an earlier
                  year, type its name exactly as in School Setup ({yearNames.join(", ")}). Past-year receipts are kept as
                  history. They show on the student&apos;s fee page as paid and never create dues. To add an older year,
                  create it in School Setup first.
                </p>
              </>
            }
            normalize={normalizePayments}
            previewColumns={[
              { header: "Admission No.", cell: (r) => r.admissionNumber },
              { header: "Amount", cell: (r) => `₹${r.amount}` },
              { header: "Date", cell: (r) => r.paymentDate },
              { header: "Mode", cell: (r) => r.mode || "CASH" },
              { header: "Reference", cell: (r) => r.referenceNumber },
              { header: "Year", cell: (r) => r.academicYear || yearName },
            ]}
            onImport={importFeePayments}
          />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}
