"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { BillingCycle } from "@prisma/client";
import { createInvoice, emailInvoice, markInvoicePaid, updateSchoolBilling, voidInvoice } from "@/actions/billing";
import { FileText, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AmountInput } from "@/components/ui/amount-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function useAction() {
  const [isPending, startTransition] = useTransition();
  const run = (action: () => Promise<{ error?: string; success?: string }>, after?: () => void) =>
    startTransition(async () => {
      const result = await action();
      if (result.error) return void toast.error(result.error);
      toast.success(result.success);
      after?.();
    });
  return { isPending, run };
}

export function BillingTermsForm({
  schoolId,
  cycle,
  customPrice,
  listPrices,
}: {
  schoolId: string;
  cycle: BillingCycle;
  customPrice: number | null;
  listPrices: Record<BillingCycle, number>;
}) {
  const [billingCycle, setCycle] = useState(cycle);
  const [price, setPrice] = useState(customPrice?.toString() ?? "");
  const { isPending, run } = useAction();

  return (
    <form
      className="grid grid-cols-1 items-end gap-4 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateSchoolBilling(schoolId, { billingCycle, customPrice: price.trim() ? Number(price) : null }));
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="bill-cycle">Billing cycle</Label>
        <select id="bill-cycle" className={SELECT_CLASS} value={billingCycle} onChange={(e) => setCycle(e.target.value as BillingCycle)}>
          <option value="MONTHLY">Monthly</option>
          <option value="YEARLY">Yearly</option>
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="bill-price">Price per cycle (₹)</Label>
        <AmountInput id="bill-price" prefix="₹" decimals value={price} onValueChange={setPrice} placeholder={`List price: ${listPrices[billingCycle].toLocaleString("en-IN")}`} />
      </div>
      <Button type="submit" size="sm" loading={isPending} className="w-fit max-sm:w-full">
        Save terms
      </Button>
    </form>
  );
}

export function NewInvoiceForm({
  schoolId,
  defaults,
  gstRate,
}: {
  schoolId: string;
  defaults: { periodStart: string; periodEnd: string; dueDate: string; amount: number };
  /** GST added on top, from the billing settings. */
  gstRate: number;
}) {
  const [values, setValues] = useState({ ...defaults, amount: String(defaults.amount), notes: "", send: true });
  const { isPending, run } = useAction();
  const field = (key: "periodStart" | "periodEnd" | "dueDate", label: string) => (
    <div className="space-y-2">
      <Label htmlFor={`inv-${key}`}>{label}</Label>
      <Input id={`inv-${key}`} type="date" value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
    </div>
  );

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createInvoice(schoolId, { ...values, amount: Number(values.amount) }));
      }}
    >
      <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-4">
        {field("periodStart", "Period from")}
        {field("periodEnd", "Period to")}
        {field("dueDate", "Due date")}
        <div className="space-y-2">
          <Label htmlFor="inv-amount">Amount before GST (₹)</Label>
          <AmountInput id="inv-amount" prefix="₹" decimals value={values.amount} onValueChange={(amount) => setValues((v) => ({ ...v, amount }))} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="inv-notes">Notes (optional)</Label>
        <Input id="inv-notes" value={values.notes} onChange={(e) => setValues((v) => ({ ...v, notes: e.target.value }))} />
      </div>
      <p className="text-xs text-muted-foreground">
        {gstRate > 0
          ? `GST at ${gstRate}% is added: total ₹${(Number(values.amount || 0) * (1 + gstRate / 100)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}.`
          : "No GST is added (set a GST rate in the billing settings)."}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={values.send} onChange={(e) => setValues((v) => ({ ...v, send: e.target.checked }))} className="accent-primary" />
        Email the PDF to the school&apos;s admins
      </label>
      <Button type="submit" size="sm" loading={isPending}>
        Create invoice
      </Button>
    </form>
  );
}

/** PDF and email buttons, for any invoice that isn't void. */
export function InvoiceDocumentActions({ invoiceId, sent }: { invoiceId: string; sent: boolean }) {
  const { isPending, run } = useAction();
  return (
    <div className="flex gap-1.5">
      <Button asChild size="sm" variant="ghost">
        <a href={`/api/platform/invoices/${invoiceId}/pdf`} target="_blank" rel="noreferrer">
          <FileText /> PDF
        </a>
      </Button>
      <Button size="sm" variant="ghost" loading={isPending} onClick={() => run(() => emailInvoice(invoiceId))}>
        {!isPending ? <Mail /> : null}
        {sent ? "Send again" : "Send"}
      </Button>
    </div>
  );
}

export function InvoiceActions({ invoiceId, number, today }: { invoiceId: string; number: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [paidOn, setPaidOn] = useState(today);
  const [ref, setRef] = useState("");
  const [extend, setExtend] = useState(true);
  const { isPending, run } = useAction();

  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Mark paid
      </Button>
      <Button size="sm" variant="ghost" disabled={isPending} onClick={() => run(() => voidInvoice(invoiceId))}>
        Void
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record payment for {number}</DialogTitle>
            <DialogDescription>Payments are recorded by hand here; there is no payment gateway yet.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => markInvoicePaid(invoiceId, { paidOn, paymentRef: ref, extendPlan: extend }), () => setOpen(false));
            }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="paid-on">Paid on</Label>
                <Input id="paid-on" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="paid-ref">Reference (UTR, cheque no.)</Label>
                <Input id="paid-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={extend} onChange={(e) => setExtend(e.target.checked)} className="accent-primary" />
              Extend the school&apos;s plan to the end of this invoice&apos;s period
            </label>
            <DialogFooter>
              <Button type="submit" loading={isPending}>
                Mark paid
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
