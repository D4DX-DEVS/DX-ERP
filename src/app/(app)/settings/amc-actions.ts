"use server";

import { z } from "zod";
import { actionPermission, parse, runAction, type ActionResult } from "@/lib/actions";
import { zs } from "@/lib/validation";
import { BILLING, supportSchema } from "@/app/(app)/amc/_lib/schemas";
import { saveConfig } from "./helpers";

/** A textarea with one entry per line → trimmed, de-duplicated list. */
const lines = (label: string, max = 50) =>
  z.preprocess(
    (v) => [...new Set(String(v ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean))],
    z.array(z.string().max(200, `Each ${label} must be under 200 characters`)).max(max, `At most ${max} ${label}s`),
  );
const whole = (label: string, max: number) => zs.num(label, { min: 0, max }).pipe(z.number().int("Whole numbers only"));

const amcSchema = z.object({
  categories: lines("category").pipe(z.array(z.string()).min(1, "Keep at least one category")),
  markupPercent: zs.num("Markup", { min: 0, max: 1000 }),
  contingencyPercent: zs.num("Contingency", { min: 0, max: 100 }),
  minMarginPercent: zs.num("Minimum margin", { min: 0, max: 100 }),
  termMonths: zs.num("Term", { min: 1, max: 120 }).pipe(z.number().int("Whole months only")),
  billingFrequency: z.enum(BILLING),
  paymentTermDays: whole("Payment term", 365),
  escalationPercent: zs.num("Renewal increase", { min: 0, max: 100 }),
  noticeDays: whole("Notice period", 365),
  renewalReminderDays: whole("Renewal reminder", 365),
  invoiceLeadDays: whole("Invoice lead time", 60),
  validityDays: whole("Quotation validity", 365).pipe(z.number().min(1, "At least 1 day")),
  channelOptions: lines("channel"),
  serviceOptions: lines("service"),
  maintenanceOptions: lines("maintenance task"),
  exclusionOptions: lines("exclusion"),
  support: supportSchema,
});

export async function saveAmcDefaults(input: Record<string, unknown>): Promise<ActionResult<{ changed: number }>> {
  return runAction(async () => {
    const user = await actionPermission("settings.manage");
    const data = parse(amcSchema, input);
    return saveConfig(user, "amc", "AMC defaults", data);
  }, "AMC defaults saved");
}
