import type { AmcSupport } from "@/lib/models/amc";

/** Support coverage being edited: numbers are kept as the text typed (the server parses them). */
export type SupportDraft = Omit<AmcSupport, "includedHours" | "hourlyRate" | "costPerHour" | "fixedMonthly" | "onsiteVisits"> & {
  includedHours: string;
  hourlyRate: string;
  costPerHour: string;
  fixedMonthly: string;
  onsiteVisits: string;
};

export interface SupportOptions {
  channels: string[];
  services: string[];
  maintenance: string[];
  exclusions: string[];
}

export function supportDraft(s: AmcSupport): SupportDraft {
  return {
    ...s,
    includedHours: String(s.includedHours),
    hourlyRate: String(s.hourlyRate),
    costPerHour: String(s.costPerHour),
    fixedMonthly: String(s.fixedMonthly),
    onsiteVisits: String(s.onsiteVisits),
  };
}

/** The draft as numbers, for live pricing. */
export function supportNumbers(d: SupportDraft): Pick<AmcSupport, "includedHours" | "hourlyRate" | "costPerHour" | "pricing" | "fixedMonthly"> {
  return { includedHours: Number(d.includedHours) || 0, hourlyRate: Number(d.hourlyRate) || 0, costPerHour: Number(d.costPerHour) || 0, pricing: d.pricing, fixedMonthly: Number(d.fixedMonthly) || 0 };
}
