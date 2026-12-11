import type { AmcContent, IAmc } from "@/lib/models/amc";
import { clientPriceRows, priceAmc, type PricingInput } from "./pricing";

/** The priced, promised part of an AMC — what a revision snapshot keeps. */
export function contentOf(a: IAmc): AmcContent {
  return {
    title: a.title,
    projects: a.projects,
    validUntil: a.validUntil ?? undefined,
    systems: a.systems,
    lines: a.lines,
    support: a.support,
    startDate: a.startDate,
    endDate: a.endDate,
    termMonths: a.termMonths,
    billingFrequency: a.billingFrequency,
    discountPercent: a.discountPercent,
    contingencyPercent: a.contingencyPercent,
    taxes: a.taxes,
    fxRate: a.fxRate,
    escalationPercent: a.escalationPercent,
    noticeDays: a.noticeDays,
    paymentTermDays: a.paymentTermDays,
    vendorPriceChange: a.vendorPriceChange,
    documents: a.documents,
    recurringFee: a.recurringFee,
    oneTimeFee: a.oneTimeFee,
    contingency: a.contingency,
    discount: a.discount,
    net: a.net,
    taxTotal: a.taxTotal,
    total: a.total,
    costTotal: a.costTotal,
    margin: a.margin,
    marginPercent: a.marginPercent,
    instalments: a.instalments,
  };
}

/** "12 months", "2 years". */
export function termLabel(months: number): string {
  if (months % 12 === 0) return months === 12 ? "1 year" : `${months / 12} years`;
  return `${months} months`;
}

type PricedContent = Pick<AmcContent, "lines" | "support" | "termMonths" | "billingFrequency" | "startDate" | "contingencyPercent" | "discountPercent" | "taxes" | "fxRate">;

export function pricingInputOf(a: PricedContent): PricingInput {
  return {
    lines: a.lines,
    support: a.support,
    termMonths: a.termMonths,
    billingFrequency: a.billingFrequency,
    startDate: a.startDate,
    contingencyPercent: a.contingencyPercent,
    discountPercent: a.discountPercent,
    taxRates: a.taxes.map((t) => t.rate),
    fxRate: a.fxRate,
  };
}

/** A stored AMC re-priced (the same figures it was saved with) plus the price rows clients see. */
export function pricedOf(a: PricedContent) {
  const input = pricingInputOf(a);
  const priced = priceAmc(input);
  return { priced, rows: clientPriceRows(input, priced, termLabel(a.termMonths)) };
}
