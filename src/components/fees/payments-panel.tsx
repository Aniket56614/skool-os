"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { completeFeeRefund, recordFeeRefund, rejectFeeRefund } from "@/actions/fees";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/shared/empty-state";
import { AlertCircle, Receipt, RotateCcw } from "lucide-react";
import type { FeePaymentStatus, FeeRefundStatus } from "@prisma/client";
import { StatusBadge } from "@/components/shared/status-badge";



export type PaymentRow = {
  id: string;
  receiptId: string;
  receiptNumber: string;
  amount: number;
  paymentDate: string;
  mode: string;
  status: FeePaymentStatus;
  refundedTotal: number;
  refunds: { id: string; amount: number; reason: string; status: FeeRefundStatus }[];
};

export function PaymentsPanel({ payments, canCollect }: { payments: PaymentRow[]; canCollect: boolean }) {
  if (payments.length === 0) {
    return <EmptyState icon={Receipt} title="No payments yet" />;
  }

  return (
    <div className="space-y-3">
      {payments.map((payment) => (
        <PaymentRowCard key={payment.id} payment={payment} canCollect={canCollect} />
      ))}
    </div>
  );
}

function PaymentRowCard({ payment, canCollect }: { payment: PaymentRow; canCollect: boolean }) {
  const refundable = payment.amount - payment.refundedTotal;
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link href={`/fees/receipts/${payment.receiptId}`} className="font-medium hover:underline">
            {payment.receiptNumber}
          </Link>
          <p className="text-xs text-muted-foreground">
            {payment.paymentDate} · {payment.mode.replace("_", " ")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-medium">₹{payment.amount.toLocaleString("en-IN")}</span>
          <StatusBadge status={payment.status} />
          {canCollect && refundable > 0 ? <RequestRefundDialog paymentId={payment.id} refundable={refundable} /> : null}
        </div>
      </div>

      {payment.refunds.length > 0 ? (
        <div className="mt-2 space-y-1.5 border-t pt-2">
          {payment.refunds.map((refund) => (
            <div key={refund.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <span className="text-muted-foreground">Refund ₹{refund.amount.toLocaleString("en-IN")} — {refund.reason}</span>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={refund.status} />
                {canCollect && refund.status === "PENDING" ? <RefundActions refundId={refund.id} /> : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function RequestRefundDialog({ paymentId, refundable }: { paymentId: string; refundable: number }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function reset() {
    setAmount("");
    setReason("");
    setError(null);
  }

  function handleSubmit() {
    setError(null);
    if (!amount || Number(amount) <= 0) {
      setError("Enter a valid amount.");
      return;
    }
    if (!reason.trim()) {
      setError("A reason is required.");
      return;
    }
    startTransition(async () => {
      const result = await recordFeeRefund({ paymentId, amount: Number(amount), reason: reason.trim() });
      if (result.error) {
        setError(result.error);
        return;
      }
      toast.success(result.success);
      setOpen(false);
      reset();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Request refund">
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request Refund</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <p className="text-sm text-muted-foreground">Refundable up to ₹{refundable.toLocaleString("en-IN")}.</p>
          <div className="space-y-2">
            <Label>Amount</Label>
            <Input type="number" min="0" max={refundable} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Reason</Label>
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={handleSubmit} disabled={isPending}>
            {isPending ? "Requesting…" : "Request Refund"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RefundActions({ refundId }: { refundId: string }) {
  const [isPending, startTransition] = useTransition();

  function handleComplete() {
    startTransition(async () => {
      const result = await completeFeeRefund(refundId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  function handleReject() {
    startTransition(async () => {
      const result = await rejectFeeRefund(refundId);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button size="xs" variant="outline" disabled={isPending} onClick={handleComplete}>
        Mark Completed
      </Button>
      <Button size="xs" variant="ghost" disabled={isPending} onClick={handleReject}>
        Reject
      </Button>
    </div>
  );
}
