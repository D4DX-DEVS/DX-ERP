import "server-only";
import { and, eq, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { Amc, Client, newId, type HistoryEntry } from "@/lib/models";
import { usersWithPermission } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { inList, jsonPush } from "@/lib/sql";
import { addDays, fmtDate, todayKey } from "@/lib/time";
import { createInstalmentInvoice } from "@/app/(app)/amc/_lib/invoice";
import { notifyBatch } from "./batch";
import type { Job } from "./registry";

/** Each invoice takes a handful of queries; D1 allows 50 per request, so a run drafts a few and the next run continues. */
const INVOICES_PER_RUN = 5;
const system = (action: string, note?: string): HistoryEntry => ({ _id: newId(), action, byName: "System", at: new Date(), note });

/** Accepted AMCs whose start date has come become active. */
async function startAmcs(): Promise<string> {
  const today = todayKey();
  const started = await db()
    .update(Amc)
    .set({ status: "active", history: jsonPush(Amc.history, system("activated", `Started on ${fmtDate(today)}`)) })
    .where(and(eq(Amc.status, "accepted"), lte(Amc.startDate, today)))
    .returning({ id: Amc._id });
  return `${started.length} AMC(s) started`;
}

/** Drafts the invoice for each instalment that falls due within the lead time (Settings → AMC defaults). */
async function instalmentInvoices(): Promise<string> {
  const settings = await getSettings();
  const horizon = addDays(todayKey(), settings.amc.invoiceLeadDays);
  const amcs = await db()
    .select()
    .from(Amc)
    .where(inList(Amc.status, ["accepted", "active"]))
    .limit(500);
  const due = amcs
    .flatMap((a) => a.instalments.filter((i) => !i.invoice && i.dueOn <= horizon).map((i) => ({ amc: a, seq: i.seq, dueOn: i.dueOn })))
    .sort((x, y) => x.dueOn.localeCompare(y.dueOn))
    // One instalment per AMC per run: the claim is guarded by the AMC's last update, which each invoice changes.
    .filter((d, i, all) => all.findIndex((x) => x.amc._id === d.amc._id) === i)
    .slice(0, INVOICES_PER_RUN);
  if (!due.length) return "0 AMC invoice(s)";

  const [clients, finance] = await Promise.all([
    db()
      .select({ id: Client._id, name: Client.name, address: Client.address, gstin: Client.gstin })
      .from(Client)
      .where(inList(Client._id, [...new Set(due.map((d) => d.amc.client))])),
    usersWithPermission("invoices.manage"),
  ]);
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const made: { amcId: string; amcNo: string; owner: string | null; seq: number; draftNo: string; invoiceId: string }[] = [];
  const failed: string[] = [];
  for (const d of due) {
    const client = clientById.get(d.amc.client);
    if (!client) continue;
    try {
      const inv = await createInstalmentInvoice(d.amc, d.seq, client, settings, null);
      made.push({ amcId: d.amc._id, amcNo: d.amc.amcNo, owner: d.amc.owner, seq: d.seq, draftNo: inv.draftNo, invoiceId: inv.id });
    } catch (error) {
      console.error(`AMC invoice job: ${d.amc.amcNo} instalment ${d.seq}`, error);
      failed.push(`${d.amc.amcNo}#${d.seq}`);
    }
  }
  await notifyBatch(
    made.map((m) => ({
      recipients: [...finance, m.owner],
      input: { type: "amc", title: `Draft invoice ${m.draftNo} for ${m.amcNo}`, body: `Instalment ${m.seq} is due soon. Review and issue the draft.`, link: `/invoices/${m.invoiceId}`, dedupeKey: `amc-invoice:${m.invoiceId}`, actionable: true },
    })),
  );
  return `${made.length} AMC invoice(s) drafted${failed.length ? `; failed: ${failed.join(", ")}` : ""}`;
}

export const amcJobs: Job[] = [
  { name: "amc-start", intervalMinutes: 60, run: startAmcs },
  { name: "amc-instalment-invoices", intervalMinutes: 60, run: instalmentInvoices },
];
