import "server-only";
import { and, eq } from "drizzle-orm";
import { ActionError } from "@/lib/action-result";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import type { AppSettings } from "@/lib/config-defaults";
import { ID_PREFIX, nextNumber } from "@/lib/counters";
import { db } from "@/lib/db";
import { Amc, Invoice, newId, type HistoryEntry, type IAmc } from "@/lib/models";
import type { Address } from "@/lib/models";
import { jsonPush } from "@/lib/sql";
import { addDays, fmtDate, todayKey } from "@/lib/time";
import { computeTotals } from "@/app/(app)/invoices/totals";

type Actor = Pick<CurrentUser, "_id" | "name" | "role"> | null;
export type InvoiceClient = { name: string; address: Address | null; gstin: string | null };

const entry = (actor: Actor, action: string, note: string): HistoryEntry => ({ _id: newId(), action, by: actor?._id, byName: actor?.name ?? "System", at: new Date(), note });

/**
 * Drafts the invoice for one instalment of an accepted or active AMC: one line for the period (one-time charges named
 * in its details), the AMC's taxes, issued on the period start (or today when that has passed). The instalment is
 * claimed first, so the job and a person clicking "Create invoice" never draft it twice.
 */
export async function createInstalmentInvoice(amc: IAmc, seq: number, client: InvoiceClient, settings: AppSettings, actor: Actor): Promise<{ id: string; draftNo: string }> {
  if (amc.status !== "accepted" && amc.status !== "active") throw new ActionError("Only accepted or active AMCs are invoiced.");
  const inst = amc.instalments.find((i) => i.seq === seq);
  if (!inst) throw new ActionError("Instalment not found.");
  if (inst.invoice) throw new ActionError(`Instalment ${seq} already has an invoice.`);

  const invoiceId = newId();
  const n = amc.instalments.length;
  const [claimed] = await db()
    .update(Amc)
    .set({
      instalments: amc.instalments.map((i) => (i.seq === seq ? { ...i, invoice: invoiceId } : i)),
      history: jsonPush(Amc.history, entry(actor, "invoice", `Instalment ${seq} of ${n}`)),
    })
    .where(and(eq(Amc._id, amc._id), eq(Amc.updatedAt, amc.updatedAt)))
    .returning({ id: Amc._id });
  if (!claimed) throw new ActionError("This AMC changed meanwhile. Reload and try again.");

  try {
    const today = todayKey();
    const issueDate = inst.dueOn > today ? inst.dueOn : today;
    const oneTime = amc.lines.filter((l) => l.frequency === "one_time" && (l.charging === "included" || l.charging === "pass_through"));
    const details = [
      `Instalment ${seq} of ${n} · ${fmtDate(inst.periodStart)} – ${fmtDate(inst.periodEnd)}`,
      ...(inst.oneTime > 0 && oneTime.length ? [`Includes one-time charges: ${oneTime.map((l) => l.name).join(", ")}`] : []),
    ].join("\n");
    const totals = computeTotals([{ description: `${amc.amcNo} · ${amc.title}: maintenance & support`, details, quantity: 1, rate: inst.amount, taxes: amc.taxes }], 0);
    const draftNo = await nextNumber("invoice-draft", ID_PREFIX.invoiceDraft, 5);
    await db()
      .insert(Invoice)
      .values({
        _id: invoiceId,
        invoiceNo: null,
        client: amc.client,
        project: amc.projects[0] ?? null,
        contract: amc.contract,
        milestone: null,
        issueDate,
        dueDate: addDays(issueDate, amc.paymentTermDays),
        paymentTermDays: amc.paymentTermDays,
        items: totals.items.map((i) => ({ description: i.description, details: i.details, quantity: i.quantity, rate: i.rate, taxRate: i.taxRate, taxes: i.taxes, amount: i.amount })),
        subtotal: totals.subtotal,
        discount: totals.discount,
        taxTotal: totals.taxTotal,
        total: totals.total,
        balance: totals.total,
        placeOfSupply: client.address?.state ?? "",
        clientGstin: client.gstin ?? "",
        notes: settings.documents.invoiceNotes,
        terms: settings.documents.invoiceTerms,
        draftNo,
        status: "draft",
        createdBy: actor?._id ?? amc.owner ?? amc.createdBy,
        history: [entry(actor, "created", `${amc.amcNo} instalment ${seq} of ${n}`)],
      });
    await audit(actor, { action: "create", entity: "invoice", entityId: invoiceId, ref: draftNo, summary: `Drafted ${draftNo} for ${amc.amcNo} instalment ${seq} of ${n} (${client.name})` });
    return { id: invoiceId, draftNo };
  } catch (error) {
    // Release the claim so the instalment can be invoiced again.
    await db().update(Amc).set({ instalments: amc.instalments, history: amc.history }).where(eq(Amc._id, amc._id));
    throw error;
  }
}
