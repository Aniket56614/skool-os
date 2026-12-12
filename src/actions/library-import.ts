"use server";

import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { personLabel, recordAudit } from "@/lib/audit";
import { parseImportDate, type ImportResult, type ImportSkip } from "@/lib/import";
import { addDays, matchClasses, utcDay } from "@/lib/library";
import { bookSchema } from "@/lib/validations/library";
import { revalidatePath } from "next/cache";

export type BookImportRow = {
  row: number;
  isbn?: string;
  title: string;
  author: string;
  section?: string;
  /** Class names separated by ";". Undefined when the file has no Classes column (tags are then left alone). */
  classes?: string;
  shelf?: string;
  publisher?: string;
  copies: string;
};

export type LoanImportRow = {
  row: number;
  isbn?: string;
  title?: string;
  borrowerType?: string;
  borrowerId: string;
  issuedOn?: string;
  dueOn?: string;
};

export type LibraryImportResult = ImportResult & { created: number; updated: number };

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const normIsbn = (v: string | null | undefined) => (v ?? "").replace(/[-\s]/g, "").toUpperCase();

function revalidateLibrary() {
  revalidatePath("/library");
  revalidatePath("/library/books");
  revalidatePath("/library/sections");
}

/**
 * Adds or updates catalogue entries from a spreadsheet. A row matches an
 * existing book by ISBN, or by title + author when it has no ISBN, so an
 * exported file can be edited and imported back without making duplicates.
 * Sections named in the file are created when they don't exist yet.
 */
export async function importBooks(rows: BookImportRow[]): Promise<LibraryImportResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const [books, sections, onLoan, schoolClasses] = await Promise.all([
    prisma.libraryBook.findMany({ where: { schoolId }, include: { classes: { select: { id: true } } } }),
    prisma.librarySection.findMany({ where: { schoolId } }),
    prisma.libraryLoan.groupBy({ by: ["bookId"], where: { schoolId, status: "ISSUED" }, _count: true }),
    prisma.schoolClass.findMany({ where: { schoolId }, select: { id: true, name: true } }),
  ]);
  const sectionByName = new Map(sections.map((s) => [lower(s.name), s.id]));
  const loanedBy = new Map(onLoan.map((l) => [l.bookId, l._count]));

  const skipped: ImportSkip[] = [];
  let created = 0;
  let updated = 0;

  for (const row of rows) {
    const parsed = bookSchema.safeParse({
      title: row.title,
      author: row.author,
      isbn: row.isbn?.trim() || undefined,
      publisher: row.publisher,
      shelf: row.shelf,
      totalCopies: row.copies,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      skipped.push({ row: row.row, reason: issue?.message ?? "Invalid row" });
      continue;
    }
    const d = parsed.data;
    const isbn = normIsbn(d.isbn) || null;

    const matches = isbn
      ? books.filter((b) => b.isbn === isbn)
      : books.filter((b) => lower(b.title) === lower(d.title) && lower(b.author) === lower(d.author));
    if (matches.length > 1) {
      skipped.push({ row: row.row, reason: `More than one "${d.title}" by ${d.author} is in the catalogue; add an ISBN to say which` });
      continue;
    }
    const existing = matches[0];
    const loaned = existing ? (loanedBy.get(existing.id) ?? 0) : 0;
    if (d.totalCopies < loaned) {
      skipped.push({ row: row.row, reason: `${loaned} copies of "${d.title}" are on loan, so Copies can't be less than ${loaned}` });
      continue;
    }

    const classes = row.classes === undefined ? null : matchClasses(row.classes, schoolClasses);
    if (classes && classes.unknown.length > 0) {
      skipped.push({ row: row.row, reason: `Class(es) not found: ${classes.unknown.join(", ")}` });
      continue;
    }

    let sectionId: string | null = null;
    const sectionName = row.section?.trim();
    if (sectionName) {
      sectionId = sectionByName.get(lower(sectionName)) ?? null;
      if (!sectionId) {
        const section = await prisma.librarySection.create({ data: { schoolId, name: sectionName.slice(0, 60) } });
        await recordAudit(session, { action: "CREATE", entityType: "LibrarySection", entityId: section.id, entityLabel: section.name, after: section, description: "Created by a book import" });
        sectionByName.set(lower(section.name), section.id);
        sectionId = section.id;
      }
    }

    const data = {
      title: d.title,
      author: d.author,
      isbn,
      publisher: d.publisher?.trim() || null,
      shelf: d.shelf?.trim() || null,
      sectionId,
      totalCopies: d.totalCopies,
    };

    const classIds = classes?.ids ?? null;
    if (existing) {
      const after = await prisma.libraryBook.update({
        where: { id: existing.id },
        data: { ...data, ...(classIds ? { classes: { set: classIds.map((id) => ({ id })) } } : {}) },
        include: { classes: { select: { id: true } } },
      });
      await recordAudit(session, {
        action: "UPDATE",
        entityType: "LibraryBook",
        entityId: existing.id,
        entityLabel: after.title,
        before: { ...existing, classIds: existing.classes.map((c) => c.id).sort() },
        after: { ...after, classIds: after.classes.map((c) => c.id).sort() },
        description: "Updated by a book import",
      });
      books[books.indexOf(existing)] = after;
      updated++;
    } else {
      const book = await prisma.libraryBook.create({
        data: { schoolId, ...data, classes: { connect: (classIds ?? []).map((id) => ({ id })) } },
        include: { classes: { select: { id: true } } },
      });
      await recordAudit(session, { action: "CREATE", entityType: "LibraryBook", entityId: book.id, entityLabel: book.title, after: { ...book, classIds: classIds ?? [] }, description: "Imported from spreadsheet" });
      books.push(book);
      created++;
    }
  }

  if (created + updated > 0) revalidateLibrary();
  return { imported: created + updated, created, updated, skipped };
}

