"use client";

import { importBooks, importLoans, type BookImportRow, type LibraryImportResult, type LoanImportRow } from "@/actions/library-import";
import { CsvImporter, type CsvNormalizer } from "@/components/shared/csv-importer";
import { LIBRARY_BOOK_COLUMNS, LIBRARY_LOAN_COLUMNS, type ImportColumn } from "@/lib/import-columns";

function missingColumns(headers: string[], required: string[], columns: readonly ImportColumn[]) {
  const missing = required.filter((h) => !headers.includes(h));
  if (missing.length === 0) return undefined;
  return `Missing column(s): ${missing.map((k) => columns.find((c) => c.key === k)?.label ?? k).join(", ")}. Use the template or an exported file.`;
}

/** "3 new, 2 updated" under the import result. */
export function createdUpdated(results: LibraryImportResult[]) {
  const created = results.reduce((n, r) => n + r.created, 0);
  const updated = results.reduce((n, r) => n + r.updated, 0);
  if (updated === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {created.toLocaleString("en-IN")} new, {updated.toLocaleString("en-IN")} updated.
    </p>
  );
}

const normalizeBooks: CsvNormalizer<BookImportRow> = (records, headers) => {
  const error = missingColumns(headers, ["title", "author", "copies"], LIBRARY_BOOK_COLUMNS);
  if (error) return { rows: [], error };
  return {
    rows: records
      .map((r, i) => ({
        row: i + 2, // header is row 1
        isbn: r.isbn,
        title: r.title ?? "",
        author: r.author ?? "",
        section: r.section,
        // Absent column = keep existing class tags; a blank cell = all classes.
        classes: headers.includes("classes") ? (r.classes ?? "") : undefined,
        shelf: r.shelf,
        publisher: r.publisher,
        copies: r.copies ?? "",
      }))
      .filter((r) => r.title || r.author || r.isbn),
  };
};

const normalizeLoans: CsvNormalizer<LoanImportRow> = (records, headers) => {
  const error = missingColumns(headers, ["borrowerId"], LIBRARY_LOAN_COLUMNS);
  if (error) return { rows: [], error };
  if (!headers.includes("isbn") && !headers.includes("title")) return { rows: [], error: "Add a Book ISBN or Book Title column." };
  return {
    rows: records
      .map((r, i) => ({
        row: i + 2,
        isbn: r.isbn,
        title: r.title,
        borrowerType: r.borrowerType,
        borrowerId: r.borrowerId ?? "",
        issuedOn: r.issuedOn,
        dueOn: r.dueOn,
      }))
      .filter((r) => r.borrowerId || r.isbn || r.title),
  };
};

export function BookImport() {
  return (
    <CsvImporter<BookImportRow, LibraryImportResult>
      templateHref="/api/library/export?type=books&template=1"
      columns={LIBRARY_BOOK_COLUMNS}
      noun="books"
      chunkSize={200}
      instructions={
        <>
          <p>
            One row per title. Columns are the same as <strong>Export</strong> on the Books page, so you can export, edit in Excel and
            import back.
          </p>
          <p>
            A row with an ISBN already in the catalogue (or, without an ISBN, the same title and author) <strong>updates</strong> that
            book instead of adding a copy of it. <strong>Copies</strong> is the total the library owns. A <strong>Section</strong> that
            doesn&apos;t exist yet is created for you. <strong>Classes</strong> lists the classes the book is for, separated by{" "}
            <code>;</code> (e.g. <code>Class 4; Class 5</code>); leave it blank for a book that suits every class.
          </p>
        </>
      }
      normalize={normalizeBooks}
      previewColumns={[
        { header: "Title", cell: (r) => r.title },
        { header: "Author", cell: (r) => r.author },
        { header: "ISBN", cell: (r) => r.isbn || "—" },
        { header: "Section", cell: (r) => r.section || "—" },
        { header: "Classes", cell: (r) => (r.classes === undefined ? "Unchanged" : r.classes || "All classes") },
        { header: "Copies", cell: (r) => r.copies },
      ]}
      onImport={importBooks}
      renderResultExtra={createdUpdated}
    />
  );
}

export function LoanImport() {
  return (
    <CsvImporter<LoanImportRow, LibraryImportResult>
      templateHref="/api/library/export?type=loans&template=1"
      columns={LIBRARY_LOAN_COLUMNS}
      noun="loans"
      chunkSize={200}
      instructions={
        <>
          <p>
            Books that are <strong>already out</strong>, for example from a paper issue register. Import the books first, so each book is
            in the catalogue.
          </p>
          <p>
            <strong>Borrower ID</strong> is the student&apos;s admission number or the staff member&apos;s employee ID;{" "}
            <strong>Borrower Type</strong> (Student or Staff) is optional and <strong>Borrower Name</strong> is ignored. A blank{" "}
            <strong>Due On</strong> uses the library&apos;s loan period. Loans the borrower already has are skipped, so importing the same
            file twice is safe.
          </p>
        </>
      }
      normalize={normalizeLoans}
      previewColumns={[
        { header: "Book", cell: (r) => r.title || r.isbn },
        { header: "Borrower ID", cell: (r) => r.borrowerId },
        { header: "Issued", cell: (r) => r.issuedOn || "Today" },
        { header: "Due", cell: (r) => r.dueOn || "Standard period" },
      ]}
      onImport={importLoans}
    />
  );
}
