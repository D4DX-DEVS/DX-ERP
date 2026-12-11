/**
 * AMC pricing (FRS §15.7) — pure functions shared by the builder (live totals) and the server (the stored figures).
 * Money is INR, rounded to paise. Costs are internal: callers strip them for users without `amc.costs`.
 */
import { round2 } from "@/lib/format";
import type { AmcBillingFrequency, AmcCharging, AmcCurrency, AmcFrequency, AmcInstalment, AmcLine, AmcSupport, AmcSystemKind } from "@/lib/models/amc";

export const FREQUENCY_LABEL: Record<AmcFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  annual: "Annual",
  one_time: "One-time",
  per_use: "Per use",
};

export const BILLING_LABEL: Record<AmcBillingFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  annual: "Annually",
};

export const CHARGING_LABEL: Record<AmcCharging, string> = {
  included: "Included in the AMC fee",
  pass_through: "Listed separately",
  actuals: "Billed at actuals",
  client_direct: "Client pays the vendor",
};

export const SYSTEM_KIND_LABEL: Record<AmcSystemKind, string> = {
  website: "Website",
  web_app: "Web application",
  mobile_app: "Mobile application",
  server: "Server",
  domain: "Domain",
  mailbox: "Mailbox",
  other: "Other",
};

const BILLING_MONTHS: Record<AmcBillingFrequency, number> = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 };

/** How many times a cost recurs in the term (one-time = 1; per-use items are not part of the fee). */
export function periodsInTerm(frequency: AmcFrequency, termMonths: number): number {
  switch (frequency) {
    case "monthly":
      return termMonths;
    case "quarterly":
      return termMonths / 3;
    case "half_yearly":
      return termMonths / 6;
    case "annual":
      return termMonths / 12;
    case "one_time":
      return 1;
    case "per_use":
      return 0;
  }
}

export function costInInr(cost: number, currency: AmcCurrency, fxRate: number): number {
  return currency === "USD" ? cost * fxRate : cost;
}

/** Selling price per unit per period: the fixed price, else cost × (1 + markup). */
export function defaultUnitPrice(cost: number, currency: AmcCurrency, fxRate: number, markupPercent: number, sellPrice?: number | null): number {
  if (sellPrice != null) return round2(sellPrice);
  return round2(costInInr(cost, currency, fxRate) * (1 + markupPercent / 100));
}

/** Whether a line is part of the fixed AMC fee (items billed at actuals or paid by the client are only listed). */
export const inFee = (line: Pick<AmcLine, "charging" | "frequency">) => line.frequency !== "per_use" && (line.charging === "included" || line.charging === "pass_through");

type PricedLine = Pick<AmcLine, "name" | "frequency" | "quantity" | "unitCost" | "costCurrency" | "unitPrice" | "charging" | "unit">;
type PricedSupport = Pick<AmcSupport, "includedHours" | "hourlyRate" | "costPerHour" | "pricing" | "fixedMonthly">;

export interface PricingInput {
  lines: PricedLine[];
  support: PricedSupport;
  termMonths: number;
  billingFrequency: AmcBillingFrequency;
  startDate: string;
  contingencyPercent: number;
  discountPercent: number;
  /** The AMC's tax rates (e.g. CGST 9, SGST 9), each rounded separately as on the invoice. */
  taxRates: number[];
  fxRate: number;
}

export interface LineFigures {
  periods: number;
  /** Price over the term (or, for lines outside the fee, the estimate). */
  price: number;
  /** Cost over the term (lines in the fee only). */
  cost: number;
  inFee: boolean;
  oneTime: boolean;
}

export interface PricingResult {
  lines: LineFigures[];
  supportPrice: number;
  supportCost: number;
  /** Support + included recurring lines: the "Maintenance & support" fee clients see. */
  bundledFee: number;
  recurringFee: number;
  oneTimeFee: number;
  subtotal: number;
  contingency: number;
  discount: number;
  net: number;
  taxTotal: number;
  total: number;
  costTotal: number;
  margin: number;
  marginPercent: number;
  /** Recurring net per 12 months. */
  annualFee: number;
  /** Estimated items outside the fee over the term (billed at actuals / paid directly). */
  outsideFee: number;
  instalments: AmcInstalment[];
  endDate: string;
  errors: string[];
}

/** "yyyy-MM-dd" plus whole months, clamped to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsToDay(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

export function addDaysToDay(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Last day of a term that starts on `startDate`. */
export const termEnd = (startDate: string, termMonths: number) => addDaysToDay(addMonthsToDay(startDate, termMonths), -1);

export function instalmentCount(termMonths: number, billing: AmcBillingFrequency): number {
  return termMonths / BILLING_MONTHS[billing];
}

/** Tax on an amount, each tax rounded on its own (CGST and SGST are separate lines on the invoice). */
export function taxOn(amount: number, rates: number[]): number {
  return round2(rates.reduce((sum, r) => sum + round2((amount * r) / 100), 0));
}