/**
 * Records books that are already out (e.g. when moving from a paper register).
 * A borrower who already holds an open loan of that book is skipped, so the
 * same file can be imported twice without lending a book twice.
 */
export async function importLoans(rows: LoanImportRow[]): Promise<LibraryImportResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const [school, books, onLoan, open] = await Promise.all([
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { libraryLoanDays: true } }),
    prisma.libraryBook.findMany({ where: { schoolId }, select: { id: true, title: true, isbn: true, totalCopies: true } }),
    prisma.libraryLoan.groupBy({ by: ["bookId"], where: { schoolId, status: "ISSUED" }, _count: true }),
    prisma.libraryLoan.findMany({ where: { schoolId, status: "ISSUED" }, select: { bookId: true, studentId: true, staffId: true } }),
  ]);
  const loanedBy = new Map(onLoan.map((l) => [l.bookId, l._count]));
  const held = new Set(open.map((l) => `${l.bookId}:${l.studentId ?? l.staffId}`));

  const codes = [...new Set(rows.map((r) => r.borrowerId.trim()).filter(Boolean))];
  const [students, staff] = await Promise.all([
    prisma.student.findMany({ where: { schoolId, status: "ACTIVE", admissionNumber: { in: codes, mode: "insensitive" } }, select: { id: true, admissionNumber: true, firstName: true, lastName: true } }),
    prisma.staff.findMany({ where: { schoolId, employmentStatus: "ACTIVE", employeeId: { in: codes, mode: "insensitive" } }, select: { id: true, employeeId: true, firstName: true, lastName: true } }),
  ]);

  const skipped: ImportSkip[] = [];
  let created = 0;
  const today = utcDay();

  for (const row of rows) {
    const isbn = normIsbn(row.isbn);
    const candidates = isbn ? books.filter((b) => b.isbn === isbn) : books.filter((b) => lower(b.title) === lower(row.title));
    if (candidates.length !== 1) {
      skipped.push({ row: row.row, reason: candidates.length ? `More than one book is titled "${row.title}"; give its ISBN` : `Book "${row.isbn || row.title || "?"}" is not in the catalogue` });
      continue;
    }
    const book = candidates[0];

    const code = lower(row.borrowerId);
    const type = lower(row.borrowerType);
    const student = type.startsWith("staff") ? undefined : students.find((s) => lower(s.admissionNumber) === code);
    const member = type.startsWith("student") || student ? undefined : staff.find((s) => lower(s.employeeId) === code);
    if (!student && !member) {
      skipped.push({ row: row.row, reason: `No active ${type.startsWith("staff") ? "staff member" : type.startsWith("student") ? "student" : "student or staff member"} with ID "${row.borrowerId}"` });
      continue;
    }
    const borrowerKey = student?.id ?? member!.id;
    if (held.has(`${book.id}:${borrowerKey}`)) {
      skipped.push({ row: row.row, reason: `Already on loan to ${personLabel(student ?? member!)}` });
      continue;
    }
    if ((loanedBy.get(book.id) ?? 0) >= book.totalCopies) {
      skipped.push({ row: row.row, reason: `All copies of "${book.title}" are already on loan` });
      continue;
    }

    const issuedOn = row.issuedOn?.trim() ? parseImportDate(row.issuedOn) : today;
    const dueOn = row.dueOn?.trim() ? parseImportDate(row.dueOn) : issuedOn ? addDays(issuedOn, school.libraryLoanDays) : null;
    if (!issuedOn || !dueOn) {
      skipped.push({ row: row.row, reason: "Invalid date (use YYYY-MM-DD or DD-MM-YYYY)" });
      continue;
    }
    if (issuedOn > today || dueOn < issuedOn) {
      skipped.push({ row: row.row, reason: "Issued On can't be in the future or after Due On" });
      continue;
    }

    const loan = await prisma.libraryLoan.create({
      data: { schoolId, bookId: book.id, studentId: student?.id ?? null, staffId: member?.id ?? null, issuedOn, dueOn, issuedById: session.userId },
    });
    await recordAudit(session, {
      action: "CREATE",
      entityType: "LibraryLoan",
      entityId: loan.id,
      entityLabel: `${book.title} → ${personLabel(student ?? member!)}`,
      after: loan,
      description: "Imported from spreadsheet",
    });
    held.add(`${book.id}:${borrowerKey}`);
    loanedBy.set(book.id, (loanedBy.get(book.id) ?? 0) + 1);
    created++;
  }

  if (created > 0) revalidateLibrary();
  return { imported: created, created, updated: 0, skipped };
}
