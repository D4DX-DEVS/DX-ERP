import type { BillAllocation, BillCurrency } from "@/lib/models/finance";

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

export interface BillShare {
  project: string;
  /** In the bill's currency. */
  amount: number;
  fixed: boolean;
}

/**
 * Each project's share of a bill, in the bill's currency: fixed parts as entered, and what they leave split equally
 * over the other projects, to the cent (the first ones take any leftover cent, so the shares add up exactly).
 * `unallocated` is the part no project carries: only when every project has a fixed amount below the total.
 */
export function splitBill(amount: number, allocations: BillAllocation[]): { shares: BillShare[]; fixedTotal: number; unallocated: number; over: number } {
  const cents = (n: number) => Math.round(n * 100);
  const fixedCents = allocations.reduce((s, a) => s + (a.fixed != null ? cents(a.fixed) : 0), 0);
  const equalCount = allocations.filter((a) => a.fixed == null).length;
  const rest = cents(amount) - fixedCents;
  const base = equalCount && rest > 0 ? Math.floor(rest / equalCount) : 0;
  let extra = equalCount && rest > 0 ? rest - base * equalCount : 0;
  const shares = allocations.map((a) => {
    if (a.fixed != null) return { project: a.project, amount: cents(a.fixed) / 100, fixed: true };
    const c = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra--;
    return { project: a.project, amount: c / 100, fixed: false };
  });
  return {
    shares,
    fixedTotal: fixedCents / 100,
    unallocated: allocations.length && !equalCount && rest > 0 ? rest / 100 : 0,
    over: rest < 0 ? -rest / 100 : 0,
  };
}

/** A share of a bill in rupees, in proportion to the bill's INR value (USD bills at their own rate). */
export function shareInr(share: number, bill: { amount: number; amountInr: number }): number {
  return bill.amount ? Math.round(((share * bill.amountInr) / bill.amount) * 100) / 100 : 0;
}
