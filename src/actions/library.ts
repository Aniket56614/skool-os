"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";
import { bookSchema, issueSchema, librarySettingsSchema, returnSchema, sectionSchema, type FormValues } from "@/lib/validations/library";
import { addDays, availableCopies, utcDay } from "@/lib/library";
import { revalidatePath } from "next/cache";
import { personLabel, recordAudit, type AuditChange } from "@/lib/audit";
import type { ActionResult } from "./auth";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

function revalidateLibrary() {
  revalidatePath("/library");
  revalidatePath("/library/books");
  revalidatePath("/library/sections");
}

/** Class ids from a form ("id1,id2"), checked to belong to this school. */
async function resolveClasses(schoolId: string, classIds: string | undefined) {
  const ids = [...new Set((classIds ?? "").split(",").map((c) => c.trim()).filter(Boolean))];
  if (ids.length === 0) return { classIds: [] as string[] };
  const found = await prisma.schoolClass.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true } });
  return found.length === ids.length ? { classIds: ids } : { error: "One of the selected classes was not found." };
}

/** A section id from a form, checked to belong to this school. */
async function resolveSection(schoolId: string, sectionId: string | undefined) {
  const id = blank(sectionId);
  if (!id) return { sectionId: null as string | null };
  const section = await prisma.librarySection.findFirst({ where: { id, schoolId }, select: { id: true } });
  return section ? { sectionId: section.id as string | null } : { error: "Selected section was not found." };
}

function bookData(d: ReturnType<typeof bookSchema.parse>, sectionId: string | null) {
  return {
    title: d.title,
    author: d.author,
    isbn: blank(d.isbn)?.replace(/-/g, "").toUpperCase() ?? null,
    publisher: blank(d.publisher),
    sectionId,
    shelf: blank(d.shelf),
    totalCopies: d.totalCopies,
  };
}

function duplicateIsbn(err: unknown): ActionResult {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    return { error: "A book with this ISBN is already in the catalogue. Add copies to it instead." };
  }
  throw err;
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export async function createBook(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = bookSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const section = await resolveSection(session.schoolId, parsed.data.sectionId);
  if ("error" in section) return { error: section.error };
  const classes = await resolveClasses(session.schoolId, parsed.data.classIds);
  if ("error" in classes) return { error: classes.error };

  try {
    const book = await prisma.libraryBook.create({
      data: { schoolId: session.schoolId, ...bookData(parsed.data, section.sectionId), classes: { connect: classes.classIds.map((id) => ({ id })) } },
    });
    await recordAudit(session, { action: "CREATE", entityType: "LibraryBook", entityId: book.id, entityLabel: book.title, after: { ...book, classIds: classes.classIds } });
  } catch (err) {
    return duplicateIsbn(err);
  }
  revalidateLibrary();
  return { success: "Book added." };
}

export async function updateBook(bookId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = bookSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const existing = await prisma.libraryBook.findFirst({ where: { id: bookId, schoolId: session.schoolId }, include: { classes: { select: { id: true } } } });
  if (!existing) return { error: "Book not found." };

  const onLoan = await prisma.libraryLoan.count({ where: { bookId: existing.id, status: "ISSUED" } });
  if (parsed.data.totalCopies < onLoan) {
    return { error: `${onLoan} copies are on loan right now, so there can't be fewer than ${onLoan}.` };
  }

  const section = await resolveSection(session.schoolId, parsed.data.sectionId);
  if ("error" in section) return { error: section.error };
  const classes = await resolveClasses(session.schoolId, parsed.data.classIds);
  if ("error" in classes) return { error: classes.error };

  try {
    const updated = await prisma.libraryBook.update({
      where: { id: existing.id },
      data: { ...bookData(parsed.data, section.sectionId), classes: { set: classes.classIds.map((id) => ({ id })) } },
    });
    await recordAudit(session, {
      action: "UPDATE",
      entityType: "LibraryBook",
      entityId: existing.id,
      entityLabel: updated.title,
      before: { ...existing, classIds: existing.classes.map((c) => c.id).sort() },
      after: { ...updated, classIds: [...classes.classIds].sort() },
    });
  } catch (err) {
    return duplicateIsbn(err);
  }
  revalidateLibrary();
  return { success: "Book updated." };
}

