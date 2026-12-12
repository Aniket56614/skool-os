import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { issueBook, returnBook, updateBook } from "./library";

const prisma = () => actionEnv.db.prisma;

beforeEach(() => {
  actionEnv.db.reset();
  vi.useFakeTimers({ now: new Date("2026-10-11T09:00:00Z"), toFake: ["Date"] });
  actionEnv.session = sessionFor("LIBRARIAN");
  prisma().school.findUniqueOrThrow.mockResolvedValue({ libraryLoanDays: 14 });
  prisma().libraryBook.findFirst.mockResolvedValue({ id: "book-1", title: "Wings of Fire", totalCopies: 2, _count: { loans: 1 } });
  prisma().student.findFirst.mockResolvedValue({ id: "stu-1", firstName: "Riya", lastName: "Sharma", admissionNumber: "ADM-1" });
  prisma().libraryLoan.create.mockResolvedValue({ id: "loan-1" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("issueBook", () => {
  it("lends a copy to a student, due after the school's loan period", async () => {
    const result = await issueBook("book-1", { borrowerType: "STUDENT", borrowerCode: "adm-1" });
    expect(result.success).toMatch(/Issued to Riya Sharma/);
    expect(prisma().libraryLoan.create.mock.calls[0][0].data).toMatchObject({
      bookId: "book-1",
      studentId: "stu-1",
      staffId: null,
      issuedOn: new Date("2026-10-11T00:00:00Z"),
      dueOn: new Date("2026-10-25T00:00:00Z"),
      issuedById: "user-1",
    });
  });

  it("refuses when every copy is out", async () => {
    prisma().libraryBook.findFirst.mockResolvedValue({ id: "book-1", title: "Wings of Fire", totalCopies: 1, _count: { loans: 1 } });
    expect(await issueBook("book-1", { borrowerType: "STUDENT", borrowerCode: "ADM-1" })).toEqual({ error: 'All copies of "Wings of Fire" are on loan.' });
    expect(prisma().libraryLoan.create).not.toHaveBeenCalled();
  });

  it("refuses a second copy of the same book to one borrower", async () => {
    prisma().libraryLoan.findFirst.mockResolvedValue({ id: "loan-0" });
    expect(await issueBook("book-1", { borrowerType: "STUDENT", borrowerCode: "ADM-1" })).toEqual({ error: "Riya Sharma already has a copy of this book." });
  });

  it.each(["LAB_ASSISTANT", "TEACHER", "ACCOUNTANT", "STUDENT"] as const)("is closed to %s", async (role) => {
    actionEnv.session = sessionFor(role);
    await expect(issueBook("book-1", { borrowerType: "STUDENT", borrowerCode: "ADM-1" })).rejects.toThrow("permission");
  });
});

describe("returnBook", () => {
  it("removes a lost copy from the collection", async () => {
    prisma().libraryLoan.findFirst.mockResolvedValue({ id: "loan-1", bookId: "book-1", status: "ISSUED", notes: null, book: { id: "book-1", title: "Wings of Fire", totalCopies: 2 } });
    prisma().libraryLoan.update.mockResolvedValue({ id: "loan-1", status: "LOST" });
    prisma().libraryBook.update.mockResolvedValue({ id: "book-1", title: "Wings of Fire", totalCopies: 1 });
    expect(await returnBook("loan-1", { outcome: "LOST", fineAmount: "350", finePaid: "false" })).toEqual({ success: "Marked as lost." });
    expect(prisma().libraryLoan.update.mock.calls[0][0].data).toMatchObject({ status: "LOST", fineAmount: 350, finePaid: false });
    expect(prisma().libraryBook.update.mock.calls[0][0].data).toEqual({ totalCopies: { decrement: 1 } });
  });

  it("won't take back a book twice", async () => {
    prisma().libraryLoan.findFirst.mockResolvedValue({ id: "loan-1", status: "RETURNED", book: {} });
    expect(await returnBook("loan-1", { outcome: "RETURNED", fineAmount: "0", finePaid: "false" })).toEqual({ error: "This book has already been taken back." });
  });
});

describe("updateBook", () => {
  it("won't drop copies below the number on loan", async () => {
    prisma().libraryBook.findFirst.mockResolvedValue({ id: "book-1", title: "Wings of Fire", totalCopies: 5 });
    prisma().libraryLoan.count.mockResolvedValue(3);
    expect(await updateBook("book-1", { title: "Wings of Fire", author: "A. P. J. Abdul Kalam", totalCopies: "2" })).toEqual({
      error: "3 copies are on loan right now, so there can't be fewer than 3.",
    });
  });
});
