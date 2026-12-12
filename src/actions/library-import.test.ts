import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionEnv } from "../../test/action-mocks";
import { sessionFor } from "../../test/session";

vi.mock("@/lib/db", async () => (await import("../../test/action-mocks")).mockDb());
vi.mock("@/lib/auth/guard", async () => (await import("../../test/action-mocks")).mockGuard());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { importBooks, importLoans } from "./library-import";

const prisma = () => actionEnv.db.prisma;
const book = (over = {}) => ({ row: 2, title: "Wings of Fire", author: "A. P. J. Abdul Kalam", copies: "3", ...over });

beforeEach(() => {
  actionEnv.db.reset();
  vi.useFakeTimers({ now: new Date("2026-10-11T09:00:00Z"), toFake: ["Date"] });
  actionEnv.session = sessionFor("LIBRARIAN");
  prisma().libraryLoan.groupBy.mockResolvedValue([]);
  prisma().libraryBook.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "new-book", classes: [], ...data }));
  prisma().libraryBook.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "book-1", classes: [], ...data }));
  prisma().schoolClass.findMany.mockResolvedValue([
    { id: "c4", name: "Class 4" },
    { id: "c5", name: "Class 5" },
  ]);
  prisma().librarySection.create.mockImplementation(async ({ data }: { data: { name: string } }) => ({ id: `sec-${data.name}`, ...data }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("importBooks", () => {
  it("adds new books and creates sections it hasn't seen", async () => {
    const result = await importBooks([book({ section: "Biography" }), book({ row: 3, title: "Ignited Minds", section: "biography" })]);
    expect(result).toMatchObject({ imported: 2, created: 2, updated: 0, skipped: [] });
    expect(prisma().librarySection.create).toHaveBeenCalledTimes(1);
    expect(prisma().libraryBook.create.mock.calls[1][0].data).toMatchObject({ title: "Ignited Minds", sectionId: "sec-Biography", totalCopies: 3 });
  });

  it("updates the matching book (by ISBN) instead of duplicating it", async () => {
    prisma().libraryBook.findMany.mockResolvedValue([{ id: "book-1", title: "Old title", author: "X", isbn: "9788173711466", totalCopies: 1, classes: [] }]);
    const result = await importBooks([book({ isbn: "978-81-7371-146-6", copies: "5" })]);
    expect(result).toMatchObject({ created: 0, updated: 1 });
    expect(prisma().libraryBook.update.mock.calls[0][0]).toMatchObject({ where: { id: "book-1" }, data: { title: "Wings of Fire", totalCopies: 5 } });
  });

  it("matches title + author when there is no ISBN", async () => {
    prisma().libraryBook.findMany.mockResolvedValue([{ id: "book-1", title: "wings of fire", author: "a. p. j. abdul kalam", isbn: null, totalCopies: 1, classes: [{ id: "c4" }] }]);
    expect(await importBooks([book()])).toMatchObject({ created: 0, updated: 1 });
    // No Classes column in the file: the book keeps its class tags.
    expect(prisma().libraryBook.update.mock.calls[0][0].data.classes).toBeUndefined();
  });

  it("tags classes from the Classes column", async () => {
    const result = await importBooks([book({ classes: "Class 4; 5" }), book({ row: 3, title: "Atlas", classes: "" })]);
    expect(result).toMatchObject({ created: 2, skipped: [] });
    expect(prisma().libraryBook.create.mock.calls[0][0].data.classes).toEqual({ connect: [{ id: "c4" }, { id: "c5" }] });
    expect(prisma().libraryBook.create.mock.calls[1][0].data.classes).toEqual({ connect: [] });
  });

  it("skips a row naming a class the school doesn't have", async () => {
    const result = await importBooks([book({ classes: "Class 11" })]);
    expect(result.skipped).toEqual([{ row: 2, reason: "Class(es) not found: Class 11" }]);
  });

  it("won't cut copies below those on loan", async () => {
    prisma().libraryBook.findMany.mockResolvedValue([{ id: "book-1", title: "Wings of Fire", author: "A. P. J. Abdul Kalam", isbn: null, totalCopies: 4 }]);
    prisma().libraryLoan.groupBy.mockResolvedValueOnce([{ bookId: "book-1", _count: 3 }]);
    const result = await importBooks([book({ copies: "2" })]);
    expect(result.skipped[0].reason).toMatch(/3 copies .* on loan/);
  });

  it("is closed to anyone without library.manage", async () => {
    actionEnv.session = sessionFor("LAB_ASSISTANT");
    await expect(importBooks([book()])).rejects.toThrow("permission");
  });
});

describe("importLoans", () => {
  beforeEach(() => {
    prisma().school.findUniqueOrThrow.mockResolvedValue({ libraryLoanDays: 14 });
    prisma().libraryBook.findMany.mockResolvedValue([{ id: "book-1", title: "Wings of Fire", isbn: "9788173711466", totalCopies: 2 }]);
    prisma().student.findMany.mockResolvedValue([{ id: "stu-1", admissionNumber: "2025001", firstName: "Riya", lastName: "Sharma" }]);
    prisma().libraryLoan.create.mockResolvedValue({ id: "loan-1" });
  });

  it("records a book already out, due after the loan period", async () => {
    const result = await importLoans([{ row: 2, title: "wings of fire", borrowerId: "2025001", issuedOn: "01-10-2026" }]);
    expect(result).toMatchObject({ imported: 1, skipped: [] });
    expect(prisma().libraryLoan.create.mock.calls[0][0].data).toMatchObject({
      bookId: "book-1",
      studentId: "stu-1",
      issuedOn: new Date("2026-10-01T00:00:00Z"),
      dueOn: new Date("2026-10-15T00:00:00Z"),
    });
  });

  it("skips loans the borrower already has, so re-importing is safe", async () => {
    prisma().libraryLoan.findMany.mockResolvedValue([{ bookId: "book-1", studentId: "stu-1", staffId: null }]);
    const result = await importLoans([{ row: 2, isbn: "9788173711466", borrowerId: "2025001" }]);
    expect(result.imported).toBe(0);
    expect(result.skipped[0].reason).toBe("Already on loan to Riya Sharma");
  });

  it("skips unknown books and borrowers", async () => {
    const result = await importLoans([
      { row: 2, title: "Unknown", borrowerId: "2025001" },
      { row: 3, title: "Wings of Fire", borrowerId: "NOPE" },
    ]);
    expect(result.skipped.map((s) => s.row)).toEqual([2, 3]);
  });
});
