import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { bookListWhere } from "@/lib/library";
import { buildXlsx, XLSX_MIME, type XlsxCell } from "@/lib/xlsx";
import { LIBRARY_BOOK_COLUMNS, LIBRARY_LOAN_COLUMNS, toColumnRow } from "@/lib/import-columns";

export const dynamic = "force-dynamic";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Library spreadsheets in the importer's columns, so a file can be edited and
 * imported straight back. `type` is books (the catalogue) or loans (books out
 * now); `template=1` returns just the header and an example row.
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("library.view", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const schoolId = auth.session.schoolId;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") === "loans" ? "loans" : "books";
  const template = searchParams.get("template") === "1";
  const today = iso(new Date());

  let header: string[];
  let rows: XlsxCell[][];

  if (type === "books") {
    header = LIBRARY_BOOK_COLUMNS.map((c) => c.label);
    if (template) {
      rows = [
        toColumnRow(LIBRARY_BOOK_COLUMNS, { isbn: "9788173711466", title: "Wings of Fire", author: "A. P. J. Abdul Kalam", section: "Biography", classes: "Class 8; Class 9; Class 10", shelf: "R2-S1", publisher: "Universities Press", copies: 3 }),
        toColumnRow(LIBRARY_BOOK_COLUMNS, { isbn: "", title: "Malgudi Days", author: "R. K. Narayan", section: "Fiction", classes: "", shelf: "R1-S3", publisher: "", copies: 2 }),
      ];
    } else {
      const where = bookListWhere(schoolId, {
        q: searchParams.get("q") ?? undefined,
        section: searchParams.get("section") ?? undefined,
        classId: searchParams.get("class") ?? undefined,
      });
      const books = await prisma.libraryBook.findMany({
        where,
        include: { section: { select: { name: true } }, classes: { select: { name: true }, orderBy: { order: "asc" } } },
        orderBy: { title: "asc" },
      });
      rows = books.map((b) =>
        toColumnRow(LIBRARY_BOOK_COLUMNS, {
          isbn: b.isbn,
          title: b.title,
          author: b.author,
          section: b.section?.name,
          // Full names so the file imports back exactly; blank = all classes.
          classes: b.classes.map((c) => c.name).join("; "),
          shelf: b.shelf,
          publisher: b.publisher,
          copies: b.totalCopies,
        })
      );
    }
  } else {
    header = LIBRARY_LOAN_COLUMNS.map((c) => c.label);
    if (template) {
      rows = [
        toColumnRow(LIBRARY_LOAN_COLUMNS, { isbn: "9788173711466", title: "Wings of Fire", borrowerType: "Student", borrowerId: "2025001", borrowerName: "Riya Sharma", issuedOn: today, dueOn: "" }),
        toColumnRow(LIBRARY_LOAN_COLUMNS, { isbn: "", title: "Malgudi Days", borrowerType: "Staff", borrowerId: "EMP001", borrowerName: "Priya Verma", issuedOn: today, dueOn: "" }),
      ];
    } else {
      const loans = await prisma.libraryLoan.findMany({
        where: { schoolId, status: "ISSUED" },
        include: {
          book: { select: { title: true, isbn: true } },
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
          staff: { select: { firstName: true, lastName: true, employeeId: true } },
        },
        orderBy: { dueOn: "asc" },
      });
      rows = loans.map((l) => {
        const person = l.student ?? l.staff;
        return toColumnRow(LIBRARY_LOAN_COLUMNS, {
          isbn: l.book.isbn,
          title: l.book.title,
          borrowerType: l.student ? "Student" : "Staff",
          borrowerId: l.student?.admissionNumber ?? l.staff?.employeeId,
          borrowerName: person ? `${person.firstName} ${person.lastName}` : "",
          issuedOn: iso(l.issuedOn),
          dueOn: iso(l.dueOn),
        });
      });
    }
  }

  const name = type === "books" ? "Books" : "Loans";
  const filename = template ? `library-${type}-import-template.xlsx` : `library-${type}-${today}.xlsx`;
  return new NextResponse(buildXlsx({ name, header, rows }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
