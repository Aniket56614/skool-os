"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cancelFeePayment, confirmFeePayment, startFeePayment } from "@/actions/payments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CreditCard, ShieldCheck } from "lucide-react";
import { loadCheckout, type RazorpayResponse } from "@/components/payments/razorpay-checkout";

/**
 * "Pay ₹X online" for one child: UPI, cards, net banking and wallets through
 * the school's own Razorpay account. The receipt appears as soon as the
 * payment is confirmed.
 */
export function PayOnline({ studentId, childName, due, allowPart, testMode }: { studentId: string; childName: string; due: number; allowPart: boolean; testMode: boolean }) {
  const router = useRouter();
  const [amount, setAmount] = useState(String(due));
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  function pay() {
    const requested = allowPart ? Number(amount) : undefined;
    startTransition(async () => {
      setBusy(true);
      const [ready, started] = await Promise.all([loadCheckout(), startFeePayment(studentId, requested)]);
      if (started.error || !started.checkout) {
        setBusy(false);
        toast.error(started.error ?? "Couldn't start the payment.");
        return;
      }
      if (!ready || !window.Razorpay) {
        setBusy(false);
        toast.error("The payment window couldn't load. Check your internet connection and try again.");
        return;
      }
      const c = started.checkout;
      const rzp = new window.Razorpay({
        key: c.key,
        order_id: c.orderId,
        amount: c.amountPaise,
        currency: "INR",
        name: c.name,
        description: c.description,
        prefill: c.prefill,
        theme: { color: "#7cc4f4" },
        handler: async (r: RazorpayResponse) => {
          const result = await confirmFeePayment({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature });
          setBusy(false);
          if (result.error) toast.error(result.error);
          else {
            toast.success(result.success ?? "Payment received.");
            router.refresh();
          }
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
            void cancelFeePayment(c.orderId, "Closed without paying");
          },
        },
      });
      rzp.on("payment.failed", (r) => toast.error(r.error?.description ?? "The payment didn't go through. No money was taken."));
      rzp.open();
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">
          ₹{due.toLocaleString("en-IN")} due for {childName}
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5" /> UPI, cards and net banking. Paid straight to the school; receipt at once.
          {testMode ? <span className="ml-1 font-medium text-amber">Test mode: no real money moves.</span> : null}
        </p>
      </div>
      {allowPart ? (
        <div className="space-y-1 sm:w-36">
          <Label htmlFor={`amt-${studentId}`} className="text-xs">
            Amount (₹)
          </Label>
          <Input id={`amt-${studentId}`} type="number" inputMode="decimal" min={1} max={due} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
      ) : null}
      <Button onClick={pay} disabled={isPending || busy} className="sm:w-auto">
        <CreditCard className="h-4 w-4" /> {busy ? "Opening…" : `Pay ₹${(allowPart ? Number(amount) || 0 : due).toLocaleString("en-IN")} online`}
      </Button>
    </div>
  );
}