export async function deleteBook(bookId: string): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };

  const book = await prisma.libraryBook.findFirst({
    where: { id: bookId, schoolId: session.schoolId },
    include: { _count: { select: { loans: { where: { status: "ISSUED" } } } } },
  });
  if (!book) return { error: "Book not found." };
  if (book._count.loans > 0) return { error: `${book._count.loans} copies are still on loan. Take them back first.` };

  await prisma.$transaction(async (tx) => {
    await tx.libraryLoan.deleteMany({ where: { bookId: book.id } });
    await tx.libraryBook.delete({ where: { id: book.id } });
    await recordAudit(
      session,
      { action: "DELETE", entityType: "LibraryBook", entityId: book.id, entityLabel: book.title, before: book, description: "Its past loan records were removed with it" },
      tx
    );
  });
  revalidateLibrary();
  return { success: "Book removed from the catalogue." };
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function duplicateSection(err: unknown): ActionResult {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "A section with this name already exists." };
  throw err;
}

function sectionData(d: ReturnType<typeof sectionSchema.parse>) {
  return { name: d.name, location: blank(d.location), description: blank(d.description) };
}

export async function createSection(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = sectionSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  try {
    const section = await prisma.librarySection.create({ data: { schoolId: session.schoolId, ...sectionData(parsed.data) } });
    await recordAudit(session, { action: "CREATE", entityType: "LibrarySection", entityId: section.id, entityLabel: section.name, after: section });
  } catch (err) {
    return duplicateSection(err);
  }
  revalidateLibrary();
  return { success: "Section added." };
}

export async function updateSection(sectionId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = sectionSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const existing = await prisma.librarySection.findFirst({ where: { id: sectionId, schoolId: session.schoolId } });
  if (!existing) return { error: "Section not found." };

  try {
    const updated = await prisma.librarySection.update({ where: { id: existing.id }, data: sectionData(parsed.data) });
    await recordAudit(session, { action: "UPDATE", entityType: "LibrarySection", entityId: existing.id, entityLabel: updated.name, before: existing, after: updated });
  } catch (err) {
    return duplicateSection(err);
  }
  revalidateLibrary();
  return { success: "Section updated." };
}

export async function deleteSection(sectionId: string): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };

  const section = await prisma.librarySection.findFirst({ where: { id: sectionId, schoolId: session.schoolId }, include: { _count: { select: { books: true } } } });
  if (!section) return { error: "Section not found." };

  // Its books stay in the catalogue, just without a section (SetNull).
  await prisma.librarySection.delete({ where: { id: section.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "LibrarySection",
    entityId: section.id,
    entityLabel: section.name,
    before: section,
    description: section._count.books ? `${section._count.books} books were left without a section` : null,
  });
  revalidateLibrary();
  return { success: "Section deleted." };
}

// ---------------------------------------------------------------------------
// Loans
// ---------------------------------------------------------------------------

export async function issueBook(bookId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = issueSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const schoolId = session.schoolId;

  const [book, school] = await Promise.all([
    prisma.libraryBook.findFirst({ where: { id: bookId, schoolId }, include: { _count: { select: { loans: { where: { status: "ISSUED" } } } } } }),
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { libraryLoanDays: true } }),
  ]);
  if (!book) return { error: "Book not found." };
  if (availableCopies(book.totalCopies, book._count.loans) === 0) return { error: `All copies of "${book.title}" are on loan.` };

  let borrower: { studentId: string | null; staffId: string | null; name: string };
  if (d.borrowerType === "STUDENT") {
    const student = await prisma.student.findFirst({
      where: { schoolId, status: "ACTIVE", admissionNumber: { equals: d.borrowerCode, mode: "insensitive" } },
    });
    if (!student) return { error: `No active student found with admission number "${d.borrowerCode}".` };
    borrower = { studentId: student.id, staffId: null, name: personLabel(student) ?? student.admissionNumber };
  } else {
    const staff = await prisma.staff.findFirst({
      where: { schoolId, employmentStatus: "ACTIVE", employeeId: { equals: d.borrowerCode, mode: "insensitive" } },
    });
    if (!staff) return { error: `No active staff member found with employee ID "${d.borrowerCode}".` };
    borrower = { studentId: null, staffId: staff.id, name: personLabel(staff) ?? staff.employeeId };
  }

  const alreadyHas = await prisma.libraryLoan.findFirst({
    where: { bookId: book.id, status: "ISSUED", studentId: borrower.studentId ?? undefined, staffId: borrower.staffId ?? undefined },
  });
  if (alreadyHas) return { error: `${borrower.name} already has a copy of this book.` };

  const today = utcDay();
  const dueOn = d.dueOn ? new Date(`${d.dueOn}T00:00:00.000Z`) : addDays(today, school.libraryLoanDays);
  if (dueOn < today) return { error: "The due date can't be in the past." };

  const loan = await prisma.libraryLoan.create({
    data: {
      schoolId,
      bookId: book.id,
      studentId: borrower.studentId,
      staffId: borrower.staffId,
      issuedOn: today,
      dueOn,
      notes: blank(d.notes),
      issuedById: session.userId,
    },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "LibraryLoan",
    entityId: loan.id,
    entityLabel: `${book.title} → ${borrower.name}`,
    after: loan,
  });
  revalidateLibrary();
  return { success: `Issued to ${borrower.name}, due ${dueOn.toLocaleDateString("en-IN", { timeZone: "UTC" })}.` };
}

