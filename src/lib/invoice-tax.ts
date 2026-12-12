/**
 * GST on platform invoices. Same state as the seller: half CGST, half SGST;
 * another state: IGST. The state comes from the first two digits of each
 * GSTIN when both are known, else from the state names.
 */

export type InvoiceTax = {
  taxable: number;
  rate: number;
  /** "intra" = CGST + SGST, "inter" = IGST, "none" = no GST charged. */
  split: "intra" | "inter" | "none";
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function sameState(
  seller: { gstin?: string | null; state?: string | null },
  buyer: { gstin?: string | null; state?: string | null }
): boolean {
  if (seller.gstin && buyer.gstin) return seller.gstin.slice(0, 2) === buyer.gstin.slice(0, 2);
  const a = seller.state?.trim().toLowerCase();
  const b = buyer.state?.trim().toLowerCase();
  // Unknown buyer state: treat as the seller's own state (the common case for local schools).
  return !a || !b || a === b;
}

export function invoiceTax(
  amount: number,
  rate: number,
  seller: { gstin?: string | null; state?: string | null },
  buyer: { gstin?: string | null; state?: string | null }
): InvoiceTax {
  const taxable = round2(amount);
  if (!rate || rate <= 0) return { taxable, rate: 0, split: "none", cgst: 0, sgst: 0, igst: 0, total: taxable };
  const tax = round2((taxable * rate) / 100);
  if (sameState(seller, buyer)) {
    const half = round2(tax / 2);
    return { taxable, rate, split: "intra", cgst: half, sgst: round2(tax - half), igst: 0, total: round2(taxable + tax) };
  }
  return { taxable, rate, split: "inter", cgst: 0, sgst: 0, igst: tax, total: round2(taxable + tax) };
}

/** The invoice's total including GST, for lists and emails. */
export function invoiceTotal(invoice: { amount: number | { toString(): string }; gstRate: number | { toString(): string } }): number {
  const amount = Number(invoice.amount);
  const rate = Number(invoice.gstRate);
  return round2(amount + (amount * rate) / 100);
}
