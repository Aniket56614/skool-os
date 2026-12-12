import { notFound } from "next/navigation";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/fees/print-button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { ChevronLeft, Wallet } from "lucide-react";

export default async function FeeReceiptPage({ params }: PageProps<"/fees/receipts/[id]">) {
  const session = await requirePermission("fees.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const { id } = await params;

  const receipt = await prisma.feeReceipt.findFirst({
    where: { id, schoolId },
    include: {
      school: true,
      payment: {
        include: {
          student: { include: { class: true, section: true } },
          receivedBy: true,
          allocations: { include: { feeItem: { include: { feeCategory: true } } } },
        },
      },
    },
  });
  if (!receipt) notFound();

  if (session.role === "PARENT") {
    const link = await prisma.studentGuardian.findFirst({
      where: { studentId: receipt.payment.studentId, guardian: { userId: session.userId, schoolId } },
    });
    if (!link) notFound();
  } else if (session.role === "STUDENT") {
    const own = await prisma.student.findFirst({ where: { userId: session.userId, schoolId } });
    if (!own || own.id !== receipt.payment.studentId) notFound();
  }

  const { school, payment } = receipt;
  const student = payment.student;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/fees/students/${student.id}`}>
            <ChevronLeft className="h-4 w-4" /> Back to Ledger
          </Link>
        </Button>
        <PrintButton />
      </div>

      <PageHeader icon={Wallet} tone="emerald" title="Fee Receipt" description={receipt.receiptNumber} />

      <Card className="print:border-none print:shadow-none">
        <CardContent className="space-y-6 py-4">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
            <div>
              <p className="text-lg font-semibold">{school.name}</p>
              <p className="text-sm text-muted-foreground">
                {[school.address, school.city, school.state, school.pincode].filter(Boolean).join(", ") || "—"}
              </p>
              {school.phone ? <p className="text-sm text-muted-foreground">Phone: {school.phone}</p> : null}
            </div>
            <div className="text-right">
              <p className="text-sm text-muted-foreground">Receipt No.</p>
              <p className="font-semibold">{receipt.receiptNumber}</p>
              <p className="mt-1 text-sm text-muted-foreground">{receipt.issuedAt.toLocaleDateString("en-IN")}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Student</p>
              <p className="font-medium">
                {student.firstName} {student.lastName}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Class</p>
              <p className="font-medium">
                {student.class.name}-{student.section.name}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Admission No.</p>
              <p className="font-medium">{student.admissionNumber}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Payment Mode</p>
              <p className="font-medium">{payment.mode.replace("_", " ")}</p>
            </div>
            {payment.referenceNumber ? (
              <div>
                <p className="text-xs text-muted-foreground">Reference No.</p>
                <p className="font-medium">{payment.referenceNumber}</p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">Received By</p>
              <p className="font-medium">{payment.receivedBy.email}</p>
            </div>
          </div>

          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fee Item</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payment.allocations.map((allocation) => (
                  <TableRow key={allocation.id}>
                    <TableCell>{allocation.feeItem.installmentLabel}</TableCell>
                    <TableCell className="text-muted-foreground">{allocation.feeItem.feeCategory.name}</TableCell>
                    <TableCell className="text-right">₹{Number(allocation.amount).toLocaleString("en-IN")}</TableCell>
                  </TableRow>
                ))}
                {payment.allocations.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground">
                      Not allocated to a specific fee item.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>

          <div className="flex justify-end border-t pt-4">
            <div className="text-right">
              <p className="text-sm text-muted-foreground">Amount Paid</p>
              <p className="text-2xl font-semibold">₹{Number(payment.amount).toLocaleString("en-IN")}</p>
            </div>
          </div>

          {payment.remarks ? (
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Remarks: </span>
              {payment.remarks}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
