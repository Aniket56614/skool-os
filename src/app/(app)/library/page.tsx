import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requirePermission, requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { classesLabel, overdueDays, suggestedFine, utcDay } from "@/lib/library";
import { markFinePaid, renewLoan, returnBook, updateLibrarySettings } from "@/actions/library";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { LibraryTabs } from "@/components/library/library-tabs";
import { LibrarySearch } from "@/components/library/library-search";
import { RunActionButton } from "@/components/library/run-action-button";
import { formatDay, librarySettingsFields, returnFields, rupees } from "@/components/library/fields";
import { AlertTriangle, BookCopy, BookOpen, IndianRupee, Library } from "lucide-react";

export const dynamic = "force-dynamic";

const loanInclude = {
  book: { select: { title: true, author: true, classes: { select: { name: true, order: true } } } },
  student: { select: { firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } }, section: { select: { name: true } } } },
  staff: { select: { firstName: true, lastName: true, employeeId: true } },
} satisfies Prisma.LibraryLoanInclude;

type LoanRow = Prisma.LibraryLoanGetPayload<{ include: typeof loanInclude }>;

function borrower(loan: LoanRow) {
  if (loan.student) {
    const s = loan.student;
    return { name: `${s.firstName} ${s.lastName}`, detail: `${s.class.name} ${s.section.name} · ${s.admissionNumber}` };
  }
  if (loan.staff) return { name: `${loan.staff.firstName} ${loan.staff.lastName}`, detail: `Staff · ${loan.staff.employeeId}` };
  return { name: "—", detail: "" };
}

function DueText({ dueOn, today }: { dueOn: Date; today: Date }) {
  const late = overdueDays(dueOn, today);
  return (
    <span className={late > 0 ? "font-medium text-destructive" : undefined}>
      {formatDay(dueOn)}
      {late > 0 ? ` (${late}d late)` : ""}
    </span>
  );
}