export async function returnBook(loanId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = returnSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;

  const loan = await prisma.libraryLoan.findFirst({ where: { id: loanId, schoolId: session.schoolId }, include: { book: true } });
  if (!loan) return { error: "Loan not found." };
  if (loan.status !== "ISSUED") return { error: "This book has already been taken back." };

  const lost = d.outcome === "LOST";
  await prisma.$transaction(async (tx) => {
    const updated = await tx.libraryLoan.update({
      where: { id: loan.id },
      data: {
        status: d.outcome,
        returnedOn: utcDay(),
        fineAmount: d.fineAmount,
        finePaid: d.fineAmount > 0 ? d.finePaid === "true" : false,
        notes: blank(d.notes) ?? loan.notes,
      },
    });
    const changes: AuditChange[] = [
      { action: "UPDATE", entityType: "LibraryLoan", entityId: loan.id, entityLabel: loan.book.title, before: loan, after: updated, description: lost ? "Marked lost" : "Returned" },
    ];
    // A lost copy leaves the collection for good.
    if (lost) {
      const book = await tx.libraryBook.update({ where: { id: loan.bookId }, data: { totalCopies: { decrement: 1 } } });
      changes.push({ action: "UPDATE", entityType: "LibraryBook", entityId: book.id, entityLabel: book.title, before: loan.book, after: book, description: "A copy was lost" });
    }
    await recordAudit(session, changes, tx);
  });
  revalidateLibrary();
  return { success: lost ? "Marked as lost." : "Book returned." };
}

export async function renewLoan(loanId: string): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };

  const [loan, school] = await Promise.all([
    prisma.libraryLoan.findFirst({ where: { id: loanId, schoolId: session.schoolId }, include: { book: true } }),
    prisma.school.findUniqueOrThrow({ where: { id: session.schoolId }, select: { libraryLoanDays: true } }),
  ]);
  if (!loan) return { error: "Loan not found." };
  if (loan.status !== "ISSUED") return { error: "Only books still on loan can be renewed." };

  const dueOn = addDays(utcDay(), school.libraryLoanDays);
  const updated = await prisma.libraryLoan.update({ where: { id: loan.id }, data: { dueOn } });
  await recordAudit(session, { action: "UPDATE", entityType: "LibraryLoan", entityId: loan.id, entityLabel: loan.book.title, before: loan, after: updated, description: "Renewed" });
  revalidateLibrary();
  return { success: `Renewed until ${dueOn.toLocaleDateString("en-IN", { timeZone: "UTC" })}.` };
}

export async function markFinePaid(loanId: string): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };

  const loan = await prisma.libraryLoan.findFirst({ where: { id: loanId, schoolId: session.schoolId }, include: { book: true } });
  if (!loan) return { error: "Loan not found." };
  if (loan.finePaid || Number(loan.fineAmount) <= 0) return { error: "There is no unpaid fine on this loan." };

  const updated = await prisma.libraryLoan.update({ where: { id: loan.id }, data: { finePaid: true } });
  await recordAudit(session, { action: "UPDATE", entityType: "LibraryLoan", entityId: loan.id, entityLabel: loan.book.title, before: loan, after: updated, description: "Fine collected" });
  revalidateLibrary();
  return { success: "Fine marked as paid." };
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function updateLibrarySettings(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("library.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = librarySettingsSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const select = { id: true, name: true, libraryLoanDays: true, libraryFinePerDay: true } as const;
  const before = await prisma.school.findUniqueOrThrow({ where: { id: session.schoolId }, select });
  const after = await prisma.school.update({ where: { id: session.schoolId }, data: parsed.data, select });
  await recordAudit(session, { action: "UPDATE", entityType: "School", entityId: after.id, entityLabel: after.name, before, after, description: "Library settings" });
  revalidateLibrary();
  return { success: "Library settings saved." };
}
