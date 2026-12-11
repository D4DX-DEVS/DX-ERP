import "server-only";
import { z } from "zod";
import { zs } from "@/lib/validation";

/** Optional text stored as "" when blank. */
const str = (max: number) => zs.optText(max).transform((v) => v ?? "");
/** Cost fields: blank for people without `amc.costs` (the server then ignores them), so blank reads as 0. */
const cost = (opts: { min: number; max: number }) => zs.optNum(opts).transform((v) => v ?? 0);
const strings = (max: number, each = 300) => z.array(z.string().trim().min(1).max(each)).max(max).default([]);

export const FREQUENCIES = ["monthly", "quarterly", "half_yearly", "annual", "one_time", "per_use"] as const;
export const BILLING = ["monthly", "quarterly", "half_yearly", "annual"] as const;
export const CHARGING = ["included", "pass_through", "actuals", "client_direct"] as const;
export const SYSTEM_KINDS = ["website", "web_app", "mobile_app", "server", "domain", "mailbox", "other"] as const;

export const supportSchema = z.object({
  window: z.enum(["business", "24x7"]),
  days: str(100),
  hours: str(100),
  holidays: str(300),
  channels: strings(20, 100),
  severities: z
    .array(z.object({ level: zs.text("Level", 10), label: zs.text("Description", 150), response: zs.text("Response time", 100), resolution: zs.text("Resolution target", 100) }))
    .max(8),
  uptime: str(50),
  includedHours: zs.num("Included hours", { min: 0, max: 1000 }),
  carryForward: zs.bool(),
  hourlyRate: zs.num("Hourly rate", { min: 0, max: 1_000_000 }),
  costPerHour: cost({ min: 0, max: 1_000_000 }),
  pricing: z.enum(["hours", "fixed"]),
  fixedMonthly: zs.num("Monthly support fee", { min: 0, max: 100_000_000 }),
  services: strings(50),
  maintenance: strings(50),
  exclusions: strings(50),
  onsiteVisits: zs.num("On-site visits", { min: 0, max: 1000 }),
  serviceCredits: str(1000),
});

export const lineSchema = z.object({
  _id: zs.optId(),
  catalogItem: zs.optId(),
  name: zs.text("Item name", 200),
  details: zs.optText(1000),
  category: zs.text("Category", 100),
  frequency: z.enum(FREQUENCIES),
  unit: zs.text("Unit", 40),
  quantity: zs.num("Quantity", { min: 0, max: 1_000_000 }),
  answer: zs.optText(300),
  unitCost: cost({ min: 0, max: 100_000_000 }),
  costCurrency: z.enum(["INR", "USD"]),
  markupPercent: cost({ min: -100, max: 10_000 }),
  unitPrice: zs.num("Price", { min: 0, max: 100_000_000 }),
  charging: z.enum(CHARGING),
  sac: zs.optText(20),
  vendor: zs.optText(100),
  plan: zs.optText(100),
});

export const systemSchema = z.object({
  _id: zs.optId(),
  kind: z.enum(SYSTEM_KINDS),
  name: zs.text("System name", 200),
  stack: zs.optText(200),
  environment: zs.optText(200),
  ownership: z.enum(["client", "d4dx"]),
  credentialsAt: zs.optText(200),
});

export type SupportInput = z.infer<typeof supportSchema>;
export type LineInput = z.infer<typeof lineSchema>;