export function priceAmc(input: PricingInput): PricingResult {
  const errors: string[] = [];
  const term = Math.max(0, Math.round(input.termMonths));
  const count = instalmentCount(term, input.billingFrequency);
  if (!term) errors.push("Enter the AMC term in months.");
  else if (!Number.isInteger(count)) errors.push(`The term (${term} months) cannot be billed ${BILLING_LABEL[input.billingFrequency].toLowerCase()}.`);

  const lines: LineFigures[] = input.lines.map((l) => {
    const periods = periodsInTerm(l.frequency, term);
    const fee = inFee(l);
    return {
      periods,
      price: round2(l.unitPrice * l.quantity * periods),
      cost: fee ? round2(costInInr(l.unitCost, l.costCurrency, input.fxRate) * l.quantity * periods) : 0,
      inFee: fee,
      oneTime: l.frequency === "one_time",
    };
  });

  const s = input.support;
  const supportPrice = round2((s.pricing === "fixed" ? s.fixedMonthly : s.includedHours * s.hourlyRate) * term);
  const supportCost = round2(s.includedHours * s.costPerHour * term);

  let recurringLines = 0;
  let bundledLines = 0;
  let oneTimeFee = 0;
  let lineCost = 0;
  let outsideFee = 0;
  input.lines.forEach((l, i) => {
    const f = lines[i];
    if (!f.inFee) {
      outsideFee += f.price;
      return;
    }
    lineCost += f.cost;
    if (f.oneTime) oneTimeFee += f.price;
    else {
      recurringLines += f.price;
      if (l.charging === "included") bundledLines += f.price;
    }
  });

  const recurringFee = round2(recurringLines + supportPrice);
  oneTimeFee = round2(oneTimeFee);
  const subtotal = round2(recurringFee + oneTimeFee);
  const contingency = round2((subtotal * input.contingencyPercent) / 100);
  const discount = round2(((subtotal + contingency) * input.discountPercent) / 100);
  const net = round2(subtotal + contingency - discount);
  const costTotal = round2(lineCost + supportCost);
  const margin = round2(net - costTotal);

  const recurringNet = subtotal > 0 ? round2((recurringFee / subtotal) * net) : 0;
  const oneTimeNet = round2(net - recurringNet);
  const endDate = input.startDate && term ? termEnd(input.startDate, term) : "";
  const instalments: AmcInstalment[] = [];
  if (input.startDate && Number.isInteger(count) && count > 0) {
    const months = BILLING_MONTHS[input.billingFrequency];
    const per = round2(recurringNet / count);
    for (let k = 0; k < count; k++) {
      const recurring = k === count - 1 ? round2(recurringNet - per * (count - 1)) : per;
      const oneTime = k === 0 ? oneTimeNet : 0;
      const amount = round2(recurring + oneTime);
      const tax = taxOn(amount, input.taxRates);
      const periodStart = addMonthsToDay(input.startDate, k * months);
      instalments.push({
        seq: k + 1,
        dueOn: periodStart,
        periodStart,
        periodEnd: addDaysToDay(addMonthsToDay(input.startDate, (k + 1) * months), -1),
        recurring,
        oneTime,
        amount,
        tax,
        total: round2(amount + tax),
      });
    }
  }
  const taxTotal = instalments.length ? round2(instalments.reduce((sum, i) => sum + i.tax, 0)) : taxOn(net, input.taxRates);

  return {
    lines,
    supportPrice,
    supportCost,
    bundledFee: round2(bundledLines + supportPrice),
    recurringFee,
    oneTimeFee,
    subtotal,
    contingency,
    discount,
    net,
    taxTotal,
    total: round2(net + taxTotal),
    costTotal,
    margin,
    marginPercent: net > 0 ? Math.round((margin / net) * 1000) / 10 : 0,
    annualFee: term ? round2((recurringNet * 12) / term) : 0,
    outsideFee: round2(outsideFee),
    instalments,
    endDate,
    errors,
  };
}

export interface ClientPriceRow {
  label: string;
  detail: string;
  amount: number;
}

/**
 * The price lines clients see: one "Maintenance & support" fee (support + included items), then items listed
 * separately and one-time charges. Contingency is folded into the prices (it is internal); the rounding
 * difference goes to the first row so the rows add up to subtotal + contingency exactly.
 */
export function clientPriceRows(input: PricingInput, result: PricingResult, termLabel: string): ClientPriceRow[] {
  const rows: ClientPriceRow[] = [];
  if (result.bundledFee > 0) rows.push({ label: "Maintenance & support", detail: termLabel, amount: result.bundledFee });
  input.lines.forEach((l, i) => {
    const f = result.lines[i];
    if (!f.inFee || f.price <= 0) return;
    if (f.oneTime) rows.push({ label: l.name, detail: `One-time · ${l.quantity} ${l.unit}`, amount: f.price });
    else if (l.charging === "pass_through") rows.push({ label: l.name, detail: `${FREQUENCY_LABEL[l.frequency]} · ${l.quantity} ${l.unit}`, amount: f.price });
  });
  if (!rows.length || result.subtotal <= 0) return rows;
  const factor = (result.subtotal + result.contingency) / result.subtotal;
  const scaled = rows.map((r) => ({ ...r, amount: round2(r.amount * factor) }));
  const diff = round2(result.subtotal + result.contingency - scaled.reduce((sum, r) => sum + r.amount, 0));
  scaled[0].amount = round2(scaled[0].amount + diff);
  return scaled;
}
