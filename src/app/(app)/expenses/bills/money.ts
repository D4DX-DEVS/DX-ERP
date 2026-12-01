import type { BillCurrency } from "@/lib/models/finance";

/**
 * A bill's value in the currency the totals are shown in. Rupees: the INR value recorded with the bill (USD bills at
 * their own rate). Dollars: what was paid for USD bills, and rupee bills divided by `usdRate` (today's rate).
 */
export function billValue(b: { currency: BillCurrency; amount: number; amountInr: number }, view: BillCurrency, usdRate: number | null): number {
  if (view === "INR") return b.amountInr;
  if (b.currency === "USD") return b.amount;
  return usdRate ? b.amountInr / usdRate : 0;
}

export function sumBills(rows: { currency: BillCurrency; amount: number; amountInr: number }[], view: BillCurrency, usdRate: number | null): number {
  return Math.round(rows.reduce((s, r) => s + billValue(r, view, usdRate), 0) * 100) / 100;
}