export default async function LibraryPage({ searchParams }: PageProps<"/library">) {
  const session = await requireUser();
  if (roleCan(session, "library.viewOwn") && !roleCan(session, "library.view")) {
    return <MyLibraryView role={session.role} userId={session.userId} schoolId={session.schoolId} staffId={session.staffId} />;
  }
  await requirePermission("library.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "library.manage");

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const show = sp.show === "OVERDUE" ? "OVERDUE" : "ALL";
  const today = utcDay();

  const where: Prisma.LibraryLoanWhereInput = {
    schoolId,
    status: "ISSUED",
    ...(show === "OVERDUE" ? { dueOn: { lt: today } } : {}),
    ...(q
      ? {
          OR: [
            { book: { title: { contains: q, mode: "insensitive" } } },
            { student: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { admissionNumber: { contains: q, mode: "insensitive" } }] } },
            { staff: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { employeeId: { contains: q, mode: "insensitive" } }] } },
          ],
        }
      : {}),
  };

  const [school, books, onLoan, overdue, loans, unpaid] = await Promise.all([
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { libraryLoanDays: true, libraryFinePerDay: true } }),
    prisma.libraryBook.aggregate({ where: { schoolId }, _count: true, _sum: { totalCopies: true } }),
    prisma.libraryLoan.count({ where: { schoolId, status: "ISSUED" } }),
    prisma.libraryLoan.count({ where: { schoolId, status: "ISSUED", dueOn: { lt: today } } }),
    prisma.libraryLoan.findMany({ where, include: loanInclude, orderBy: { dueOn: "asc" }, take: 100 }),
    prisma.libraryLoan.findMany({
      where: { schoolId, status: { not: "ISSUED" }, finePaid: false, fineAmount: { gt: 0 } },
      include: loanInclude,
      orderBy: { returnedOn: "desc" },
      take: 50,
    }),
  ]);
  const finePerDay = Number(school.libraryFinePerDay);
  const unpaidTotal = unpaid.reduce((s, l) => s + Number(l.fineAmount), 0);

  const returnAction = (loan: LoanRow) => {
    const fine = suggestedFine(loan.dueOn, finePerDay, today);
    return (
      <FormDialog
        title={`Take back "${loan.book.title}"`}
        mode="edit"
        triggerLabel="Return"
        submitLabel="Confirm"
        fields={returnFields}
        initial={{ outcome: "RETURNED", fineAmount: String(fine), finePaid: fine > 0 ? "true" : "false" }}
        action={returnBook.bind(null, loan.id)}
      />
    );
  };
  const renewAction = (loan: LoanRow) => <RunActionButton label="Renew" pendingLabel="Renewing…" action={renewLoan.bind(null, loan.id)} />;

  return (
    <div>
      <PageHeader
        title="Library"
        description="Books on loan, due dates and fines."
        icon={Library}
        actions={
          canManage ? (
            <>
              <FormDialog
                title="Library settings"
                mode="edit"
                triggerLabel="Settings"
                fields={librarySettingsFields}
                initial={{ libraryLoanDays: String(school.libraryLoanDays), libraryFinePerDay: String(finePerDay) }}
                action={updateLibrarySettings}
              />
              <Button asChild variant="outline" size="sm">
                <Link href="/library/import?type=loans">Import</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/api/library/export?type=loans">Export</a>
              </Button>
              <Button asChild size="sm">
                <Link href="/library/books">Issue a book</Link>
              </Button>
            </>
          ) : (
            <Button asChild variant="outline" size="sm">
              <a href="/api/library/export?type=loans">Export</a>
            </Button>
          )
        }
      />
      <LibraryTabs active="loans" />

      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <KpiCard index={0} label="Titles" value={books._count} icon={BookOpen} tone="info" trend={{ direction: "flat", label: `${books._sum.totalCopies ?? 0} copies`, comparison: "" }} />
        <KpiCard index={1} label="On Loan" value={onLoan} icon={BookCopy} tone="violet" />
        <KpiCard index={2} label="Overdue" value={overdue} href="/library?show=OVERDUE" icon={AlertTriangle} tone={overdue > 0 ? "danger" : "success"} />
        <KpiCard index={3} label="Unpaid Fines" value={Math.round(unpaidTotal)} prefix="₹" icon={IndianRupee} tone={unpaidTotal > 0 ? "warning" : "success"} />
      </div>

      <LibrarySearch
        placeholder="Search book, borrower, admission no."
        filters={[{ key: "show", label: "Show", options: [{ value: "ALL", label: "All on loan" }, { value: "OVERDUE", label: "Overdue only" }] }]}
      />

      {loans.length === 0 ? (
        <EmptyState
          icon={BookCopy}
          title={q || show === "OVERDUE" ? "No matching loans" : "No books on loan"}
          description={canManage ? "Find a book under Books and press Issue to lend it out." : "Books lent out will appear here."}
        />
      ) : (
        <>
          {/* Phones: two-line rows instead of a wide table. */}
          <ul className="surface divide-y overflow-hidden md:hidden">
            {loans.map((loan) => {
              const b = borrower(loan);
              return (
                <li key={loan.id} className="space-y-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[0.9375rem] font-medium">{loan.book.title}</p>
                    <p className="truncate text-[0.8125rem] text-muted-foreground">
                      {b.name} · {b.detail}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[0.8125rem] text-muted-foreground">
                      Due <DueText dueOn={loan.dueOn} today={today} />
                    </p>
                    {canManage ? (
                      <div className="flex shrink-0 gap-1.5">
                        {renewAction(loan)}
                        {returnAction(loan)}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="surface overflow-hidden max-md:hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Book</TableHead>
                  <TableHead>Borrower</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>Due</TableHead>
                  {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loans.map((loan) => {
                  const b = borrower(loan);
                  return (
                    <TableRow key={loan.id}>
                      <TableCell className="font-medium">
                        {loan.book.title}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {loan.book.author} · {classesLabel(loan.book.classes)}
                        </span>
                      </TableCell>
                      <TableCell>
                        {b.name}
                        <span className="block text-xs text-muted-foreground">{b.detail}</span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatDay(loan.issuedOn)}</TableCell>
                      <TableCell>
                        <DueText dueOn={loan.dueOn} today={today} />
                      </TableCell>
                      {canManage ? (
                        <TableCell>
                          <div className="flex justify-end gap-1.5">
                            {renewAction(loan)}
                            {returnAction(loan)}
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          {loans.length === 100 ? <p className="mt-3 text-xs text-muted-foreground">Showing the 100 loans due soonest. Search to narrow the list.</p> : null}
        </>
      )}

      {unpaid.length > 0 ? (
        <section className="mt-8" aria-labelledby="unpaid-fines">
          <h2 id="unpaid-fines" className="mb-3 font-heading text-[0.9375rem] font-semibold">
            Fines still owed
          </h2>
          <ul className="surface divide-y overflow-hidden">
            {unpaid.map((loan) => {
              const b = borrower(loan);
              return (
                <li key={loan.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {b.name} <span className="font-normal text-muted-foreground">· {b.detail}</span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {loan.book.title}
                      {loan.status === "LOST" ? " (lost)" : ""}
                      {loan.returnedOn ? ` · ${formatDay(loan.returnedOn)}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">{rupees(Number(loan.fineAmount))}</span>
                    {canManage ? <RunActionButton label="Paid" pendingLabel="Saving…" action={markFinePaid.bind(null, loan.id)} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** Students, parents and teachers see only their own (or their children's) loans. */
async function MyLibraryView({
  role,
  userId,
  schoolId,
  staffId,
}: {
  role: string;
  userId: string;
  schoolId: string | null;
  staffId: string | null;
}) {
  const today = utcDay();
  let people: { key: string; name: string; where: Prisma.LibraryLoanWhereInput }[] = [];
  if (schoolId && role === "PARENT") {
    const children = await prisma.student.findMany({
      where: { schoolId, guardians: { some: { guardian: { userId } } } },
      select: { id: true, firstName: true, lastName: true },
      orderBy: { firstName: "asc" },
    });
    people = children.map((c) => ({ key: c.id, name: `${c.firstName} ${c.lastName}`, where: { studentId: c.id } }));
  } else if (schoolId && role === "STUDENT") {
    const me = await prisma.student.findFirst({ where: { schoolId, userId }, select: { id: true } });
    if (me) people = [{ key: me.id, name: "", where: { studentId: me.id } }];
  } else if (schoolId && staffId) {
    people = [{ key: staffId, name: "", where: { staffId } }];
  }

  const loansByPerson = await Promise.all(
    people.map((p) =>
      prisma.libraryLoan.findMany({
        where: { schoolId: schoolId!, ...p.where },
        include: { book: { select: { title: true, author: true, classes: { select: { name: true, order: true } } } } },
        orderBy: [{ status: "asc" }, { dueOn: "desc" }],
        take: 30,
      })
    )
  );

  return (
    <div>
      <PageHeader title="Library" description={role === "PARENT" ? "Books your children have borrowed." : "Books you have borrowed."} icon={Library} />
      {people.length === 0 || loansByPerson.every((l) => l.length === 0) ? (
        <EmptyState icon={BookOpen} title="No books borrowed" description="Books issued from the school library will show up here with their due dates." />
      ) : (
        <div className="space-y-6">
          {people.map((p, i) =>
            loansByPerson[i].length === 0 && people.length > 1 ? null : (
              <section key={p.key}>
                {p.name ? <h2 className="mb-3 font-heading text-[0.9375rem] font-semibold">{p.name}</h2> : null}
                {loansByPerson[i].length === 0 ? (
                  <p className="text-sm text-muted-foreground">No books borrowed.</p>
                ) : (
                  <ul className="surface divide-y overflow-hidden">
                    {loansByPerson[i].map((loan) => {
                      const late = loan.status === "ISSUED" ? overdueDays(loan.dueOn, today) : 0;
                      const fine = Number(loan.fineAmount);
                      return (
                        <li key={loan.id} className="flex items-start justify-between gap-3 px-4 py-3">
                          <div className="min-w-0">
                            <p className="truncate text-[0.9375rem] font-medium">{loan.book.title}</p>
                            <p className="truncate text-xs text-subtle-foreground">{classesLabel(loan.book.classes)}</p>
                            <p className="truncate text-[0.8125rem] text-muted-foreground">
                              {loan.status === "ISSUED" ? (
                                <>
                                  Due <DueText dueOn={loan.dueOn} today={today} />
                                </>
                              ) : (
                                `Returned ${loan.returnedOn ? formatDay(loan.returnedOn) : ""}`
                              )}
                              {fine > 0 ? ` · Fine ${rupees(fine)}${loan.finePaid ? " (paid)" : " owed"}` : ""}
                            </p>
                          </div>
                          <StatusBadge
                            status={loan.status === "ISSUED" ? (late > 0 ? "OVERDUE" : "ACTIVE") : loan.status === "LOST" ? "LEFT" : "COMPLETED"}
                            label={loan.status === "ISSUED" ? (late > 0 ? "Overdue" : "Borrowed") : loan.status === "LOST" ? "Lost" : "Returned"}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )
          )}
        </div>
      )}
    </div>
  );
}
