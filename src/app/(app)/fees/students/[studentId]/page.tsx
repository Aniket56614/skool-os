import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { outstandingAmount, payableAmount } from "@/lib/fees";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { AddFeeItemDialog } from "@/components/fees/add-fee-item-dialog";
import { RecordPaymentDialog } from "@/components/fees/record-payment-dialog";
import { StudentFeeItemsTable, type FeeItemRow } from "@/components/fees/student-fee-items-table";
import { PaymentsPanel, type PaymentRow } from "@/components/fees/payments-panel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Wallet, CircleCheck, Clock } from "lucide-react";

async function resolveCurrentAcademicYear(schoolId: string) {
  return (
    (await prisma.academicYear.findFirst({ where: { schoolId, isActive: true } })) ??
    (await prisma.academicYear.findFirst({ where: { schoolId }, orderBy: { startDate: "desc" } }))
  );
}

export default async function StudentFeeLedgerPage({ params }: PageProps<"/fees/students/[studentId]">) {
  const session = await requirePermission("fees.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const { studentId } = await params;

  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId },
    include: { class: true, section: true },
  });
  if (!student) notFound();

  // A parent may only view their own children's ledger; a student only their own.
  if (session.role === "PARENT") {
    const link = await prisma.studentGuardian.findFirst({
      where: { studentId, guardian: { userId: session.userId, schoolId } },
    });
    if (!link) notFound();
  } else if (session.role === "STUDENT") {
    const own = await prisma.student.findFirst({ where: { userId: session.userId, schoolId } });
    if (!own || own.id !== studentId) notFound();
  }

  const canManage = roleCan(session, "fees.manage");
  const canCollect = roleCan(session, "fees.collect");

  const year = await resolveCurrentAcademicYear(schoolId);

  const [items, payments, categories, concessions] = await Promise.all([
    prisma.studentFeeItem.findMany({
      where: { schoolId, studentId },
      include: { feeCategory: true, concessions: { include: { concession: true } } },
      orderBy: { dueDate: "asc" },
    }),
    prisma.feePayment.findMany({
      where: { schoolId, studentId },
      include: { receipt: true, refunds: true },
      orderBy: { paymentDate: "desc" },
    }),
    prisma.feeCategory.findMany({ where: { schoolId, isActive: true }, orderBy: { name: "asc" } }),
    prisma.feeConcession.findMany({ where: { schoolId, isActive: true }, orderBy: { name: "asc" } }),
  ]);

  const itemRows: FeeItemRow[] = items.map((item) => ({
    id: item.id,
    categoryName: item.feeCategory.name,
    installmentLabel: item.installmentLabel,
    amount: Number(item.amount),
    concessionAmount: Number(item.concessionAmount),
    lateFeeAmount: Number(item.lateFeeAmount),
    paidAmount: Number(item.paidAmount),
    payable: payableAmount(item),
    outstanding: outstandingAmount(item),
    dueDate: item.dueDate.toLocaleDateString("en-IN"),
    dueDateIso: item.dueDate.toISOString().slice(0, 10),
    remarks: item.remarks,
    status: item.status,
    isCustom: item.isCustom,
    concessions: item.concessions.map((c) => ({ id: c.id, concessionName: c.concession.name, amount: Number(c.amount) })),
  }));

  const totalPayable = itemRows.reduce((sum, i) => sum + i.payable, 0);
  const totalPaid = itemRows.reduce((sum, i) => sum + i.paidAmount, 0);
  const totalOutstanding = itemRows.reduce((sum, i) => sum + i.outstanding, 0);
  const currentYearOutstanding = year
    ? items
        .filter((i) => i.academicYearId === year.id)
        .reduce((sum, i) => sum + outstandingAmount(i), 0)
    : 0;

  const paymentRows: PaymentRow[] = payments
    .filter((p) => p.receipt)
    .map((p) => ({
      id: p.id,
      receiptId: p.receipt!.id,
      receiptNumber: p.receipt!.receiptNumber,
      amount: Number(p.amount),
      paymentDate: p.paymentDate.toLocaleDateString("en-IN"),
      mode: p.mode,
      status: p.status,
      refundedTotal: p.refunds.filter((r) => r.status === "COMPLETED").reduce((sum, r) => sum + Number(r.amount), 0),
      refunds: p.refunds.map((r) => ({ id: r.id, amount: Number(r.amount), reason: r.reason, status: r.status })),
    }));

  return (
    <div>
      <PageHeader icon={Wallet} tone="emerald"
        title={`${student.firstName} ${student.lastName}`}
        description={`Fee Ledger · Admission No. ${student.admissionNumber} · ${student.class.name}-${student.section.name}`}
        actions={
          canManage || canCollect ? (
            <>
              {canManage && year ? (
                <AddFeeItemDialog studentId={student.id} academicYearId={year.id} categories={categories.map((c) => ({ id: c.id, name: c.name }))} />
              ) : null}
              {canCollect && year ? (
                <RecordPaymentDialog studentId={student.id} academicYearId={year.id} pendingAmount={currentYearOutstanding} />
              ) : null}
            </>
          ) : undefined
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 [&>:last-child]:col-span-2 sm:[&>:last-child]:col-span-1">
        <StatCard label="Total Payable" value={`₹${totalPayable.toLocaleString("en-IN")}`} icon={Wallet} />
        <StatCard label="Paid" value={`₹${totalPaid.toLocaleString("en-IN")}`} icon={CircleCheck} tone="success" />
        <StatCard
          label="Outstanding"
          value={`₹${totalOutstanding.toLocaleString("en-IN")}`}
          icon={Clock}
          tone={totalOutstanding > 0 ? "warning" : "default"}
        />
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Fee Items</CardTitle>
          </CardHeader>
          <CardContent>
            <StudentFeeItemsTable
              items={itemRows}
              concessionCatalog={concessions.map((c) => ({ id: c.id, name: c.name, valueType: c.valueType, value: Number(c.value) }))}
              canManage={canManage}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payments</CardTitle>
          </CardHeader>
          <CardContent>
            <PaymentsPanel payments={paymentRows} canCollect={canCollect} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
