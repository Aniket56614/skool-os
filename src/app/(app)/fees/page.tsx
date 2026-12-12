import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { buildStudentFeeLedger, computeStudentFeeSummary, parseFeeLedgerFilters } from "@/lib/fees";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { StudentFeeSummaryCard } from "@/components/fees/student-fee-summary";
import { FeeCollectionOverview, StudentFeeLedger } from "@/components/fees/fee-overview";
import { FeeStudentFilters } from "@/components/fees/fee-student-filters";
import { ApplyLateFeesButton } from "@/components/fees/apply-late-fees-button";
import { SendRemindersButton } from "@/components/fees/send-reminders-button";
import { Button } from "@/components/ui/button";
import { PayOnline } from "@/components/fees/pay-online";
import { Download, Settings, Upload, Wallet } from "lucide-react";

async function resolveCurrentAcademicYear(schoolId: string) {
  return (
    (await prisma.academicYear.findFirst({ where: { schoolId, isActive: true } })) ??
    (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } }))
  );
}

const LEDGER_PAGE_SIZE = 20;

export default async function FeesPage({ searchParams }: PageProps<"/fees">) {
  const session = await requirePermission("fees.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const year = await resolveCurrentAcademicYear(schoolId);

  if (!year) {
    return (
      <div>
        <PageHeader icon={Wallet} tone="emerald" title="Fee Management" description="Fees for your school." />
        <EmptyState icon={Wallet} title="No academic year configured" description="Set up an academic year in School Setup first." />
      </div>
    );
  }

  // Families can pay online when the school has switched it on (Messaging & payments).
  const gateway =
    session.role === "PARENT" || session.role === "STUDENT"
      ? await prisma.paymentGateway.findUnique({ where: { schoolId }, select: { enabled: true, allowPartPayment: true, keyId: true } })
      : null;
  const payOnline = (s: { student: { id: string; name: string }; pending: number }) =>
    gateway?.enabled && s.pending > 0 ? (
      <PayOnline studentId={s.student.id} childName={s.student.name.split(" ")[0]} due={Math.round(s.pending * 100) / 100} allowPart={gateway.allowPartPayment} testMode={gateway.keyId.startsWith("rzp_test_")} />
    ) : null;

  if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId },
      include: { students: { include: { student: { include: { class: true, section: true } } } } },
    });
    const children = guardian?.students.map((sg) => sg.student) ?? [];
    const summaries = await Promise.all(children.map((child) => buildStudentSummary(schoolId, child, year.id)));

    return (
      <div>
        <PageHeader icon={Wallet} tone="emerald" title="Fees" description="Fee summary for your children." />
        {summaries.length === 0 ? (
          <EmptyState icon={Wallet} title="No children linked" description="Contact the school office if this looks wrong." />
        ) : (
          <div className="space-y-4">
            {summaries.map((s) => (
              <div key={s.student.id} className="space-y-2">
                {payOnline(s)}
                <StudentFeeSummaryCard data={s} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (session.role === "STUDENT") {
    const student = await prisma.student.findFirst({
      where: { userId: session.userId, schoolId },
      include: { class: true, section: true },
    });

    return (
      <div>
        <PageHeader icon={Wallet} tone="emerald" title="Fees" description="Your fee summary." />
        {!student ? (
          <EmptyState icon={Wallet} title="No student profile linked" description="Contact the school office if this looks wrong." />
        ) : (
          <StudentSelfFees summary={await buildStudentSummary(schoolId, student, year.id)} pay={payOnline} />
        )}
      </div>
    );
  }

  // Admin / accountant dashboard.
  const canManage = roleCan(session, "fees.manage");
  const canImport = canManage || roleCan(session, "fees.collect");

  const now = new Date();
  const todayOnly = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const monthStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0));

  const sp = await searchParams;
  const filters = parseFeeLedgerFilters((key) => (typeof sp[key] === "string" ? (sp[key] as string) : null));
  const page = Math.max(1, Number(sp.page) || 1);
  const filtered = Boolean(filters.q) || [filters.classId, filters.sectionId, filters.dues].some((v) => v !== "ALL");

  const [totals, overdueTotals, todayCollection, monthCollection, ledger, classes, sections] = await Promise.all([
    prisma.studentFeeItem.aggregate({
      where: { schoolId, academicYearId: year.id },
      _sum: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true },
    }),
    prisma.studentFeeItem.aggregate({
      where: { schoolId, academicYearId: year.id, status: "OVERDUE" },
      _sum: { amount: true, concessionAmount: true, lateFeeAmount: true, paidAmount: true },
    }),
    prisma.feePayment.aggregate({
      where: { schoolId, paymentDate: todayOnly, status: { not: "FAILED" } },
      _sum: { amount: true },
    }),
    prisma.feePayment.aggregate({
      where: { schoolId, paymentDate: { gte: monthStart, lte: monthEnd }, status: { not: "FAILED" } },
      _sum: { amount: true },
    }),
    buildStudentFeeLedger(schoolId, year.id, filters),
    prisma.schoolClass.findMany({ where: { schoolId }, orderBy: { order: "asc" }, select: { id: true, name: true } }),
    prisma.section.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true, classId: true } }),
  ]);

  const totalPayable =
    Number(totals._sum.amount ?? 0) - Number(totals._sum.concessionAmount ?? 0) + Number(totals._sum.lateFeeAmount ?? 0);
  const collected = Number(totals._sum.paidAmount ?? 0);
  const pending = Math.max(0, totalPayable - collected);
  const overduePayable =
    Number(overdueTotals._sum.amount ?? 0) -
    Number(overdueTotals._sum.concessionAmount ?? 0) +
    Number(overdueTotals._sum.lateFeeAmount ?? 0) -
    Number(overdueTotals._sum.paidAmount ?? 0);

  const totalPages = Math.max(1, Math.ceil(ledger.length / LEDGER_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = ledger.slice((currentPage - 1) * LEDGER_PAGE_SIZE, currentPage * LEDGER_PAGE_SIZE);

  /** The active filters as a query string — shared by pagination and the export link. */
  function filterParams() {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    for (const key of ["classId", "sectionId", "dues"] as const) {
      if (filters[key] !== "ALL") params.set(key, filters[key]);
    }
    return params;
  }

  function buildHref(nextPage: number) {
    const params = filterParams();
    if (nextPage !== 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return qs ? `/fees?${qs}` : "/fees";
  }

  return (
    <div>
      <PageHeader icon={Wallet} tone="emerald"
        title="Fee Management"
        description={`${year.name} academic year`}
        actions={
          canImport ? (
            <>
              {canManage ? (
                <>
                  <SendRemindersButton />
                  <ApplyLateFeesButton />
                </>
              ) : null}
              <Button asChild variant="outline" size="sm">
                <Link href="/fees/import">
                  <Upload className="h-4 w-4" /> Import
                </Link>
              </Button>
              {canManage ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/fees/setup">
                    <Settings className="h-4 w-4" /> Fee Setup
                  </Link>
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      />

      <FeeCollectionOverview
        totalPayable={totalPayable}
        collected={collected}
        pending={pending}
        overdue={overduePayable}
        today={Number(todayCollection._sum.amount ?? 0)}
        month={Number(monthCollection._sum.amount ?? 0)}
      />

      <StudentFeeLedger
        filtered={filtered}
        toolbar={<FeeStudentFilters classes={classes} sections={sections} />}
        actions={
          ledger.length > 0 ? (
            <Button asChild variant="outline" size="sm">
              <a href={`/api/fees/export?${filterParams().toString()}`}>
                <Download className="h-4 w-4" /> Export{filtered ? ` ${ledger.length}` : ""}
              </a>
            </Button>
          ) : null
        }
        rows={pageRows}
        footer={
          ledger.length > 0 ? (
            <PaginationBar
              page={currentPage}
              totalPages={totalPages}
              totalItems={ledger.length}
              pageSize={LEDGER_PAGE_SIZE}
              buildHref={buildHref}
            />
          ) : null
        }
      />
    </div>
  );
}

async function buildStudentSummary(
  schoolId: string,
  student: { id: string; firstName: string; lastName: string; class: { name: string }; section: { name: string } },
  academicYearId: string
) {
  const [summary, receipts] = await Promise.all([
    computeStudentFeeSummary(schoolId, student.id, academicYearId),
    prisma.feeReceipt.findMany({
      where: { schoolId, payment: { studentId: student.id } },
      include: { payment: true },
      orderBy: { issuedAt: "desc" },
    }),
  ]);

  return {
    student: {
      id: student.id,
      name: `${student.firstName} ${student.lastName}`,
      className: `${student.class.name}-${student.section.name}`,
    },
    total: summary.total,
    paid: summary.paid,
    pending: summary.pending,
    nextDueDate: summary.nextDueDate ? summary.nextDueDate.toLocaleDateString("en-IN") : null,
    receipts: receipts.map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      issuedAt: r.issuedAt.toLocaleDateString("en-IN"),
      amount: Number(r.payment.amount),
    })),
  };
}

function StudentSelfFees({ summary, pay }: { summary: Awaited<ReturnType<typeof buildStudentSummary>>; pay: (s: Awaited<ReturnType<typeof buildStudentSummary>>) => React.ReactNode }) {
  return (
    <div className="space-y-2">
      {pay(summary)}
      <StudentFeeSummaryCard data={summary} />
    </div>
  );
}
