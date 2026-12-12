"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveBillingSettings, type BillingSettingsInput } from "@/actions/billing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { AmountInput } from "@/components/ui/amount-input";

/** Seller details printed on invoices, the GST rate, automatic invoicing, and where schools pay. */
export function BillingSettingsForm({ initial }: { initial: BillingSettingsInput }) {
  const [values, setValues] = useState({ ...initial, gstRate: String(initial.gstRate), autoInvoiceDaysBefore: String(initial.autoInvoiceDaysBefore) });
  const [isPending, startTransition] = useTransition();
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((v) => ({ ...v, [key]: value }));

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await saveBillingSettings({
            ...values,
            gstRate: Number(values.gstRate || 0),
            autoInvoiceDaysBefore: Number(values.autoInvoiceDaysBefore || 0),
          });
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        });
      }}
    >
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-2">
        <fieldset className="grid grid-cols-1 content-start gap-4 sm:grid-cols-2">
          <legend className="text-label mb-3">Printed on invoices</legend>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="bs-name">Business name</Label>
            <Input id="bs-name" value={values.businessName} onChange={(e) => set("businessName", e.target.value)} placeholder="Your company's legal name" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="bs-address">Address</Label>
            <Textarea id="bs-address" rows={2} value={values.businessAddress} onChange={(e) => set("businessAddress", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bs-gstin">GSTIN</Label>
            <Input id="bs-gstin" value={values.businessGstin} onChange={(e) => set("businessGstin", e.target.value.toUpperCase())} placeholder="Leave empty if not registered" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bs-state">State</Label>
            <Input id="bs-state" value={values.businessState} onChange={(e) => set("businessState", e.target.value)} placeholder="e.g. Karnataka" />
          </div>
        </fieldset>

        <fieldset className="grid content-start gap-4">
          <legend className="text-label mb-3">Tax and automation</legend>
          <div className="space-y-2">
            <Label htmlFor="bs-gst">GST rate</Label>
            <div className="max-w-40">
              <AmountInput id="bs-gst" decimals suffix="%" value={values.gstRate} onValueChange={(v) => set("gstRate", v)} />
            </div>
            <p className="text-xs text-muted-foreground">Added to new invoices. Same state as the school: CGST + SGST; otherwise IGST.</p>
          </div>
          <div className="space-y-3 rounded-lg border p-3.5">
            <label className="flex items-start justify-between gap-3 text-sm">
              <span>
                <span className="font-medium">Raise invoices automatically</span>
                <span className="block text-xs text-muted-foreground">
                  Before a paying school&apos;s plan ends, create the next invoice (due on the end date) and email it. Trials are skipped.
                </span>
              </span>
              <Switch checked={values.autoInvoice} onCheckedChange={(checked) => set("autoInvoice", checked)} aria-label="Raise invoices automatically" />
            </label>
            {values.autoInvoice ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <div className="w-20">
                  <AmountInput id="bs-days" value={values.autoInvoiceDaysBefore} onValueChange={(v) => set("autoInvoiceDaysBefore", v)} aria-label="Days before the plan ends" />
                </div>
                <span className="text-muted-foreground">days before the plan ends</span>
              </div>
            ) : null}
            <p className="border-t pt-3 text-xs text-muted-foreground">Unpaid invoices get reminder emails 3, 7 and 14 days after they&apos;re due either way.</p>
          </div>
        </fieldset>

        <fieldset className="grid grid-cols-1 content-start gap-4 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-5">
          <legend className="text-label mb-1">Where schools pay you</legend>
          <p className="-mt-1 text-xs text-muted-foreground sm:col-span-2 lg:col-span-5">
            Printed on unpaid invoices, in invoice emails and on each school&apos;s Plan page. Leave empty to show none.
          </p>
          <div className="space-y-2">
            <Label htmlFor="bs-acname">Account name</Label>
            <Input id="bs-acname" value={values.bankAccountName} onChange={(e) => set("bankAccountName", e.target.value)} autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bs-bank">Bank</Label>
            <Input id="bs-bank" value={values.bankName} onChange={(e) => set("bankName", e.target.value)} placeholder="e.g. HDFC Bank, Indiranagar" autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bs-acno">Account number</Label>
            <Input id="bs-acno" inputMode="numeric" value={values.bankAccountNumber} onChange={(e) => set("bankAccountNumber", e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bs-ifsc">IFSC</Label>
            <Input id="bs-ifsc" value={values.bankIfsc} onChange={(e) => set("bankIfsc", e.target.value.toUpperCase())} placeholder="HDFC0001234" autoComplete="off" spellCheck={false} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bs-upi">UPI ID</Label>
            <Input id="bs-upi" value={values.upiId} onChange={(e) => set("upiId", e.target.value.trim())} placeholder="skoolos@hdfcbank" autoComplete="off" spellCheck={false} />
          </div>
        </fieldset>
      </div>
      <Button type="submit" size="sm" loading={isPending} className="max-sm:w-full">
        Save invoice settings
      </Button>
    </form>
  );
}
