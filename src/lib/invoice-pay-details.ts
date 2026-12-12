import type { Settings } from "@/lib/platform-settings";

type PaySettings = Pick<Settings, "bankAccountName" | "bankName" | "bankAccountNumber" | "bankIfsc" | "upiId">;

/** Where a school can send a plan payment by hand: bank transfer rows, then UPI. Empty when none are set. */
export function manualPayDetails(settings: PaySettings): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (settings.bankAccountNumber && settings.bankIfsc) {
    if (settings.bankAccountName) rows.push({ label: "Account name", value: settings.bankAccountName });
    if (settings.bankName) rows.push({ label: "Bank", value: settings.bankName });
    rows.push({ label: "Account number", value: settings.bankAccountNumber }, { label: "IFSC", value: settings.bankIfsc });
  }
  if (settings.upiId) rows.push({ label: "UPI ID", value: settings.upiId });
  return rows;
}
