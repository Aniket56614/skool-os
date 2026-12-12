"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CreditCard } from "lucide-react";
import { cancelInvoicePayment, confirmInvoicePayment, startInvoicePayment } from "@/actions/invoice-payments";
import { Button } from "@/components/ui/button";
import { loadCheckout, type RazorpayResponse } from "@/components/payments/razorpay-checkout";

/** "Pay ₹X" for one plan invoice: UPI, cards and net banking, paid to Skool OS. The invoice turns Paid once confirmed. */
export function PayInvoiceButton({ invoiceId, number, total }: { invoiceId: string; number: string; total: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  function pay() {
    startTransition(async () => {
      setBusy(true);
      const [ready, started] = await Promise.all([loadCheckout(), startInvoicePayment(invoiceId)]);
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
          const result = await confirmInvoicePayment({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature });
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
            void cancelInvoicePayment(c.orderId, "Closed without paying");
          },
        },
      });
      rzp.on("payment.failed", (r) => toast.error(r.error?.description ?? "The payment didn't go through. No money was taken."));
      rzp.open();
    });
  }

  return (
    <Button size="sm" onClick={pay} disabled={isPending || busy} aria-label={`Pay ${total} for invoice ${number}`}>
      <CreditCard /> {busy ? "Opening…" : `Pay ${total}`}
    </Button>
  );
}
