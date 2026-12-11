import { taxLabel, taxType, type TaxRate } from "@/lib/config-defaults";

/** One GST choice for a whole AMC: no tax, CGST + SGST together, or IGST (or another configured tax) alone. */
export interface AmcTaxOption {
  key: string;
  label: string;
  taxes: TaxRate[];
}

export function amcTaxOptions(taxes: TaxRate[]): AmcTaxOption[] {
  const kind = (t: TaxRate) => taxType(t.name).toUpperCase();
  const cgst = taxes.find((t) => kind(t) === "CGST");
  const sgst = taxes.find((t) => kind(t) === "SGST");
  const pair = cgst && sgst ? [{ key: "cgst_sgst", label: `${taxLabel(cgst)} + ${taxLabel(sgst)}`, taxes: [cgst, sgst] }] : [];
  const single = taxes.filter((t) => t !== cgst && t !== sgst).map((t) => ({ key: `${kind(t).toLowerCase()}_${t.rate}`, label: taxLabel(t), taxes: [t] }));
  return [...pair, ...single, { key: "none", label: "No tax", taxes: [] }];
}

/** The option matching an AMC's stored taxes (falls back to the first option). */
export function taxKeyOf(options: AmcTaxOption[], taxes: TaxRate[]): string {
  const sig = (list: TaxRate[]) => list.map((t) => `${taxType(t.name).toUpperCase()}:${t.rate}`).sort().join("|");
  return options.find((o) => sig(o.taxes) === sig(taxes))?.key ?? options[0]?.key ?? "none";
}

export const taxesLabel = (taxes: TaxRate[]) => (taxes.length ? taxes.map(taxLabel).join(" + ") : "No tax");
